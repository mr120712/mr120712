// @polsia:user-owned — GET /api/music/moods/[mood]: 404, limite per IP, sezioni indipendenti,
// tempi massimi per fonte e cache CDN.
// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  enforceRateLimit: vi.fn(),
  listStations: vi.fn(),
  searchPodcasts: vi.fn(),
}));

vi.mock('server-only', () => ({}));
vi.mock('@/lib/business/rate-limit.server', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/business/rate-limit.server')>()),
  enforceRateLimit: mocks.enforceRateLimit,
}));
vi.mock('@/lib/music/radio-browser.server', () => ({ listStations: mocks.listStations }));
vi.mock('@/lib/music/podcasts.server', () => ({ searchPodcasts: mocks.searchPodcasts }));

import { GET } from '@/app/api/music/moods/[mood]/route';
import type { Podcast, RadioStation } from '@/lib/contracts/library';
import { MoodFeedResponseSchema } from '@/lib/contracts/moods';
import { findMood } from '@/lib/music/moods';

const ip = '192.0.2.88';

function request(mood: string, headers: Record<string, string> = { 'x-real-ip': ip }) {
  return GET(new Request(`https://solco.test/api/music/moods/${mood}`, { headers }), {
    params: Promise.resolve({ mood }),
  });
}

function station(
  id: string,
  name = `Radio ${id}`,
  overrides: Partial<RadioStation> = {},
): RadioStation {
  return {
    id,
    name,
    artworkUrl: null,
    country: 'Italy',
    countryCode: 'IT',
    tags: ['chillout'],
    codec: 'MP3',
    bitrate: 128,
    homepage: null,
    votes: 10,
    ...overrides,
  };
}

function podcast(id: string): Podcast {
  return { id, title: `Podcast ${id}`, author: 'Autore', artworkUrl: null, genre: 'Salute' };
}

function rateLimited() {
  return Response.json(
    { error: 'rate_limited', message: 'Hai raggiunto il limite.', retryAfterSeconds: 30 },
    { status: 429, headers: { 'Retry-After': '30', 'Cache-Control': 'private, no-store' } },
  );
}

beforeEach(() => {
  mocks.enforceRateLimit.mockReset().mockResolvedValue(null);
  mocks.listStations.mockReset().mockImplementation(async ({ tag }: { tag: string }) => ({
    outcome: 'results',
    stations: [station(`${tag}-1`), station(`${tag}-2`)],
  }));
  mocks.searchPodcasts.mockReset().mockResolvedValue({
    outcome: 'results',
    podcasts: [podcast('101'), podcast('102')],
  });
});

afterEach(() => {
  vi.useRealTimers();
});

describe('GET /api/music/moods/[mood]', () => {
  it('risponde 404 per un mood sconosciuto senza contare il limite né chiamare le fonti', async () => {
    const response = await request('tristezza');

    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: 'mood_not_found' });
    expect(mocks.enforceRateLimit).not.toHaveBeenCalled();
    expect(mocks.listStations).not.toHaveBeenCalled();
    expect(mocks.searchPodcasts).not.toHaveBeenCalled();
  });

  it('conta la richiesta per IP su music.catalog e blocca prima delle fonti esterne', async () => {
    mocks.enforceRateLimit.mockResolvedValueOnce(rateLimited());
    const response = await request('relax');

    expect(response.status).toBe(429);
    expect(response.headers.get('cache-control')).toContain('no-store');
    expect(mocks.enforceRateLimit).toHaveBeenCalledWith('music.catalog', `ip:${ip}`);
    expect(mocks.listStations).not.toHaveBeenCalled();
    expect(mocks.searchPodcasts).not.toHaveBeenCalled();
  });

  it('senza un IP affidabile (sviluppo locale) non scrive limiti', async () => {
    const response = await request('relax', { 'cf-connecting-ip': '198.51.100.9' });

    expect(response.status).toBe(200);
    expect(mocks.enforceRateLimit).not.toHaveBeenCalled();
  });

  it('interroga ogni fonte con i filtri del mood e restituisce il feed completo', async () => {
    const relax = findMood('relax');
    if (!relax) throw new Error('relax missing');
    const response = await request('relax');
    const body = MoodFeedResponseSchema.parse(await response.json());

    expect(response.status).toBe(200);
    // More than the 8 shown per tag: duplicates are dropped.
    expect(mocks.listStations.mock.calls.map(([query]) => query)).toEqual(
      relax.radioTags.map((tag) => ({ tag, limit: 12 })),
    );
    expect(mocks.searchPodcasts).toHaveBeenCalledWith('meditazione');
    expect(body.mood).toEqual({ id: 'relax', label: 'Relax', description: relax.description });
    // Nessuna sezione di brani: il feed porta solo radio, podcast e playlist collegate.
    expect(Object.keys(body).sort()).toEqual(['genres', 'mood', 'podcasts', 'stations']);
    // Stations alternate between the mood's tags (the most voted of each first).
    expect(body.stations.items.map((item) => item.id)).toEqual([
      'chillout-1',
      'lounge-1',
      'ambient-1',
      'chillout-2',
      'lounge-2',
      'ambient-2',
    ]);
    expect(body.podcasts.items.map((item) => item.id)).toEqual(['101', '102']);
    expect(body.genres).toEqual({
      status: 'results',
      items: relax.genreSlugs.map((slug) =>
        expect.objectContaining({ slug, href: `/generi/${slug}` }),
      ),
    });
    // Like the sibling catalogue routes: the browser keeps it too (going back to a chip is free).
    expect(response.headers.get('cache-control')).toBe(
      'public, max-age=300, s-maxage=600, stale-while-revalidate=600',
    );
  });

  it('limita radio (senza doppioni di nome) e podcast a 8', async () => {
    mocks.listStations.mockImplementation(async ({ tag }: { tag: string }) => ({
      outcome: 'results',
      stations: [
        station(`same-name-${tag}`, 'Radio Calma'),
        ...Array.from({ length: 8 }, (_, index) => station(`${tag}-${index}`)),
      ],
    }));
    mocks.searchPodcasts.mockResolvedValueOnce({
      outcome: 'results',
      podcasts: Array.from({ length: 25 }, (_, index) => podcast(String(200 + index))),
    });
    const body = MoodFeedResponseSchema.parse(await (await request('notte')).json());

    expect(body.stations.items).toHaveLength(8);
    expect(body.stations.items.filter((item) => item.name === 'Radio Calma')).toHaveLength(1);
    expect(body.podcasts.items).toHaveLength(8);
  });

  it('scarta la stessa radio in un altro bitrate, codec o canale dello stesso sito', async () => {
    // Shapes seen live on Radio Browser (Notte, Relax and Romantico).
    const lists: Record<string, RadioStation[]> = {
      sleep: [
        station('groove-mp3', 'SomaFM Groove Salad (128k MP3)', {
          homepage: 'https://somafm.com/groovesalad/',
        }),
        station('love-1', 'LOVE RADIO - LOVE.radio', { homepage: 'https://love.radio/' }),
        station('vinyl', 'Classic Vinyl HD', { homepage: 'https://walmradio.com/classic' }),
      ],
      ambient: [
        station('groove-aac', 'SomaFM Groove Salad (128k AAC)', {
          homepage: 'https://somafm.com/groovesalad',
        }),
        station('love-2', 'LOVE.radio Only Love Songs 70s80s90s', {
          homepage: 'https://www.love.radio',
        }),
        station('vinyl-opus', 'Classic Vinyl HD Opus', { homepage: null }),
      ],
      chillout: [
        // Another SomaFM channel: its own page on the same site, so it stays.
        station('secret-agent', 'SomaFM Secret Agent (128k MP3)', {
          homepage: 'https://somafm.com/secretagent/',
        }),
        station('smooth', 'Smooth Chill', { homepage: 'https://www.smoothradio.com/chill' }),
      ],
    };
    mocks.listStations.mockImplementation(async ({ tag }: { tag: string }) => ({
      outcome: 'results',
      stations: lists[tag] ?? [],
    }));
    const body = MoodFeedResponseSchema.parse(await (await request('notte')).json());

    expect(body.stations.items.map((item) => item.id)).toEqual([
      'groove-mp3',
      'secret-agent',
      'love-1',
      'smooth',
      'vinyl',
    ]);
  });

  it('tiene le sezioni indipendenti quando una fonte fallisce', async () => {
    mocks.searchPodcasts.mockResolvedValueOnce({ outcome: 'unavailable', podcasts: [] });
    const response = await request('festa');
    const body = MoodFeedResponseSchema.parse(await response.json());

    expect(response.status).toBe(200);
    expect(body.podcasts).toEqual({ status: 'unavailable', items: [] });
    expect(body.stations.status).toBe('results');
    expect(body.stations.items.length).toBeGreaterThan(0);
    expect(body.genres.status).toBe('results');
    // Something to show, but a source is down: only a short shared cache.
    expect(response.headers.get('cache-control')).toBe('public, max-age=0, s-maxage=60');
  });

  it('segna non disponibili le radio solo se tutti i tag falliscono', async () => {
    mocks.listStations.mockImplementation(async ({ tag }: { tag: string }) =>
      tag === 'dance'
        ? { outcome: 'unavailable', stations: [] }
        : { outcome: 'results', stations: [station(`${tag}-1`)] },
    );
    const partial = MoodFeedResponseSchema.parse(await (await request('festa')).json());
    expect(partial.stations.status).toBe('results');
    expect(partial.stations.items.map((item) => item.id)).toEqual(['house-1', 'disco-1']);

    mocks.listStations.mockResolvedValue({ outcome: 'unavailable', stations: [] });
    const down = MoodFeedResponseSchema.parse(await (await request('festa')).json());
    expect(down.stations).toEqual({ status: 'unavailable', items: [] });
  });

  it('chiude una fonte lenta al suo tempo massimo senza aspettare oltre', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    mocks.searchPodcasts.mockReturnValueOnce(new Promise(() => undefined));
    const pending = request('concentrazione');
    await vi.advanceTimersByTimeAsync(6_500);
    const response = await pending;
    const body = MoodFeedResponseSchema.parse(await response.json());

    expect(body.podcasts).toEqual({ status: 'unavailable', items: [] });
    expect(body.stations.status).toBe('results');
    expect(response.headers.get('cache-control')).toBe('public, max-age=0, s-maxage=60');
  });

  it('lascia alle radio il tempo di un mirror di riserva dopo il primo (6 s)', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    // First mirror times out at 6 s, the next one answers.
    mocks.listStations.mockImplementation(
      ({ tag }: { tag: string }) =>
        new Promise((resolve) => {
          setTimeout(
            () => resolve({ outcome: 'results', stations: [station(`${tag}-late`)] }),
            7_000,
          );
        }),
    );
    let settled = false;
    const pending = request('concentrazione').then((response) => {
      settled = true;
      return response;
    });
    await vi.advanceTimersByTimeAsync(6_500);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(500);
    const response = await pending;
    const body = MoodFeedResponseSchema.parse(await response.json());

    expect(body.stations.items.map((item) => item.id)).toEqual([
      'lofi-late',
      'piano-late',
      'study-late',
    ]);
    expect(response.headers.get('cache-control')).toBe(
      'public, max-age=300, s-maxage=600, stale-while-revalidate=600',
    );
  });

  it('dichiara un limite di durata sopra il tempo massimo più lungo', async () => {
    const route = await import('@/app/api/music/moods/[mood]/route');
    expect(route.maxDuration).toBeGreaterThan(9);
    expect(route.maxDuration).toBeLessThanOrEqual(60);
  });

  it('non mette in cache quando nessuna fonte esterna ha qualcosa da mostrare', async () => {
    mocks.listStations.mockResolvedValue({ outcome: 'unavailable', stations: [] });
    mocks.searchPodcasts.mockResolvedValueOnce({ outcome: 'unavailable', podcasts: [] });
    const failed = await request('romantico');
    expect(failed.status).toBe(200);
    expect(failed.headers.get('cache-control')).toBe('no-store');
    // The static genre links stay available.
    expect(MoodFeedResponseSchema.parse(await failed.json()).genres.items.length).toBeGreaterThan(
      0,
    );

    mocks.listStations.mockResolvedValue({ outcome: 'no_results', stations: [] });
    mocks.searchPodcasts.mockResolvedValueOnce({ outcome: 'no_results', podcasts: [] });
    const empty = await request('romantico');
    expect(empty.headers.get('cache-control')).toBe('no-store');
  });
});
