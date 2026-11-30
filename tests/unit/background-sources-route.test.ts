// @polsia:user-owned — GET /api/music/background-sources: la prima fonte di «Ascolta in
// background» (brani in evidenza), col suo stato e se lo store è configurato; mai in cache
// condivisa.
// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  searchFeaturedTracks: vi.fn(),
  enforceRateLimit: vi.fn(),
  getSession: vi.fn(),
  premium: vi.fn(),
  env: { BLOB_READ_WRITE_TOKEN: 'tok_test' as string | undefined },
}));

vi.mock('server-only', () => ({}));
vi.mock('@/lib/env', () => ({ env: mocks.env }));
vi.mock('@/lib/music/featured-search.server', () => ({
  searchFeaturedTracks: mocks.searchFeaturedTracks,
}));
vi.mock('@/lib/auth', () => ({ auth: { api: { getSession: mocks.getSession } } }));
vi.mock('@/lib/business/premium-access.server', () => ({ hasPremiumAccess: mocks.premium }));
vi.mock('@/lib/business/rate-limit.server', () => ({
  enforceRateLimit: mocks.enforceRateLimit,
  getRateLimitIdentity: vi.fn(() => 'ip:192.0.2.9'),
}));

import { GET } from '@/app/api/music/background-sources/route';
import { BackgroundSourcesResponseSchema } from '@/lib/contracts/background-sources';

// Brano di prova, non un brano reale.
const featured = {
  id: 'evidenza/Artista Uno - Notte Chiara.mp3',
  title: 'Notte Chiara',
  artist: 'Artista Uno',
  streamUrl: 'https://store.public.blob.vercel-storage.com/evidenza/notte-chiara.mp3',
  durationSeconds: 200,
  artworkUrl: null,
};

function get(query: string) {
  return GET(new Request(`https://solco.test/api/music/background-sources?q=${query}`));
}

beforeEach(() => {
  mocks.env.BLOB_READ_WRITE_TOKEN = 'tok_test';
  mocks.enforceRateLimit.mockReset().mockResolvedValue(null);
  // I brani in evidenza sono riservati al Premium: per gli altri test l'utente è Premium.
  mocks.getSession.mockReset().mockResolvedValue({ user: { id: 'premium-user' } });
  mocks.premium.mockReset().mockResolvedValue(true);
  mocks.searchFeaturedTracks
    .mockReset()
    .mockResolvedValue({ outcome: 'results', tracks: [featured] });
});

describe('GET /api/music/background-sources', () => {
  it('risponde con i brani in evidenza e il loro stato, senza cache condivisa', async () => {
    const response = await get('artista%20uno%20notte%20chiara');
    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('private, no-store');
    const body = BackgroundSourcesResponseSchema.parse(await response.json());
    expect(body.featured).toEqual({ status: 'results', tracks: [featured], configured: true });
  });

  it('la fonte in errore risponde «unavailable», non un errore della route', async () => {
    mocks.searchFeaturedTracks.mockRejectedValue(new Error('boom'));
    const body = BackgroundSourcesResponseSchema.parse(await (await get('notte')).json());
    // Un errore passeggero non dice che lo store non è configurato.
    expect(body.featured).toEqual({ status: 'unavailable', tracks: [], configured: true });
  });

  it('senza lo store dei brani in evidenza dice «non configurato» (il pulsante non si mostra)', async () => {
    mocks.env.BLOB_READ_WRITE_TOKEN = undefined;
    mocks.searchFeaturedTracks.mockResolvedValue({ outcome: 'unavailable', tracks: [] });
    const body = BackgroundSourcesResponseSchema.parse(await (await get('notte')).json());
    expect(body.featured).toEqual({ status: 'unavailable', tracks: [], configured: false });
  });

  it('un Free (o un ospite) non riceve brani in evidenza: riservati al Premium', async () => {
    mocks.premium.mockResolvedValue(false);
    const free = BackgroundSourcesResponseSchema.parse(await (await get('notte')).json());
    expect(free.featured).toEqual({ status: 'empty', tracks: [], configured: true });
    expect(mocks.searchFeaturedTracks).not.toHaveBeenCalled();

    mocks.getSession.mockResolvedValue(null); // ospite
    const guest = BackgroundSourcesResponseSchema.parse(await (await get('notte')).json());
    expect(guest.featured).toEqual({ status: 'empty', tracks: [], configured: true });
    expect(mocks.searchFeaturedTracks).not.toHaveBeenCalled();
  });

  it('senza ricerca o oltre 80 caratteri risponde 400 e non interroga le fonti', async () => {
    expect((await get('')).status).toBe(400);
    expect((await get('a'.repeat(81))).status).toBe(400);
    expect(mocks.searchFeaturedTracks).not.toHaveBeenCalled();
  });

  it('oltre il limite di frequenza non interroga le fonti', async () => {
    mocks.enforceRateLimit.mockResolvedValue(new Response(null, { status: 429 }));
    const response = await get('notte');
    expect(response.status).toBe(429);
    expect(mocks.searchFeaturedTracks).not.toHaveBeenCalled();
  });
});
