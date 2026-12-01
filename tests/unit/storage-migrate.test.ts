// @polsia:user-owned — copia Vercel Blob → Google Cloud Storage: stato, lotti entro il tempo,
// verifica della dimensione, etag di Vercel nei metadati (Google e Vercel finti, nessuna rete).
// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import type { GcsClient } from '@/lib/storage/gcs.server';
import { copyBatch, migrationStatus } from '@/lib/storage/migrate.server';

const ENV = { BLOB_READ_WRITE_TOKEN: 'vercel_blob_rw_x' };

function setup(files: Record<string, string>, onGcs: Record<string, string> = {}) {
  const gcsObjects = new Map<string, { body: string; metadata?: Record<string, string> }>(
    Object.entries(onGcs).map(([k, v]) => [k, { body: v }]),
  );
  const url = (p: string) => `https://s.private.blob.vercel-storage.com/${encodeURIComponent(p)}`;
  const vercelList = vi.fn(async () => ({
    blobs: Object.entries(files).map(([pathname, body]) => ({
      pathname,
      url: url(pathname),
      downloadUrl: url(pathname),
      size: body.length,
      uploadedAt: new Date(),
      etag: `"etag-${pathname}"`,
    })),
    hasMore: false,
  }));
  const vercelGet = vi.fn(async (u: string) => {
    const pathname = decodeURIComponent(new URL(u).pathname.slice(1));
    const body = files[pathname];
    if (body === undefined) return null;
    return {
      statusCode: 200 as const,
      stream: new Response(body).body as ReadableStream<Uint8Array>,
      headers: new Headers(),
      blob: { contentType: 'audio/mpeg', size: body.length } as never,
    };
  });
  const gcs = {
    bucket: 'solco-media',
    list: vi.fn(async () => ({
      items: [...gcsObjects].map(([name, o]) => ({
        name,
        size: String(o.body.length),
        generation: '1',
      })),
    })),
    writeStream: vi.fn(async (name: string, body: ReadableStream<Uint8Array>) => {
      const text = await new Response(body).text();
      gcsObjects.set(name, { body: text });
      return { name, size: String(text.length), generation: '2' };
    }),
    patch: vi.fn(async (name: string, fields: { metadata?: Record<string, string> }) => {
      const o = gcsObjects.get(name);
      if (o) o.metadata = fields.metadata;
      return { name, size: '0', generation: '3' };
    }),
    remove: vi.fn(async (name: string) => gcsObjects.delete(name)),
  };
  return {
    gcsObjects,
    vercelGet,
    deps: {
      gcs: gcs as unknown as GcsClient,
      vercelList: vercelList as never,
      vercelGet: vercelGet as never,
    },
  };
}

describe('stato della copia', () => {
  it('conta file e byte, già copiati e da copiare (dimensione diversa = da ricopiare)', async () => {
    const t = setup(
      { 'a.mp3': 'aaaa', 'b.mp3': 'bb', 'diritti.json': '{}' },
      { 'a.mp3': 'aaaa', 'b.mp3': 'b' },
    );
    const status = await migrationStatus(ENV, t.deps);
    expect(status).toMatchObject({
      bucket: 'solco-media',
      vercelFiles: 3,
      vercelBytes: 8,
      copied: 1,
      copiedBytes: 4,
      pendingBytes: 4,
    });
    expect('pending' in status && status.pending.map((f) => f.pathname).sort()).toEqual([
      'b.mp3',
      'diritti.json',
    ]);
  });

  it('senza Google configurato lo dice', async () => {
    expect(await migrationStatus(ENV)).toEqual({
      error: expect.stringContaining('GCS_BUCKET e GCS_SERVICE_ACCOUNT_JSON'),
    });
  });
});

describe('copia a lotti', () => {
  it('copia ciò che manca, con l’etag di Vercel nei metadati, poi non resta niente', async () => {
    const t = setup({ 'Pop/Una canzone.mp3': 'musica', 'titoli.json': '{"v":1}' });
    const out = await copyBatch(90_000, ENV, t.deps);
    expect(out).toMatchObject({ remaining: 0, failed: [] });
    expect(t.gcsObjects.get('Pop/Una canzone.mp3')).toEqual({
      body: 'musica',
      metadata: { vercelEtag: '"etag-Pop/Una canzone.mp3"' },
    });
    const again = await copyBatch(90_000, ENV, t.deps);
    expect(again).toMatchObject({ copied: [], remaining: 0 });
  });

  it('si ferma quando il tempo non basta e dice quanto resta', async () => {
    const t = setup({ 'a.mp3': 'x', 'b.mp3': 'y' });
    let clock = 0;
    const out = await copyBatch(5_000, ENV, { ...t.deps, now: () => clock });
    expect(out).toMatchObject({ copied: [], remaining: 2 });
    clock = 0;
  });

  it('un file illeggibile non ferma gli altri', async () => {
    const t = setup({ 'a.mp3': 'x', 'b.mp3': 'yy' });
    t.vercelGet.mockImplementationOnce(async () => null);
    const out = await copyBatch(90_000, ENV, t.deps);
    expect('failed' in out && out.failed).toEqual([
      { pathname: 'a.mp3', reason: 'non leggibile da Vercel' },
    ]);
    expect('copied' in out && out.copied.map((f) => f.pathname)).toEqual(['b.mp3']);
    expect('remaining' in out && out.remaining).toBe(1);
  });
});
