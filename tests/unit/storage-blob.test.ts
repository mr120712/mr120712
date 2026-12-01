// @polsia:user-owned — storage di Solco (Vercel Blob → Google Cloud Storage): modalità vercel,
// hybrid e gcs con un Google finto in memoria e un Vercel Blob finto.
// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import { BlobError, BlobNotFoundError, BlobPreconditionFailedError } from '@vercel/blob';
import {
  candidatePathnames,
  del,
  get,
  head,
  list,
  put,
  setStorageForTests,
  storageMode,
  withRandomSuffix,
} from '@/lib/storage/blob.server';
import { type GcsClient, GcsError, type GcsObject } from '@/lib/storage/gcs.server';

type Stored = {
  body: Uint8Array;
  contentType: string;
  generation: number;
  metadata?: Record<string, string>;
};

/** Un bucket Google finto, con generazioni e precondizioni come quello vero. */
function fakeGcs() {
  const objects = new Map<string, Stored>();
  let gen = 100;
  const meta = (name: string, o: Stored): GcsObject => ({
    name,
    size: String(o.body.length),
    contentType: o.contentType,
    generation: String(o.generation),
    updated: '2026-12-01T10:00:00.000Z',
    ...(o.metadata ? { metadata: o.metadata } : {}),
  });
  const writeAt = (name: string, body: Uint8Array, contentType: string, ifGen?: string) => {
    const current = objects.get(name);
    if (ifGen !== undefined && String(current?.generation ?? 0) !== ifGen) {
      throw new GcsError(412, 'precondition');
    }
    const o = { body, contentType, generation: ++gen };
    objects.set(name, o);
    return meta(name, o);
  };
  const client = {
    bucket: 'b',
    objectUrl: (name: string) =>
      `https://storage.googleapis.com/b/${name.split('/').map(encodeURIComponent).join('/')}`,
    list: vi.fn(async ({ prefix }: { prefix?: string } = {}) => ({
      items: [...objects]
        .filter(([n]) => !prefix || n.startsWith(prefix))
        .map(([n, o]) => meta(n, o)),
      nextPageToken: undefined,
    })),
    stat: vi.fn(async (name: string) => {
      const o = objects.get(name);
      return o ? meta(name, o) : null;
    }),
    read: vi.fn(async (name: string, { range }: { range?: string | null } = {}) => {
      const o = objects.get(name);
      if (!o) return null;
      const headers: Record<string, string> = {
        'content-type': o.contentType,
        'x-goog-generation': String(o.generation),
      };
      if (o.metadata?.vercelEtag) headers['x-goog-meta-verceletag'] = o.metadata.vercelEtag;
      const m = range ? /bytes=(\d+)-(\d*)/.exec(range) : null;
      if (m) {
        const start = Number(m[1]);
        const end = m[2] ? Number(m[2]) : o.body.length - 1;
        headers['content-range'] = `bytes ${start}-${end}/${o.body.length}`;
        return new Response(o.body.slice(start, end + 1), { status: 206, headers });
      }
      return new Response(o.body, { status: 200, headers });
    }),
    write: vi.fn(
      async (
        name: string,
        body: BodyInit,
        opts: { contentType?: string; ifGenerationMatch?: string } = {},
      ) =>
        writeAt(
          name,
          new Uint8Array(await new Response(body).arrayBuffer()),
          opts.contentType ?? '',
          opts.ifGenerationMatch,
        ),
    ),
    writeStream: vi.fn(
      async (name: string, body: ReadableStream<Uint8Array>, opts: { contentType?: string } = {}) =>
        writeAt(
          name,
          new Uint8Array(await new Response(body).arrayBuffer()),
          opts.contentType ?? '',
        ),
    ),
    patch: vi.fn(async (name: string, fields: { metadata?: Record<string, string> }) => {
      const o = objects.get(name);
      if (!o) throw new GcsError(404, 'nf');
      o.metadata = { ...o.metadata, ...fields.metadata };
      return meta(name, o);
    }),
    remove: vi.fn(async (name: string) => objects.delete(name)),
  };
  return { client: client as unknown as GcsClient, objects, raw: client };
}

function fakeVercel(files: Record<string, string>) {
  const url = (p: string) =>
    `https://s.private.blob.vercel-storage.com/${p.split('/').map(encodeURIComponent).join('/')}`;
  const blobs = Object.entries(files).map(([pathname, body]) => ({
    pathname,
    url: url(pathname),
    downloadUrl: url(pathname),
    size: body.length,
    uploadedAt: new Date('2026-11-01'),
    etag: `"v-${pathname}"`,
  }));
  const find = (u: string) =>
    blobs.find((b) => b.url === u || b.pathname === u || b.pathname === decodeURIComponent(u));
  return {
    list: vi.fn(async () => ({ blobs, hasMore: false })),
    head: vi.fn(async (u: string) => {
      const b = find(u);
      if (!b) throw new BlobNotFoundError();
      return { ...b, contentType: 'audio/mpeg', contentDisposition: '', cacheControl: '' };
    }),
    get: vi.fn(async (u: string) => {
      const b = find(u);
      if (!b) return null;
      return {
        statusCode: 200 as const,
        stream: new Response(files[b.pathname]).body as ReadableStream<Uint8Array>,
        headers: new Headers(),
        blob: { ...b, contentType: 'audio/mpeg', contentDisposition: '', cacheControl: '' },
      };
    }),
    put: vi.fn(),
    del: vi.fn(async () => undefined),
  };
}

afterEach(() => setStorageForTests(null));

describe('modalità', () => {
  it('vercel di default; hybrid/gcs solo con Google configurato', () => {
    expect(storageMode({})).toBe('vercel');
    expect(storageMode({ STORAGE_BACKEND: 'hybrid' })).toBe('vercel');
    expect(storageMode({ STORAGE_BACKEND: 'gcs', GCS_BUCKET: 'b' })).toBe('vercel');
  });

  it('percorsi: URL Google o Vercel, pathname codificato o no', () => {
    expect(
      candidatePathnames('https://storage.googleapis.com/b/Pop/Una%20canzone.mp3', 'raw'),
    ).toEqual(['Pop/Una canzone.mp3']);
    expect(candidatePathnames('https://x.public.blob.vercel-storage.com/a%20b.mp3', 'raw')).toEqual(
      ['a b.mp3'],
    );
    expect(candidatePathnames('300%2BThousand%2520x.mp3', 'decoded')).toEqual([
      '300+Thousand%20x.mp3',
      '300%2BThousand%2520x.mp3',
    ]);
    expect(candidatePathnames('300+Thousand%20x.mp3', 'raw')).toEqual([
      '300+Thousand%20x.mp3',
      '300+Thousand x.mp3',
    ]);
  });

  it('nome con suffisso casuale come Vercel Blob', () => {
    expect(withRandomSuffix('public-uploads/telegram/canzone.mp3')).toMatch(
      /^public-uploads\/telegram\/canzone-[A-Za-z0-9]{30}\.mp3$/,
    );
  });
});

describe('hybrid: Google prima, Vercel per ciò che non è ancora copiato', () => {
  it('list unisce i due (vince Google), in una pagina sola', async () => {
    const g = fakeGcs();
    g.objects.set('a.mp3', {
      body: new Uint8Array([1]),
      contentType: 'audio/mpeg',
      generation: 1,
      metadata: { vercelEtag: '"v-a.mp3"' },
    });
    const vercel = fakeVercel({ 'a.mp3': 'xx', 'b.mp3': 'yy' });
    setStorageForTests({ mode: 'hybrid', gcs: g.client, vercel: vercel as never });
    const res = await list({ limit: 1000 });
    expect(res.hasMore).toBe(false);
    const byPath = Object.fromEntries(res.blobs.map((b) => [b.pathname, b]));
    expect(byPath['a.mp3']?.url).toBe('https://storage.googleapis.com/b/a.mp3');
    expect(byPath['a.mp3']?.etag).toBe('"v-a.mp3"'); // etag di prima: cache dei testi intatta
    expect(byPath['b.mp3']?.url).toContain('vercel-storage.com');
    expect((await list({ cursor: 'x' })).blobs).toEqual([]);
  });

  it('get e head: copia su Google se c’è, altrimenti l’originale', async () => {
    const g = fakeGcs();
    g.objects.set('Pop/Una canzone.mp3', {
      body: new TextEncoder().encode('GOOGLE'),
      contentType: 'audio/mpeg',
      generation: 5,
    });
    const vercel = fakeVercel({ 'solo-vercel.mp3': 'VERCEL' });
    setStorageForTests({ mode: 'hybrid', gcs: g.client, vercel: vercel as never });

    const fromGoogle = await get('Pop/Una%20canzone.mp3', { access: 'private' });
    expect(await new Response(fromGoogle?.stream).text()).toBe('GOOGLE');
    expect(fromGoogle?.blob.etag).toBe('"gcs-5"');
    const fromVercel = await get('solo-vercel.mp3', { access: 'private' });
    expect(await new Response(fromVercel?.stream).text()).toBe('VERCEL');

    expect((await head('Pop/Una canzone.mp3')).size).toBe(6);
    expect((await head('solo-vercel.mp3')).url).toContain('vercel-storage.com');
    await expect(head('nessuno.mp3')).rejects.toBeInstanceOf(BlobNotFoundError);
  });

  it('get con Range: 206 e content-range come prima', async () => {
    const g = fakeGcs();
    g.objects.set('a.mp3', {
      body: new TextEncoder().encode('0123456789'),
      contentType: 'audio/mpeg',
      generation: 1,
    });
    setStorageForTests({ mode: 'gcs', gcs: g.client });
    const part = await get('a.mp3', { access: 'private', headers: { range: 'bytes=2-4' } });
    expect(part?.headers.get('content-range')).toBe('bytes 2-4/10');
    expect(part?.blob.size).toBe(10);
    expect(await new Response(part?.stream).text()).toBe('234');
  });

  it('put scrive su Google: suffisso, no-sovrascrittura (anche contro Vercel) e ifMatch', async () => {
    const g = fakeGcs();
    const vercel = fakeVercel({ 'diritti.json': '{}' });
    setStorageForTests({ mode: 'hybrid', gcs: g.client, vercel: vercel as never });

    const up = await put('public-uploads/telegram/c.mp3', 'abc', {
      access: 'private',
      addRandomSuffix: true,
      contentType: 'audio/mpeg',
    });
    expect(up.pathname).toMatch(/^public-uploads\/telegram\/c-[A-Za-z0-9]{30}\.mp3$/);
    expect(up.url.startsWith('https://storage.googleapis.com/b/')).toBe(true);
    expect(vercel.put).not.toHaveBeenCalled();

    // Senza allowOverwrite: rifiutato se il nome esiste ancora solo su Vercel.
    await expect(put('diritti.json', '{"x":1}', { access: 'private' })).rejects.toBeInstanceOf(
      BlobError,
    );

    await put('titoli.json', '{"v":1}', { access: 'private', allowOverwrite: true });
    const etag = (await head('titoli.json')).etag;
    await put('titoli.json', '{"v":2}', { access: 'private', allowOverwrite: true, ifMatch: etag });
    await expect(
      put('titoli.json', '{"v":3}', { access: 'private', allowOverwrite: true, ifMatch: etag }),
    ).rejects.toBeInstanceOf(BlobPreconditionFailedError);
    const text = await new Response(
      (await get('titoli.json', { access: 'private' }))?.stream,
    ).text();
    expect(text).toBe('{"v":2}');
  });

  it('del cancella su Google e, in hybrid, anche l’originale su Vercel', async () => {
    const g = fakeGcs();
    g.objects.set('a.mp3', { body: new Uint8Array([1]), contentType: 'audio/mpeg', generation: 1 });
    const vercel = fakeVercel({ 'a.mp3': 'x' });
    setStorageForTests({ mode: 'hybrid', gcs: g.client, vercel: vercel as never });
    await del(['https://s.private.blob.vercel-storage.com/a.mp3']);
    expect(g.objects.has('a.mp3')).toBe(false);
    expect(vercel.del).toHaveBeenCalledWith(
      ['https://s.private.blob.vercel-storage.com/a.mp3'],
      undefined,
    );
  });
});

describe('gcs: solo Google', () => {
  it('file assente → null / BlobNotFoundError, mai Vercel', async () => {
    const g = fakeGcs();
    const vercel = fakeVercel({ 'a.mp3': 'x' });
    setStorageForTests({ mode: 'gcs', gcs: g.client, vercel: vercel as never });
    expect(await get('a.mp3', { access: 'private' })).toBeNull();
    await expect(head('a.mp3')).rejects.toBeInstanceOf(BlobNotFoundError);
    expect((await list()).blobs).toEqual([]);
    expect(vercel.get).not.toHaveBeenCalled();
    expect(vercel.list).not.toHaveBeenCalled();
  });
});
