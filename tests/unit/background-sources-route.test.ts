// @polsia:user-owned — GET /api/music/background-sources: le due fonti in più di «Ascolta in
// background» (brani in evidenza e audio.com), ognuna col suo stato; mai in cache condivisa.
// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  searchFeaturedTracks: vi.fn(),
  searchAudioCom: vi.fn(),
  enforceRateLimit: vi.fn(),
}));

vi.mock('server-only', () => ({}));
vi.mock('@/lib/music/featured-search.server', () => ({
  searchFeaturedTracks: mocks.searchFeaturedTracks,
}));
vi.mock('@/lib/music/audiocom.server', () => ({ searchAudioCom: mocks.searchAudioCom }));
vi.mock('@/lib/auth', () => ({ auth: { api: { getSession: vi.fn(async () => null) } } }));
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
  mocks.enforceRateLimit.mockReset().mockResolvedValue(null);
  mocks.searchFeaturedTracks
    .mockReset()
    .mockResolvedValue({ outcome: 'results', tracks: [featured] });
  mocks.searchAudioCom.mockReset().mockResolvedValue({ status: 'disconnected', tracks: [] });
});

describe('GET /api/music/background-sources', () => {
  it('risponde con le due fonti, ognuna col suo stato, senza cache condivisa', async () => {
    const response = await get('artista%20uno%20notte%20chiara');
    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('private, no-store');
    const body = BackgroundSourcesResponseSchema.parse(await response.json());
    expect(body.featured).toEqual({ status: 'results', tracks: [featured] });
    expect(body.audiocom).toEqual({ status: 'disconnected', tracks: [] });
    expect(mocks.searchAudioCom).toHaveBeenCalledWith('artista uno notte chiara', {
      identity: 'ip:192.0.2.9',
    });
  });

  it('una fonte in errore non nasconde l’altra', async () => {
    mocks.searchAudioCom.mockRejectedValue(new Error('boom'));
    const body = BackgroundSourcesResponseSchema.parse(await (await get('notte')).json());
    expect(body.featured.status).toBe('results');
    expect(body.audiocom).toEqual({ status: 'unavailable', tracks: [] });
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
    expect(mocks.searchAudioCom).not.toHaveBeenCalled();
  });
});
