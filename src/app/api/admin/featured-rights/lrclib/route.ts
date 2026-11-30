// @polsia:user-owned — exact-match lookup for the admin lyrics editor.
import 'server-only';
import { z } from 'zod';
import { consumeRateLimit, rateLimitResponse } from '@/lib/business/rate-limit.server';
import { readJsonLimited } from '@/lib/business/request-body.server';
import { LrcLibCandidateQuery, LrcLibQuery, LrcLibResponse } from '@/lib/contracts/lrclib';
import { TRANSCRIPTION_LRC_MAX_BYTES } from '@/lib/contracts/lyrics-transcription';
import { parseLyrics } from '@/lib/music/lyrics';
import { requireVerifiedMusicRightsAdmin } from '@/lib/music/rights-admin.server';
import { sameOrigin } from '@/lib/same-origin';

const headers = { 'Cache-Control': 'private, no-store', Vary: 'Cookie' };
const upstreamSchema = z.object({
  trackName: z.string(),
  artistName: z.string(),
  albumName: z.string().nullable(),
  duration: z.number(),
  instrumental: z.boolean(),
  syncedLyrics: z.string().nullable(),
});
const comparable = (value: string) => value.trim().normalize('NFC').toLowerCase();

function json(body: unknown, status = 200) {
  return Response.json(body, { status, headers });
}

export async function POST(request: Request) {
  if (!sameOrigin(request)) return json({ error: 'forbidden_origin' }, 403);
  const access = await requireVerifiedMusicRightsAdmin(request);
  if (!access.allowed) return access.response;

  const body = await readJsonLimited(request, 8192);
  if (!body.ok) return json({ error: body.error }, body.status);
  const query = LrcLibQuery.or(LrcLibCandidateQuery).safeParse(body.value);
  if (!query.success) return json({ error: 'invalid_request' }, 400);

  const decision = await consumeRateLimit('lyrics.lrclib', `user:${access.user.id}`);
  if (!decision.allowed) {
    const response = rateLimitResponse('lyrics.lrclib', decision);
    response.headers.set('Vary', 'Cookie');
    return response;
  }

  const { title, artist } = query.data;
  const exact = 'album' in query.data ? query.data : null;
  const url = new URL(
    exact ? 'https://lrclib.net/api/get-cached' : 'https://lrclib.net/api/search',
  );
  url.search = new URLSearchParams({
    track_name: title,
    artist_name: artist,
    ...(exact ? { album_name: exact.album, duration: String(exact.duration) } : {}),
  }).toString();

  try {
    const response = await fetch(url, {
      cache: 'no-store',
      redirect: 'error',
      headers: { 'User-Agent': 'SolcoMusic/1.0 (https://www.solcomusic.online)' },
      signal: AbortSignal.any([request.signal, AbortSignal.timeout(6000)]),
    });
    if (!response.ok) {
      await response.body?.cancel();
      if (response.status === 404) return json({ match: null });
      return json({ error: 'lrclib_unavailable' }, 502);
    }

    const payload = await readJsonLimited(response, 512 * 1024);
    const parsed = (
      exact ? upstreamSchema.transform((track) => [track]) : z.array(upstreamSchema)
    ).safeParse(payload.ok ? payload.value : undefined);
    if (!parsed.success) return json({ error: 'lrclib_unavailable' }, 502);

    const matches = parsed.data.flatMap((track) => {
      const lrc = track.syncedLyrics;
      if (
        track.instrumental ||
        !lrc ||
        !track.albumName ||
        comparable(title) !== comparable(track.trackName) ||
        comparable(artist) !== comparable(track.artistName) ||
        (exact &&
          (comparable(exact.album) !== comparable(track.albumName) ||
            Math.abs(exact.duration - track.duration) > 2)) ||
        Buffer.byteLength(lrc, 'utf8') > TRANSCRIPTION_LRC_MAX_BYTES ||
        parseLyrics(lrc)?.kind !== 'synced'
      ) {
        return [];
      }
      return [
        {
          title: track.trackName,
          artist: track.artistName,
          album: track.albumName,
          duration: track.duration,
          lrc,
        },
      ];
    });
    // Automatic searches offer a candidate only if the edition is unambiguous in the results.
    const result = LrcLibResponse.safeParse({
      match: matches.length === 1 ? matches[0] : null,
    });
    return result.success ? json(result.data) : json({ error: 'lrclib_unavailable' }, 502);
  } catch {
    return json({ error: 'lrclib_unavailable' }, 502);
  }
}
