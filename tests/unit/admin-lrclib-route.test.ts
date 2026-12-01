// @polsia:user-owned
// @vitest-environment node
import { afterEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ authorize: vi.fn(), limit: vi.fn() }));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/music/rights-admin.server', () => ({
  requireVerifiedMusicRightsAdmin: mocks.authorize,
}));
vi.mock('@/lib/same-origin', () => ({
  sameOrigin: (request: Request) => !!request.headers.get('origin'),
}));
vi.mock('@/lib/business/rate-limit.server', () => ({ consumeRateLimit: mocks.limit }));

import { POST } from '@/app/api/admin/featured-rights/lrclib/route';

const request = (origin = true) =>
  new Request('https://www.solcomusic.online/api/admin/featured-rights/lrclib', {
    method: 'POST',
    headers: origin ? { origin: 'https://www.solcomusic.online' } : {},
    body: JSON.stringify({
      title: 'Brano & prova',
      artist: 'Artista',
      album: 'Album',
      duration: 180,
    }),
  });

afterEach(() => {
  vi.resetAllMocks();
  vi.unstubAllGlobals();
});

it('blocks cross-origin and unauthenticated requests before contacting LRCLIB', async () => {
  const fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  expect((await POST(request(false))).status).toBe(403);
  mocks.authorize.mockResolvedValue({
    allowed: false,
    response: new Response(null, { status: 401 }),
  });
  expect((await POST(request())).status).toBe(401);
  expect(fetchMock).not.toHaveBeenCalled();
});

it('returns only the matching synced result and rejects a different recording duration', async () => {
  mocks.authorize.mockResolvedValue({ allowed: true, user: { id: 'admin' } });
  mocks.limit.mockResolvedValue({ allowed: true });
  const track = {
    trackName: 'Brano & prova',
    artistName: 'Artista',
    albumName: 'Album',
    duration: 180,
    instrumental: false,
    syncedLyrics: '[00:01.00]Riga di prova\n[00:03.00]Seconda riga',
    plainLyrics: 'Ignored',
  };
  const fetchMock = vi
    .fn()
    .mockResolvedValueOnce(Response.json(track))
    .mockResolvedValueOnce(Response.json({ ...track, duration: 195 }))
    .mockResolvedValueOnce(new Response(null, { status: 429 }));
  vi.stubGlobal('fetch', fetchMock);

  const result = await POST(request());
  expect(result.headers.get('cache-control')).toBe('private, no-store');
  expect(await result.json()).toEqual({
    match: {
      title: track.trackName,
      artist: 'Artista',
      album: 'Album',
      duration: 180,
      lrc: track.syncedLyrics,
    },
  });
  const url = fetchMock.mock.calls[0]?.[0] as URL;
  expect(url.origin).toBe('https://lrclib.net');
  expect(url.searchParams.get('track_name')).toBe(track.trackName);
  expect(await (await POST(request())).json()).toEqual({ match: null });
  expect((await POST(request())).status).toBe(502);
});

it('suggests one exact title and artist without treating alternate editions as a match', async () => {
  mocks.authorize.mockResolvedValue({ allowed: true, user: { id: 'admin' } });
  mocks.limit.mockResolvedValue({ allowed: true });
  const track = {
    trackName: 'Brano',
    artistName: 'Artista',
    albumName: 'Album',
    duration: 180,
    instrumental: false,
    syncedLyrics: '[00:01.00]Riga di prova',
  };
  const fetchMock = vi
    .fn()
    .mockResolvedValueOnce(Response.json([track, { ...track, artistName: 'Altro artista' }]))
    .mockResolvedValueOnce(Response.json([track, { ...track, albumName: 'Album dal vivo' }]));
  vi.stubGlobal('fetch', fetchMock);
  const candidateRequest = () =>
    new Request('https://www.solcomusic.online/api/admin/featured-rights/lrclib', {
      method: 'POST',
      headers: { origin: 'https://www.solcomusic.online' },
      body: JSON.stringify({ title: 'Brano', artist: 'Artista' }),
    });
  expect(await (await POST(candidateRequest())).json()).toMatchObject({
    match: { album: 'Album' },
  });
  expect((fetchMock.mock.calls[0]?.[0] as URL).pathname).toBe('/api/search');
  expect(await (await POST(candidateRequest())).json()).toEqual({ match: null });
});
