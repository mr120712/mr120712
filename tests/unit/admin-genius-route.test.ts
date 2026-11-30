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

import { POST } from '@/app/api/admin/featured-rights/genius/route';

const request = () =>
  new Request('https://www.solcomusic.online/api/admin/featured-rights/genius', {
    method: 'POST',
    headers: { origin: 'https://www.solcomusic.online' },
    body: JSON.stringify({ title: 'Brano', artist: 'Artista' }),
  });

afterEach(() => {
  vi.resetAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

it('returns an explicit disabled response without contacting Genius if the token is missing', async () => {
  mocks.authorize.mockResolvedValue({ allowed: true, user: { id: 'admin' } });
  vi.stubEnv('GENIUS_ACCESS_TOKEN', undefined);
  const fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  const response = await POST(request());
  expect(response.status).toBe(503);
  expect(await response.json()).toEqual({ error: 'genius_not_configured' });
  expect(fetchMock).not.toHaveBeenCalled();
});

it('uses the official API and returns only allowlisted links for the matching song', async () => {
  mocks.authorize.mockResolvedValue({ allowed: true, user: { id: 'admin' } });
  mocks.limit.mockResolvedValue({ allowed: true });
  vi.stubEnv('GENIUS_ACCESS_TOKEN', 'test-token');
  const song = {
    title: 'Brano',
    primary_artist: { name: 'Artista' },
    url: 'https://genius.com/Artista-brano-lyrics',
  };
  const fetchMock = vi.fn().mockResolvedValue(
    Response.json({
      response: {
        hits: [
          { type: 'song', result: song },
          { type: 'song', result: { ...song, url: 'https://example.org/Artista-brano-lyrics' } },
          { type: 'song', result: { ...song, title: 'Altro brano' } },
        ],
      },
    }),
  );
  vi.stubGlobal('fetch', fetchMock);
  const response = await POST(request());
  expect(response.headers.get('cache-control')).toBe('private, no-store');
  expect(await response.json()).toEqual({
    matches: [{ title: 'Brano', artist: 'Artista', url: song.url }],
  });
  const [url, options] = fetchMock.mock.calls[0] ?? [];
  expect((url as URL).origin).toBe('https://api.genius.com');
  expect((url as URL).searchParams.get('q')).toBe('Brano Artista');
  expect(options.headers.Authorization).toBe('Bearer test-token');
});
