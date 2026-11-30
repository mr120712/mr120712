// @polsia:user-owned — official Genius song metadata for the admin lyrics workflow.
import 'server-only';
import { z } from 'zod';
import { consumeRateLimit, rateLimitResponse } from '@/lib/business/rate-limit.server';
import { readJsonLimited } from '@/lib/business/request-body.server';
import { GeniusSearchQuery, GeniusSearchResponse } from '@/lib/contracts/genius';
import { requireVerifiedMusicRightsAdmin } from '@/lib/music/rights-admin.server';
import { sameOrigin } from '@/lib/same-origin';

const headers = { 'Cache-Control': 'private, no-store', Vary: 'Cookie' };

const searchResult = z.object({
  response: z.object({
    hits: z.array(
      z.object({
        type: z.string(),
        result: z
          .object({
            title: z.string().max(400),
            primary_artist: z.object({ name: z.string().max(400) }),
            url: z.string().max(2048),
          })
          .optional(),
      }),
    ),
  }),
});

const fold = (value: string) => value.trim().normalize('NFC').toLowerCase();

function json(body: unknown, status = 200) {
  return Response.json(body, { status, headers });
}

export async function POST(request: Request) {
  if (!sameOrigin(request)) return json({ error: 'forbidden_origin' }, 403);
  const access = await requireVerifiedMusicRightsAdmin(request);
  if (!access.allowed) return access.response;

  const body = await readJsonLimited(request, 8192);
  if (!body.ok) return json({ error: body.error }, body.status);
  const query = GeniusSearchQuery.safeParse(body.value);
  if (!query.success) return json({ error: 'invalid_request' }, 400);

  const token = process.env.GENIUS_ACCESS_TOKEN?.trim();
  if (!token) return json({ error: 'genius_not_configured' }, 503);

  const decision = await consumeRateLimit('lyrics.genius', `user:${access.user.id}`);
  if (!decision.allowed) {
    const response = rateLimitResponse('lyrics.genius', decision);
    response.headers.set('Vary', 'Cookie');
    return response;
  }

  const { title, artist } = query.data;
  const url = new URL('https://api.genius.com/search');
  url.searchParams.set('q', `${title} ${artist}`);
  try {
    const response = await fetch(url, {
      headers: { Authorization: `Bearer ${token}` },
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.any([request.signal, AbortSignal.timeout(6000)]),
    });
    if (!response.ok) {
      await response.body?.cancel();
      return json({ error: 'genius_unavailable' }, 502);
    }
    const payload = await readJsonLimited(response, 512 * 1024);
    const parsed = searchResult.safeParse(payload.ok ? payload.value : undefined);
    if (!parsed.success) return json({ error: 'genius_unavailable' }, 502);

    const matches = new Map<string, { title: string; artist: string; url: string }>();
    for (const hit of parsed.data.response.hits) {
      const song = hit.result;
      if (
        !song ||
        hit.type !== 'song' ||
        fold(song.title) !== fold(title) ||
        fold(song.primary_artist.name) !== fold(artist)
      )
        continue;
      if (!URL.canParse(song.url)) continue;
      const page = new URL(song.url);
      if (
        page.origin !== 'https://genius.com' ||
        page.username ||
        page.password ||
        !/^\/[^/]+-lyrics$/.test(page.pathname)
      )
        continue;
      const link = `https://genius.com${page.pathname}`;
      matches.set(link, {
        title: song.title.trim(),
        artist: song.primary_artist.name.trim(),
        url: link,
      });
      if (matches.size === 3) break;
    }
    return json(GeniusSearchResponse.parse({ matches: [...matches.values()] }));
  } catch {
    return json({ error: 'genius_unavailable' }, 502);
  }
}
