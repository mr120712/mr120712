// @polsia:user-owned — anteprima social del quiz musicale (quiz/anteprima.jpg): scheda JPEG
// canonica, titolo del link ripulito con un grande «?» (mai una copertina, mai un URL dal link, mai
// una richiesta di rete), mai l'artista; stessa difesa della scheda dei brani (308 canonico, segmenti vuoti,
// limite per IP, nessuna cache per una scheda incompleta).
// @vitest-environment node
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  consumeRateLimit: vi.fn(),
  drawn: [] as ReactElement[],
  failDraws: 0,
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
// next/og vero; si registra la scheda disegnata (per leggerne testo e copertina) e un disegno può
// fallire su richiesta, per provare i ripieghi.
vi.mock('next/og', async (importOriginal) => {
  const actual = await importOriginal<typeof import('next/og')>();
  class RecordingImageResponse extends actual.ImageResponse {
    constructor(...args: ConstructorParameters<typeof actual.ImageResponse>) {
      mocks.drawn.push(args[0] as ReactElement);
      if (mocks.failDraws > 0) {
        mocks.failDraws -= 1;
        throw new Error('disegno non riuscito');
      }
      super(...args);
    }
  }
  return { ...actual, ImageResponse: RecordingImageResponse };
});

import { GET as quizImage } from '@/app/(custom)/quiz/anteprima.jpg/route';

const EVIL = 'https://evil.example/content/QmAbcdefghijklmnopqrstuvwxyz12/480x480.jpg';
const TRACK_ID = 'J7Xb000';
const PUBLIC_CACHE = 'public, max-age=0, s-maxage=86400, stale-while-revalidate=604800';
const REDIRECT_CACHE = 'public, max-age=3600, s-maxage=86400';

let fetched: string[] = [];

function request(query: string, ip = '203.0.113.7') {
  return quizImage(
    new Request(`https://solco.test/quiz/anteprima.jpg${query ? `?${query}` : ''}`, {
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

function lastCardMarkup() {
  const node = mocks.drawn.at(-1);
  return node ? renderToStaticMarkup(node) : '';
}

/** Il testo della scheda disegnata per ultima. */
function lastCardText() {
  return lastCardMarkup()
    .replace(/<[^>]+>/g, ' ')
    .replace(/&#x27;/g, "'")
    .replace(/&amp;/g, '&');
}

/** La copertina disegnata (data URL), se c'è. */
function lastCover(): Buffer | null {
  const match = /src="data:image\/jpeg;base64,([^"]+)"/.exec(lastCardMarkup());
  return match?.[1] ? Buffer.from(match[1], 'base64') : null;
}

function expectRedirect(response: Response, location: string) {
  expect(response.status).toBe(308);
  expect(response.headers.get('location')).toBe(location);
  expect(response.headers.get('cache-control')).toBe(REDIRECT_CACHE);
  expect(response.headers.get('x-robots-tag')).toBe('noindex, nofollow');
}

beforeEach(() => {
  mocks.drawn.length = 0;
  mocks.failDraws = 0;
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

describe('quiz dal titolo del link (?t=)', () => {
  it('titolo tra « », grande «?» e nessuna copertina; in cache', async () => {
    const response = await request('t=Notte%20Chiara');
    await expectJpeg(response);
    expect(response.headers.get('cache-control')).toBe(PUBLIC_CACHE);
    expect(fetched).toEqual([]);
    const text = lastCardText();
    expect(text).toContain('QUIZ MUSICALE · SOLCO');
    expect(text).toContain('Chi interpreta');
    expect(text).toContain('«Notte Chiara»?');
    expect(text).toContain('?');
    expect(lastCover()).toBeNull();
  });

  it('JPEG 1200×630 leggero, con il limite per IP «share.og» e nessun limite di una fonte rimossa', async () => {
    const response = await request('t=Luci%20basse');
    const jpeg = await expectJpeg(response);
    expect(jpeg.byteLength).toBeLessThan(250_000);
    const meta = await sharp(jpeg).metadata();
    expect([meta.format, meta.width, meta.height]).toEqual(['jpeg', 1200, 630]);
    expect(mocks.consumeRateLimit.mock.calls).toEqual([['share.og', 'ip:203.0.113.7']]);
    expect(lastCardText()).toContain('Gira la carta su Solco');
    expect(fetched).toEqual([]);
  });

  it('disegno fallito: si ripiega sulla scheda generica, mai in cache', async () => {
    mocks.failDraws = 1;
    const response = await request('t=Luci%20basse');
    await expectJpeg(response);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(lastCover()).toBeNull();
  });

  it('senza parametri: scheda generica del quiz, in cache', async () => {
    const response = await request('');
    await expectJpeg(response);
    expect(response.headers.get('cache-control')).toBe(PUBLIC_CACHE);
    expect(lastCardText()).toContain('Quiz musicale su Solco');
  });
});

describe('indirizzo canonico', () => {
  it('parametri in più, ripetuti, l’artista o un img: 308 verso la forma canonica', async () => {
    expectRedirect(await request('t=A&x=1'), '/quiz/anteprima.jpg?t=A');
    expectRedirect(await request('t=A&a=Artista'), '/quiz/anteprima.jpg?t=A');
    expectRedirect(await request('t=A&t=B'), '/quiz/anteprima.jpg?t=A');
    expectRedirect(
      await request('t=%20Notte%20%20Chiara%20'),
      '/quiz/anteprima.jpg?t=Notte%20Chiara',
    );
    expectRedirect(
      await request(`t=Video&img=${encodeURIComponent(EVIL)}`),
      '/quiz/anteprima.jpg?t=Video',
    );
    // Il vecchio id di una fonte rimossa (au) non conta più: resta solo il titolo, o la generica.
    expectRedirect(await request(`t=Vero&au=${TRACK_ID}`), '/quiz/anteprima.jpg?t=Vero');
    expectRedirect(await request(`au=${TRACK_ID}&t=Vero`), '/quiz/anteprima.jpg?t=Vero');
    expectRedirect(await request(`au=${TRACK_ID}`), '/quiz/anteprima.jpg');
    // Un codice di quiz (con la risposta) non entra mai nell'indirizzo dell'immagine.
    expectRedirect(await request('c=1.QnJhbm8fQXJ0aXN0YQ&t=A'), '/quiz/anteprima.jpg?t=A');
    expectRedirect(await request('x=1'), '/quiz/anteprima.jpg');
    expectRedirect(
      await request(`t=${encodeURIComponent('Ascolta www.evil.example/x ora')}`),
      '/quiz/anteprima.jpg?t=Ascolta%20ora',
    );
    // Nessun redirect consuma il limite né fa richieste di rete.
    expect(mocks.consumeRateLimit).not.toHaveBeenCalled();
    expect(fetched).toEqual([]);
    expect(mocks.drawn).toHaveLength(0);
  });

  it('segmenti vuoti nella query: 308 verso la forma canonica (una sola voce in CDN)', async () => {
    expectRedirect(await request('t=A&'), '/quiz/anteprima.jpg?t=A');
    expectRedirect(await request('&t=A'), '/quiz/anteprima.jpg?t=A');
    expectRedirect(await request('t=A&&&&'), '/quiz/anteprima.jpg?t=A');
    expectRedirect(await request(`au=${TRACK_ID}&`), '/quiz/anteprima.jpg');
    const bare = await quizImage(new Request('https://solco.test/quiz/anteprima.jpg?'));
    expectRedirect(bare, '/quiz/anteprima.jpg');
    expect(fetched).toEqual([]);
  });

  it('la stessa query codificata in altro modo non viene reindirizzata (niente giri in tondo)', async () => {
    for (const query of ['t=Notte+Chiara', 't=Help!', 't=%4Eotte', 't=%C3%A8%20cos%C3%AC']) {
      const response = await request(query);
      expect(response.status, query).toBe(200);
    }
  });

  it('il canonico di un canonico è sé stesso (anche con testo difficile)', async () => {
    for (const query of [
      `t=${encodeURIComponent('😀'.repeat(130))}`,
      `t=${encodeURIComponent('a'.repeat(118))}%20htt`,
      `t=${encodeURIComponent('Titolo � rotto')}`,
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
    expect(await limited.text()).toContain('Riprova tra 30 secondi');
    expect(mocks.drawn).toHaveLength(0);

    mocks.consumeRateLimit.mockRejectedValue(new Error('database down'));
    await expectJpeg(await request('t=X'));
  });
});
