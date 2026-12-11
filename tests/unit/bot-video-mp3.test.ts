// @polsia:user-owned — /video del bot → MP3 sul sito: conversione sul worker (finto), copia su Blob
// (finta) e registrazione PRIVATA fra i brani dell'owner. Nessuna rete reale.
// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/db', () => ({ prisma: {} }));
vi.mock('@/lib/music/public-uploads.server', () => ({
  BOT_MP3_PREFIX: 'public-uploads/telegram/',
}));

import {
  BOT_MP3_MAX_PER_USER,
  botVideoMp3Enabled,
  importBotVideoAsMp3,
  mp3Slug,
  workerFileName,
} from '@/lib/business/bot-video-mp3.server';

const FILE = 'a'.repeat(32);
const MEDIA = `https://worker.test/file/${FILE}.mp4?exp=1&sig=x`;
const ENV = {
  YTDLP_SERVICE_URL: 'https://worker.test',
  YTDLP_SERVICE_KEY: 'k',
  BLOB_READ_WRITE_TOKEN: 'blob-token',
};
const input = { userId: 'admin-1', title: 'Canzone Bella', mediaUrl: MEDIA, durationSeconds: 200 };

function setup(
  opts: { audioStatus?: number; mp3?: Uint8Array; count?: number; createFails?: boolean } = {},
) {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  const fetchImpl = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init });
    if (String(url).endsWith('/audio')) {
      if (opts.audioStatus && opts.audioStatus !== 200) {
        return new Response('{}', { status: opts.audioStatus });
      }
      return Response.json({
        url: `https://worker.test/file/${FILE}.mp3?exp=1&sig=y`,
        file: `${FILE}.mp3`,
        ext: 'mp3',
        durationSeconds: 199,
        filesize: 4,
      });
    }
    return new Response(opts.mp3 ?? new Uint8Array([0x49, 0x44, 0x33, 0x04]), { status: 200 });
  }) as unknown as typeof fetch;
  const putImpl = vi.fn(async (pathname: string, _body?: unknown, _opts?: unknown) => ({
    url: `https://abc.public.blob.vercel-storage.com/${pathname.replace('.mp3', '-r4nd.mp3')}`,
    pathname: pathname.replace('.mp3', '-r4nd.mp3'),
  }));
  const delImpl = vi.fn(async () => undefined);
  const create = vi.fn(async (_args: unknown) => {
    if (opts.createFails) throw new Error('db down');
    return { id: 'up-1' };
  });
  const count = vi.fn(async (_args: unknown) => opts.count ?? 0);
  const deps = {
    env: ENV,
    fetchImpl,
    putImpl: putImpl as never,
    delImpl: delImpl as never,
    db: { publicUpload: { create, count } } as never,
  };
  return { deps, calls, putImpl, delImpl, create, count };
}

describe('helper', () => {
  it('ricava il nome del file dal link firmato del worker', () => {
    expect(workerFileName(MEDIA)).toBe(`${FILE}.mp4`);
    expect(workerFileName('https://cdn.example.com/video.mp4')).toBeNull();
    expect(workerFileName(`https://w.test/file/../${FILE}.mp4`)).toBeNull();
    expect(workerFileName('non un url')).toBeNull();
  });

  it('slug sicuro per Blob, anche con accenti e simboli', () => {
    expect(mp3Slug('Perché sì! (Live 2024)')).toBe('perche-si-live-2024');
    expect(mp3Slug('🎵🎵')).toBe('brano');
  });

  it('interruttore BOT_VIDEO_MP3: acceso di default', () => {
    expect(botVideoMp3Enabled({})).toBe(true);
    expect(botVideoMp3Enabled({ BOT_VIDEO_MP3: '0' })).toBe(false);
    expect(botVideoMp3Enabled({ BOT_VIDEO_MP3: 'off' })).toBe(false);
  });
});

describe('importBotVideoAsMp3', () => {
  it('converte sul worker, copia su Blob e registra il brano PRIVATO dell’owner', async () => {
    const t = setup();
    const out = await importBotVideoAsMp3(input, t.deps);
    expect(out).toEqual({
      status: 'ok',
      uploadId: 'up-1',
      title: 'Canzone Bella',
      byteLength: 4,
      cover: false,
    });

    expect(t.calls[0]?.url).toBe('https://worker.test/audio');
    expect(JSON.parse(String(t.calls[0]?.init?.body))).toEqual({ file: `${FILE}.mp4` });
    expect((t.calls[0]?.init?.headers as Record<string, string>).authorization).toBe('Bearer k');
    expect(t.calls[1]?.url).toContain(`${FILE}.mp3`);
    // Preso l'MP3, il worker lo cancella subito (non aspetta la pulizia automatica).
    expect(t.calls[2]?.url).toBe(`https://worker.test/file/${FILE}.mp3`);
    expect(t.calls[2]?.init?.method).toBe('DELETE');
    expect((t.calls[2]?.init?.headers as Record<string, string>).authorization).toBe('Bearer k');

    expect(t.putImpl).toHaveBeenCalledWith(
      'public-uploads/telegram/canzone-bella.mp3',
      expect.any(Buffer),
      expect.objectContaining({
        access: 'private',
        token: 'blob-token',
        addRandomSuffix: true,
        contentType: 'audio/mpeg',
      }),
    );
    expect(t.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        uploaderUserId: 'admin-1',
        title: 'Canzone Bella',
        mimeType: 'audio/mpeg',
        byteLength: 4,
        durationSeconds: 199,
        published: false,
        blobPathname: 'public-uploads/telegram/canzone-bella-r4nd.mp3',
      }),
      select: { id: true },
    });
  });

  it('salta senza worker in modalità "serve" (link non del worker) e quando è spento', async () => {
    const t = setup();
    const direct = await importBotVideoAsMp3(
      { ...input, mediaUrl: 'https://cdn.example.com/v.mp4' },
      t.deps,
    );
    expect(direct.status).toBe('skipped');
    const off = await importBotVideoAsMp3(input, {
      ...t.deps,
      env: { ...ENV, BOT_VIDEO_MP3: '0' },
    });
    expect(off.status).toBe('skipped');
    expect(t.calls).toHaveLength(0);
  });

  it('errori del worker → messaggio chiaro, niente su Blob né nel database', async () => {
    for (const [status, text] of [
      [404, 'scaduto'],
      [422, 'traccia audio'],
      [503, 'occupato'],
    ] as const) {
      const t = setup({ audioStatus: status });
      const out = await importBotVideoAsMp3(input, t.deps);
      expect(out.status).toBe('failed');
      expect(out.status === 'failed' && out.detail).toContain(text);
      expect(t.putImpl).not.toHaveBeenCalled();
      expect(t.create).not.toHaveBeenCalled();
    }
  });

  it('MP3 non scaricabile: lo si cancella comunque dal worker', async () => {
    const t = setup();
    const fetchImpl = t.deps.fetchImpl as unknown as ReturnType<typeof vi.fn>;
    const original = fetchImpl.getMockImplementation() as
      | ((url: string, init?: RequestInit) => unknown)
      | undefined;
    fetchImpl.mockImplementation(async (url: string, init?: RequestInit) => {
      if (String(url).includes('.mp3?')) return new Response('no', { status: 500 });
      return original?.(url, init);
    });
    const out = await importBotVideoAsMp3(input, t.deps);
    expect(out.status).toBe('failed');
    expect(t.calls.some((c) => c.init?.method === 'DELETE' && c.url.endsWith(`${FILE}.mp3`))).toBe(
      true,
    );
  });

  it('tetto per account: oltre il massimo non converte', async () => {
    const t = setup({ count: BOT_MP3_MAX_PER_USER });
    const out = await importBotVideoAsMp3(input, t.deps);
    expect(out.status).toBe('failed');
    expect(t.calls).toHaveLength(0);
    expect(t.count).toHaveBeenCalledWith({
      where: {
        uploaderUserId: 'admin-1',
        blobPathname: { startsWith: 'public-uploads/telegram/' },
      },
    });
  });

  it('se il database non scrive, il file su Blob viene cancellato (niente orfani)', async () => {
    const t = setup({ createFails: true });
    const out = await importBotVideoAsMp3(input, t.deps);
    expect(out.status).toBe('failed');
    expect(t.delImpl).toHaveBeenCalledWith(
      'https://abc.public.blob.vercel-storage.com/public-uploads/telegram/canzone-bella-r4nd.mp3',
      { token: 'blob-token' },
    );
  });

  it('senza tempo rimasto non parte nemmeno la conversione', async () => {
    const t = setup();
    const out = await importBotVideoAsMp3({ ...input, budgetMs: 5_000 }, t.deps);
    expect(out.status).toBe('failed');
    expect(out.status === 'failed' && out.detail).toContain('tempo esaurito');
    expect(t.calls).toHaveLength(0);
  });

  it('store pubblico che rifiuta il privato: riprova come pubblico', async () => {
    const t = setup();
    t.putImpl.mockRejectedValueOnce(new Error('Cannot use private access on a public store'));
    const out = await importBotVideoAsMp3(input, t.deps);
    expect(out.status).toBe('ok');
    expect(t.putImpl.mock.calls.map((call) => (call[2] as { access: string }).access)).toEqual([
      'private',
      'public',
    ]);
  });

  it('Blob rifiuta entrambi: il motivo arriva nel messaggio, senza URL né token', async () => {
    const t = setup();
    t.putImpl.mockRejectedValue(
      new Error(
        'Vercel Blob: Access denied for https://x.blob.vercel-storage.com vercel_blob_rw_SECRET',
      ),
    );
    const out = await importBotVideoAsMp3(input, t.deps);
    expect(out.status).toBe('failed');
    const detail = out.status === 'failed' ? out.detail : '';
    expect(detail).toContain('Access denied');
    expect(detail).not.toContain('SECRET');
    expect(detail).not.toContain('https://');
    expect(t.create).not.toHaveBeenCalled();
  });

  it('senza Vercel Blob configurato fallisce subito', async () => {
    const t = setup();
    const out = await importBotVideoAsMp3(input, {
      ...t.deps,
      env: { YTDLP_SERVICE_URL: 'https://worker.test' },
    });
    expect(out).toEqual({ status: 'failed', detail: 'Vercel Blob non è configurato' });
  });
});
