// @polsia:user-owned — /evidenza: opzioni del comando, nome del file, aggiornamento di diritti.json
// e titoli.json, e flusso completo con uno store finto (nessuna rete reale).
// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/db', () => ({ prisma: {} }));
vi.mock('@/lib/env', () => ({ env: {} }));
vi.mock('@/lib/admin/featured-catalog-refresh.server', () => ({
  refreshFeaturedCatalogNow: vi.fn(),
}));
vi.mock('@/lib/music/public-uploads.server', () => ({
  BOT_MP3_PREFIX: 'public-uploads/telegram/',
}));

import { BlobNotFoundError } from '@vercel/blob';
import {
  appendRightsEntry,
  appendTitleEntry,
  type BlobDeps,
  checkFeaturedManifests,
  EVIDENZA_COMMAND,
  featuredNames,
  featuredPathname,
  parseEvidenzaArgs,
  publishBotVideoAsFeatured,
} from '@/lib/business/bot-featured.server';
import { parseRightsManifest } from '@/lib/music/featured-rights.server';
import { parseHomeTrackNames } from '@/lib/music/home-track-names';

describe('comando /evidenza', () => {
  it('riconosce /evidenza e /evidenza@Bot', () => {
    expect(EVIDENZA_COMMAND.exec('/evidenza https://x licenza=cc0')?.[1]).toBe(
      'https://x licenza=cc0',
    );
    expect(EVIDENZA_COMMAND.test('/evidenza@SolcoBot')).toBe(true);
    expect(EVIDENZA_COMMAND.test('/evidenzaX')).toBe(false);
  });

  it('legge link, licenza, titolare e i facoltativi (anche fra virgolette)', () => {
    const out = parseEvidenzaArgs(
      'https://youtu.be/abc licenza=propria titolare="Mario Rossi" titolo="Ciao mondo" artista=Io genere="Pop" offline=no cartella="Novità" prova="contratto 2026"',
    );
    expect(out).toEqual({
      ok: true,
      request: {
        query: 'https://youtu.be/abc',
        licenza: 'propria',
        titolare: 'Mario Rossi',
        titolo: 'Ciao mondo',
        artista: 'Io',
        genere: 'Pop',
        offline: false,
        cartella: 'Novità',
        prova: 'contratto 2026',
        testo: true,
      },
    });
  });

  it('testo acceso di default, testo=no lo spegne', () => {
    const on = parseEvidenzaArgs('https://x licenza=cc0 titolare=A');
    expect(on.ok && on.request.testo).toBe(true);
    const off = parseEvidenzaArgs('https://x licenza=cc0 titolare=A testo=no');
    expect(off.ok && off.request.testo).toBe(false);
    expect(parseEvidenzaArgs('https://x licenza=cc0 titolare=A testo=forse')).toMatchObject({
      ok: false,
      error: 'testo=si oppure testo=no',
    });
  });

  it('senza licenza o titolare non parte (la dichiarazione è dell’owner)', () => {
    expect(parseEvidenzaArgs('https://x titolare="A"')).toMatchObject({
      ok: false,
      error: expect.stringContaining('manca licenza'),
    });
    expect(parseEvidenzaArgs('https://x licenza=cc0')).toMatchObject({
      ok: false,
      error: expect.stringContaining('manca titolare'),
    });
    expect(parseEvidenzaArgs('https://x licenza=cc-by-nc titolare=A')).toMatchObject({
      ok: false,
      error: expect.stringContaining('non valida'),
    });
    expect(parseEvidenzaArgs('licenza=cc0 titolare=A')).toMatchObject({
      ok: false,
      error: expect.stringContaining('link'),
    });
    expect(parseEvidenzaArgs('https://x licenza=cc0 titolare=A colore=blu')).toMatchObject({
      ok: false,
      error: 'opzione sconosciuta: colore',
    });
  });
});

describe('nome e percorso del brano', () => {
  it('«Artista - Titolo» dal video, oppure dal comando', () => {
    expect(featuredNames({}, 'Queen - Bohemian Rhapsody')).toEqual({
      title: 'Bohemian Rhapsody',
      artist: 'Queen',
    });
    expect(featuredNames({ titolo: 'Altro' }, 'Queen - X')).toEqual({
      title: 'Altro',
      artist: null,
    });
    expect(featuredNames({ artista: 'Io' }, 'Solo titolo')).toEqual({
      title: 'Solo titolo',
      artist: 'Io',
    });
  });

  it('percorso sicuro, con cartella e numero se il nome è già preso', () => {
    expect(featuredPathname({ title: 'A/B: c?', artist: 'X' }, undefined)).toBe('X - A B c.mp3');
    expect(featuredPathname({ title: 'T', artist: null }, 'Pop', 2)).toBe('Pop/T (2).mp3');
    expect(featuredPathname({ title: '...', artist: null }, undefined)).toBe('Brano.mp3');
  });
});

describe('diritti.json e titoli.json', () => {
  it('crea il manifest se manca, con una voce che la Home accetta', () => {
    const r = appendRightsEntry(null, {
      file: 'Io - Ciao.mp3',
      licenza: 'propria',
      titolare: 'Io',
      genere: 'Pop',
      offline: true,
      testo: true,
    });
    expect(r.ok).toBe(true);
    const parsed = parseRightsManifest(r.ok ? r.json : '');
    expect(parsed).toMatchObject({ ok: true, skipped: 0 });
    expect(parsed.ok && parsed.entries[0]).toMatchObject({
      file: 'Io - Ciao.mp3',
      licenza: 'propria',
      titolare: 'Io',
      genere: 'Pop',
      offline: true,
      testo: true,
    });
  });

  it('aggiunge in fondo senza toccare le voci esistenti', () => {
    const before = JSON.stringify({
      versione: 1,
      brani: [{ file: 'a.mp3', licenza: 'cc0', titolare: 'A' }],
    });
    const r = appendRightsEntry(before, { file: 'b.mp3', licenza: 'cc-by', titolare: 'B' });
    expect(r.ok && JSON.parse(r.json).brani).toEqual([
      { file: 'a.mp3', licenza: 'cc0', titolare: 'A' },
      { file: 'b.mp3', licenza: 'cc-by', titolare: 'B' },
    ]);
  });

  it('un manifest rotto NON viene sovrascritto', () => {
    expect(appendRightsEntry('{oops', { file: 'b.mp3', licenza: 'cc0', titolare: 'B' })).toEqual({
      ok: false,
      error: 'diritti.json non è un JSON valido: correggilo prima',
    });
    expect(
      appendTitleEntry('{"versione":2,"brani":[]}', { file: 'b', titolo: 't', artista: null }),
    ).toMatchObject({ ok: false });
  });

  it('titoli.json: voce leggibile dalla Home (artista vuoto = nessun artista)', () => {
    const r = appendTitleEntry(null, { file: 'x.mp3', titolo: 'Titolo', artista: null });
    const names = parseHomeTrackNames(r.ok ? r.json : '');
    expect(names.ok).toBe(true);
    expect(names.ok && names.names.get('x.mp3')).toEqual({
      title: 'Titolo',
      artist: null,
    });
  });
});

// ── Store finto ─────────────────────────────────────────────────────────────────────────────────

type FakeObject = { body: string | Buffer; access: 'public' | 'private'; etag: string };

function fakeStore(initial: Record<string, string> = {}, opts: { failRightsWrite?: boolean } = {}) {
  const objects = new Map<string, FakeObject>();
  let n = 0;
  for (const [k, v] of Object.entries(initial)) {
    objects.set(k, { body: v, access: 'private', etag: `e${n++}` });
  }
  const urlOf = (p: string, access: string) =>
    `https://s.${access}.blob.vercel-storage.com/${encodeURI(p)}`;
  const blob = {
    head: vi.fn(async (pathname: string) => {
      const o = objects.get(pathname);
      if (!o) throw new BlobNotFoundError();
      return { url: urlOf(pathname, o.access), size: Buffer.byteLength(o.body), etag: o.etag };
    }),
    get: vi.fn(async (pathname: string) => {
      const o = objects.get(pathname);
      if (!o) return null;
      return { statusCode: 200, stream: new Response(o.body).body, headers: new Headers() };
    }),
    put: vi.fn(
      async (pathname: string, body: string | Buffer, options: Record<string, unknown>) => {
        if (opts.failRightsWrite && pathname === 'diritti.json')
          throw new Error('Vercel Blob: rete');
        const existing = objects.get(pathname);
        if (existing && !options.allowOverwrite) throw new Error('already exists');
        if (existing && options.ifMatch !== existing.etag) throw new Error('precondition failed');
        const access = options.access as 'public' | 'private';
        objects.set(pathname, { body, access, etag: `e${n++}` });
        return { url: urlOf(pathname, access), pathname };
      },
    ),
    del: vi.fn(async (url: string) => {
      for (const [k, o] of objects) if (urlOf(k, o.access) === url) objects.delete(k);
    }),
  };
  return { blob: blob as unknown as BlobDeps, objects, raw: blob };
}

const FILE = 'a'.repeat(32);
const ENV = {
  YTDLP_SERVICE_URL: 'https://worker.test',
  YTDLP_SERVICE_KEY: 'k',
  BLOB_READ_WRITE_TOKEN: 'blob-token',
};

function workerFetch() {
  return vi.fn(async (url: string | URL | Request) => {
    const u = String(url);
    if (u.endsWith('/audio')) {
      return Response.json({
        url: `https://worker.test/file/${FILE}.mp3?exp=1&sig=y`,
        file: `${FILE}.mp3`,
        durationSeconds: 200,
        filesize: 3,
        cover: true,
      });
    }
    return new Response(new Uint8Array([0x49, 0x44, 0x33]));
  }) as unknown as typeof fetch;
}

const request = {
  query: 'https://youtu.be/abc',
  licenza: 'propria' as const,
  titolare: 'Mario Rossi',
  genere: 'Pop',
  testo: true,
};

describe('publishBotVideoAsFeatured', () => {
  const input = {
    request,
    videoTitle: 'Queen - Bohemian Rhapsody',
    mediaUrl: `https://worker.test/file/${FILE}.mp4?exp=1&sig=x`,
    budgetMs: 90_000,
  };

  it('MP3 nello store + voce in diritti.json e titoli.json + catalogo rinfrescato', async () => {
    const store = fakeStore({
      'diritti.json': JSON.stringify({
        versione: 1,
        brani: [{ file: 'vecchio.mp3', licenza: 'cc0', titolare: 'X' }],
      }),
    });
    const refresh = vi.fn(async () => undefined);
    const out = await publishBotVideoAsFeatured(input, {
      env: ENV,
      fetchImpl: workerFetch(),
      blob: store.blob,
      refresh,
    });
    expect(out).toEqual({
      status: 'ok',
      pathname: 'Queen - Bohemian Rhapsody.mp3',
      title: 'Bohemian Rhapsody',
      artist: 'Queen',
      byteLength: 3,
      cover: true,
      warnings: [],
    });
    expect(store.objects.get('Queen - Bohemian Rhapsody.mp3')?.access).toBe('private');

    const rights = JSON.parse(String(store.objects.get('diritti.json')?.body));
    expect(rights.brani).toEqual([
      { file: 'vecchio.mp3', licenza: 'cc0', titolare: 'X' },
      {
        file: 'Queen - Bohemian Rhapsody.mp3',
        licenza: 'propria',
        titolare: 'Mario Rossi',
        testo: true,
        genere: 'Pop',
      },
    ]);
    const titles = JSON.parse(String(store.objects.get('titoli.json')?.body));
    expect(titles).toEqual({
      versione: 1,
      brani: [
        { file: 'Queen - Bohemian Rhapsody.mp3', titolo: 'Bohemian Rhapsody', artista: 'Queen' },
      ],
    });
    // diritti.json riscritto solo se nessuno l'aveva cambiato (ETag).
    const rightsPut = store.raw.put.mock.calls.find((c) => c[0] === 'diritti.json');
    expect(rightsPut?.[2]).toMatchObject({
      allowOverwrite: true,
      ifMatch: 'e0',
      access: 'private',
    });
    expect(refresh).toHaveBeenCalled();
  });

  it('testo=no: nessun campo testo nella voce', async () => {
    const store = fakeStore();
    await publishBotVideoAsFeatured(
      { ...input, request: { ...request, testo: false } },
      { env: ENV, fetchImpl: workerFetch(), blob: store.blob, refresh: async () => undefined },
    );
    const rights = JSON.parse(String(store.objects.get('diritti.json')?.body));
    expect(rights.brani[0]).not.toHaveProperty('testo');
  });

  it('nome già preso → «(2)»', async () => {
    const store = fakeStore({ 'Queen - Bohemian Rhapsody.mp3': 'x' });
    const out = await publishBotVideoAsFeatured(input, {
      env: ENV,
      fetchImpl: workerFetch(),
      blob: store.blob,
      refresh: async () => undefined,
    });
    expect(out.status === 'ok' && out.pathname).toBe('Queen - Bohemian Rhapsody (2).mp3');
  });

  it('diritti.json non scrivibile → l’MP3 viene tolto (mai un brano senza diritti)', async () => {
    const store = fakeStore({}, { failRightsWrite: true });
    const out = await publishBotVideoAsFeatured(input, {
      env: ENV,
      fetchImpl: workerFetch(),
      blob: store.blob,
      refresh: async () => undefined,
    });
    expect(out.status).toBe('failed');
    expect(out.status === 'failed' && out.detail).toContain('brano tolto');
    expect(store.objects.has('Queen - Bohemian Rhapsody.mp3')).toBe(false);
    expect(store.objects.has('titoli.json')).toBe(false);
  });

  it('diritti.json rotto: niente scaricato, niente scritto', async () => {
    const store = fakeStore({ 'diritti.json': '{rotto' });
    expect(await checkFeaturedManifests(ENV, store.blob)).toBe(
      'diritti.json non è un JSON valido: correggilo prima',
    );
    expect(store.raw.put).not.toHaveBeenCalled();
  });

  it('catalogo non rinfrescato: il brano resta, con un avviso', async () => {
    const store = fakeStore();
    const out = await publishBotVideoAsFeatured(input, {
      env: ENV,
      fetchImpl: workerFetch(),
      blob: store.blob,
      refresh: async () => {
        throw new Error('db giù');
      },
    });
    expect(out.status).toBe('ok');
    expect(out.status === 'ok' && out.warnings[0]).toContain('catalogo non rinfrescato');
  });
});
