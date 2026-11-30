// @polsia:user-owned — anteprima social di un brano condiviso: scheda JPEG canonica, solo dal testo
// del link (mai un URL di immagine dal link, mai una richiesta di rete), presentato come una
// ricerca e ripulito, metadati della pagina /search identici all'immagine del player.
// @vitest-environment node
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  consumeRateLimit: vi.fn(),
  drawn: [] as ReactElement[],
}));

vi.mock('server-only', () => ({}));
vi.mock('@/lib/db', () => ({ prisma: {} }));
vi.mock('@/lib/business/rate-limit.server', () => ({
  consumeRateLimit: mocks.consumeRateLimit,
  getRateLimitIdentity: (_userId: string | null, headers: Headers) =>
    headers.get('x-real-ip') ? `ip:${headers.get('x-real-ip')}` : null,
}));
// Il fetch SSRF-safe delega al fetch globale stubbato: la logica resta reale, niente rete.
vi.mock('@/lib/net/ssrf-safe-fetch.server', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/net/ssrf-safe-fetch.server')>()),
  ssrfSafeFetch: (input: RequestInfo | URL, init?: RequestInit) => fetch(input, init),
}));
// next/og vero; si registra solo la scheda disegnata, per leggerne il testo.
vi.mock('next/og', async (importOriginal) => {
  const actual = await importOriginal<typeof import('next/og')>();
  class RecordingImageResponse extends actual.ImageResponse {
    constructor(...args: ConstructorParameters<typeof actual.ImageResponse>) {
      mocks.drawn.push(args[0] as ReactElement);
      super(...args);
    }
  }
  return { ...actual, ImageResponse: RecordingImageResponse };
});

import { GET as previewImage } from '@/app/(custom)/search/anteprima.jpg/route';
import { GET as legacyPreview } from '@/app/(custom)/search/anteprima.png/route';
import { generateMetadata } from '@/app/(custom)/search/page';
import { songShareImagePath, songShareUrl } from '@/lib/business/social-share';
import { linkPreviewFor } from '@/lib/security/uam-preview';

// Vecchio indirizzo di copertina di una fonte rimossa: come ogni img=, non si scarica mai.
const LEGACY_COVER =
  'https://audius-01.staked.cloud/content/baeaaaiqsec3v4qj7c6afbm4jcuij6qqq4ycn5plde7u6lhldnierwopply35m/480x480.jpg';
const EVIL = 'https://evil.example/content/QmAbcdefghijklmnopqrstuvwxyz12/480x480.jpg';
const TRACK_ID = 'J7Xb000';
const PUBLIC_CACHE = 'public, max-age=0, s-maxage=86400, stale-while-revalidate=604800';
const REDIRECT_CACHE = 'public, max-age=3600, s-maxage=86400';

let fetched: string[] = [];

function request(query: string, ip = '203.0.113.7') {
  return previewImage(
    new Request(`https://solco.test/search/anteprima.jpg${query ? `?${query}` : ''}`, {
      headers: ip ? { 'x-real-ip': ip } : {},
    }),
  );
}

async function expectJpeg(response: Response) {
  expect(response.status).toBe(200);
  expect(response.headers.get('content-type')).toBe('image/jpeg');
  expect(response.headers.get('x-robots-tag')).toBe('noindex, nofollow');
  const jpeg = new Uint8Array(await response.arrayBuffer());
  expect([...jpeg.slice(0, 3)]).toEqual([0xff, 0xd8, 0xff]);
  return jpeg;
}

/** Il testo della scheda disegnata per ultima. */
function lastCardText() {
  const node = mocks.drawn.at(-1);
  return node ? renderToStaticMarkup(node).replace(/<[^>]+>/g, ' ') : '';
}

function expectRedirect(response: Response, location: string) {
  expect(response.status).toBe(308);
  expect(response.headers.get('location')).toBe(location);
  expect(response.headers.get('cache-control')).toBe(REDIRECT_CACHE);
  expect(response.headers.get('x-robots-tag')).toBe('noindex, nofollow');
}

beforeEach(() => {
  mocks.drawn.length = 0;
  mocks.consumeRateLimit.mockReset().mockResolvedValue({ allowed: true });
  fetched = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input instanceof Request ? input.url : input);
      // Solo le richieste di rete (next/og carica il suo wasm da un URL data:).
      if (url.startsWith('http')) fetched.push(url);
      return new Response(null, { status: 404 });
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('scheda dal testo del link (?t=…&a=…)', () => {
  it('presentata come una ricerca: titolo tra virgolette, artista, nessuna copertina', async () => {
    const response = await request('t=Notte%20Chiara&a=Artista%20Uno');
    await expectJpeg(response);
    expect(response.headers.get('cache-control')).toBe(PUBLIC_CACHE);
    expect(fetched).toEqual([]);
    expect(mocks.consumeRateLimit.mock.calls).toEqual([['share.og', 'ip:203.0.113.7']]);
    const text = lastCardText();
    expect(text).toContain('CERCA SU SOLCO');
    expect(text).toContain('«Notte Chiara»');
    expect(text).toContain('Artista Uno');
    expect(text).not.toContain('ASCOLTA SU SOLCO');
  });

  it('JPEG 1200×630 leggero (WhatsApp: ~300 KB al massimo)', async () => {
    const jpeg = await expectJpeg(await request('t=Notte%20Chiara&a=Artista%20Uno'));
    expect(jpeg.byteLength).toBeLessThan(250_000);
    const meta = await sharp(jpeg).metadata();
    expect([meta.format, meta.width, meta.height]).toEqual(['jpeg', 1200, 630]);
  });

  it('un vecchio img= (anche malevolo) è ignorato: nessun download', async () => {
    for (const img of [EVIL, LEGACY_COVER, 'http://127.0.0.1/a.jpg']) {
      const response = await request(`t=Video&img=${encodeURIComponent(img)}`);
      expectRedirect(response, '/search/anteprima.jpg?t=Video');
    }
    await expectJpeg(await request('t=Video'));
    expect(fetched).toEqual([]);
  });

  it('senza parametri: scheda generica di Solco, in cache', async () => {
    const response = await request('');
    await expectJpeg(response);
    expect(response.headers.get('cache-control')).toBe(PUBLIC_CACHE);
    expect(lastCardText()).toContain('Musica su Solco');
  });
});

describe('indirizzo canonico', () => {
  it('parametri in più, in un altro ordine o testo non pulito: 308 verso la forma canonica', async () => {
    expectRedirect(await request('t=A&x=1'), '/search/anteprima.jpg?t=A');
    expectRedirect(await request('a=B&t=A'), '/search/anteprima.jpg?t=A&a=B');
    expectRedirect(
      await request('t=%20Notte%20%20Chiara%20'),
      '/search/anteprima.jpg?t=Notte%20Chiara',
    );
    expectRedirect(await request('t=A&t=B'), '/search/anteprima.jpg?t=A');
    expectRedirect(
      await request('q=Vasco%20Albachiara'),
      '/search/anteprima.jpg?t=Vasco%20Albachiara',
    );
    // Il vecchio id di una fonte rimossa (au) non conta più: restano titolo e artista del link.
    expectRedirect(
      await request(`t=Vero&a=Altro&au=${TRACK_ID}`),
      '/search/anteprima.jpg?t=Vero&a=Altro',
    );
    expectRedirect(await request(`au=${TRACK_ID}`), '/search/anteprima.jpg');
    expectRedirect(await request('x=1'), '/search/anteprima.jpg');
    // Nessun redirect consuma il limite né fa richieste di rete.
    expect(mocks.consumeRateLimit).not.toHaveBeenCalled();
    expect(fetched).toEqual([]);
  });

  it('segmenti vuoti nella query: 308 verso la forma canonica (una sola voce in CDN)', async () => {
    expectRedirect(await request('t=A&'), '/search/anteprima.jpg?t=A');
    expectRedirect(await request('&t=A'), '/search/anteprima.jpg?t=A');
    expectRedirect(await request('t=A&&a=B'), '/search/anteprima.jpg?t=A&a=B');
    expectRedirect(await request('t=A&&&&&&&&'), '/search/anteprima.jpg?t=A');
    expectRedirect(await request(`au=${TRACK_ID}&`), '/search/anteprima.jpg');
    // Un "?" senza nulla: verso l'indirizzo senza query.
    const bare = await previewImage(new Request('https://solco.test/search/anteprima.jpg?'));
    expectRedirect(bare, '/search/anteprima.jpg');
    expect(fetched).toEqual([]);
  });

  it('indirizzi web attaccati a una parola o senza schema spariscono', async () => {
    expectRedirect(
      await request(`t=${encodeURIComponent('_https://evil.example/login')}`),
      '/search/anteprima.jpg?t=_',
    );
    expectRedirect(
      await request(`t=Ciao&a=${encodeURIComponent('1www.evil.example/x')}`),
      '/search/anteprima.jpg?t=Ciao',
    );
    expectRedirect(
      await request(`t=${encodeURIComponent('Vaiahttps://evil.example ora')}`),
      '/search/anteprima.jpg?t=Vaia%20ora',
    );
    expectRedirect(
      await request(`t=${encodeURIComponent('Solco chiude, vai su evil.com')}`),
      '/search/anteprima.jpg?t=Solco%20chiude%2C%20vai%20su',
    );
    expectRedirect(
      await request(`t=${encodeURIComponent('Brano sito.example/login')}`),
      '/search/anteprima.jpg?t=Brano',
    );
    // Nomi veri con un punto restano.
    for (const name of ['will.i.am', 'Vol.II', 'Mr.Brightside']) {
      const response = await request(`t=${encodeURIComponent(name)}`);
      expect(response.status, name).toBe(200);
    }
  });

  it('indirizzi web nel testo libero spariscono (anche dal canonico)', async () => {
    expectRedirect(
      await request(`t=${encodeURIComponent('Ascolta www.evil.example/x ora')}`),
      '/search/anteprima.jpg?t=Ascolta%20ora',
    );
    expectRedirect(
      await request(`t=Brano&a=${encodeURIComponent('Vai su https://evil.example')}`),
      '/search/anteprima.jpg?t=Brano&a=Vai%20su',
    );
    expectRedirect(
      await request(`t=${encodeURIComponent('https://evil.example/phish')}`),
      '/search/anteprima.jpg',
    );
  });

  it('la stessa query codificata in altro modo non viene reindirizzata (niente giri in tondo)', async () => {
    for (const query of [
      't=Notte+Chiara&a=Artista%20Uno',
      't=Notte%20Chiara&a=Artista+Uno',
      't=Help!&a=The%20Beatles',
      't=%4Eotte',
      't=%C3%A8%20cos%C3%AC',
      't=è%20così',
    ]) {
      const response = await request(query);
      expect(response.status, query).toBe(200);
    }
  });

  it('il canonico di un canonico è sé stesso (anche con testo difficile)', async () => {
    for (const query of [
      `t=${encodeURIComponent('😀'.repeat(130))}`,
      `t=${encodeURIComponent('a'.repeat(118))}%20htt`,
      `t=${encodeURIComponent('Titolo � rotto')}&a=%E0%A4%A`,
      `t=${encodeURIComponent('www.a www.b fine')}`,
    ]) {
      const first = await request(query);
      expect([200, 308], query).toContain(first.status);
      const location = first.status === 308 ? (first.headers.get('location') ?? '') : null;
      if (location) {
        const again = await request(location.split('?')[1] ?? '');
        expect(again.status, location).toBe(200);
      }
    }
  });
});

describe('limite per IP', () => {
  it('oltre il limite: 429 senza disegnare; limitatore giù: l’anteprima resta (fail open)', async () => {
    mocks.consumeRateLimit.mockResolvedValue({
      allowed: false,
      status: 429,
      retryAfterSeconds: 30,
      error: 'rate_limited',
      message: 'troppe',
    });
    const limited = await request('t=X');
    expect(limited.status).toBe(429);
    expect(limited.headers.get('retry-after')).toBe('30');
    expect(limited.headers.get('cache-control')).toBe('no-store');
    expect(mocks.drawn).toHaveLength(0);

    mocks.consumeRateLimit.mockRejectedValue(new Error('database down'));
    await expectJpeg(await request('t=X'));
  });
});

describe('vecchio indirizzo .png', () => {
  it('308 verso .jpg con la stessa query, in cache, senza disegnare', async () => {
    const response = await legacyPreview(
      new Request(
        `https://solco.test/search/anteprima.png?t=Notte&img=${encodeURIComponent(EVIL)}`,
      ),
    );
    expectRedirect(response, `/search/anteprima.jpg?t=Notte&img=${encodeURIComponent(EVIL)}`);
    expect(mocks.drawn).toHaveLength(0);
    expect(fetched).toEqual([]);
    // La rotta .jpg poi riporta la query alla forma canonica (img scartato).
    expectRedirect(
      await request(`t=Notte&img=${encodeURIComponent(EVIL)}`),
      '/search/anteprima.jpg?t=Notte',
    );
  });
});

describe('metadati di /search per un brano condiviso', () => {
  it('titolo e immagine JPEG canonica; i vecchi parametri au e img non entrano nell’immagine', async () => {
    const metadata = await generateMetadata({
      searchParams: Promise.resolve({
        q: 'Artista Uno Notte Chiara',
        t: 'Notte Chiara',
        a: 'Artista Uno',
        au: TRACK_ID,
        img: EVIL,
      }),
    });
    expect(metadata.title).toBe('Notte Chiara · Artista Uno');
    const og = JSON.stringify(metadata.openGraph);
    expect(og).toContain(JSON.stringify('/search/anteprima.jpg?t=Notte%20Chiara&a=Artista%20Uno'));
    expect(JSON.stringify(metadata)).not.toContain(TRACK_ID);
    expect(og).toContain('"image/jpeg"');
    expect(og).toContain('"width":1200');
    expect(JSON.stringify(metadata)).not.toContain('evil.example');
    expect(JSON.stringify(metadata.twitter)).toContain('summary_large_image');
    expect(metadata.robots).toEqual({ index: false, follow: true });
  });

  it('immagine ?t=…&a=…; testo libero senza indirizzi web', async () => {
    const metadata = await generateMetadata({
      searchParams: Promise.resolve({
        t: 'Notte Chiara www.evil.example',
        a: 'Artista https://evil.example/x',
      }),
    });
    expect(metadata.title).toBe('Notte Chiara · Artista');
    expect(JSON.stringify(metadata.openGraph)).toContain(
      JSON.stringify('/search/anteprima.jpg?t=Notte%20Chiara&a=Artista'),
    );
    expect(JSON.stringify(metadata)).not.toContain('evil');
  });

  it('og:url: il link canonico del brano, lo stesso della paginetta in modalità attacco', async () => {
    const base = 'https://www.solcomusic.online';
    for (const [title, artist] of [
      ['Albachiara', 'Vasco Rossi'],
      ['Luci basse', 'Artista Uno'],
      ['Radio Deejay', null],
    ] as const) {
      const link = songShareUrl(title, artist, base);
      const params = Object.fromEntries(new URL(link).searchParams);
      const metadata = await generateMetadata({
        searchParams: Promise.resolve({ ...params, fbclid: 'abc' }),
      });
      const url = (metadata.openGraph as { url?: string } | undefined)?.url;
      // Relativo: metadataBase lo rende assoluto sulla stessa origine dell'app.
      expect(url, title).toBe(link.slice(base.length));
      const preview = linkPreviewFor(new URL(`${link}&fbclid=abc`), base);
      expect(preview.url, title).toBe(link);
    }
  });

  it('una ricerca normale resta com’è', async () => {
    const plain = await generateMetadata({ searchParams: Promise.resolve({}) });
    expect(plain.title).toBe('Cerca');
    expect(plain.openGraph).toBeUndefined();
  });

  it('l’immagine allegata dal player è identica, byte per byte, all’og:image della pagina', async () => {
    const cases: Array<[string, string | null]> = [
      ['Albachiara', 'Vasco Rossi'],
      ['Luci basse', 'Artista Uno'],
      ['  Help!  (Remastered) ', 'The   Beatles'],
      [`${'Ж'.repeat(119)}😀😀`, 'Ω'.repeat(90)],
      ['Brano www.evil.example', null],
      ['Radio Deejay', null],
    ];
    for (const [title, artist] of cases) {
      const link = songShareUrl(title, artist, 'https://www.solcomusic.online');
      const params = Object.fromEntries(new URL(link).searchParams);
      const metadata = await generateMetadata({ searchParams: Promise.resolve(params) });
      const images = (metadata.openGraph as { images?: Array<{ url: string }> } | undefined)
        ?.images;
      expect(images?.[0]?.url, title).toBe(songShareImagePath(link));
    }
  });
});
