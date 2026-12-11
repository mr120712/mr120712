// @polsia:user-owned — access token for the official Web Playback SDK. Refresh credentials stay server-side.
import 'server-only';
import { enforceRateLimit } from '@/lib/business/rate-limit.server';
import { requireAuth, type SessionUser } from '@/lib/require-auth';
import { sameOrigin } from '@/lib/same-origin';
import { spotifyErrorResponse } from '@/lib/spotify/client.server';
import {
  SPOTIFY_PLAYBACK_SCOPES,
  spotifyConfig,
  spotifyJson,
  spotifyPlaybackEnabled,
  withPrivateHeaders,
} from '@/lib/spotify/config.server';
import { spotifyAuthFor } from '@/lib/spotify/connection.server';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  if (!sameOrigin(request)) return spotifyJson({ error: 'forbidden_origin' }, 403);
  const config = spotifyPlaybackEnabled() ? spotifyConfig() : null;
  if (!config) return spotifyJson({ error: 'spotify_playback_disabled' }, 404);

  let user: SessionUser;
  try {
    user = await requireAuth(request);
  } catch {
    return spotifyJson({ error: 'unauthorized', message: 'Accedi a SolcoMusic.' }, 401);
  }

  const limited = await enforceRateLimit('spotify.read', `user:${user.id}`);
  if (limited) return withPrivateHeaders(limited);

  try {
    const auth = await spotifyAuthFor(user.id, config, {
      deadline: Date.now() + 10_000,
      requiredScopes: SPOTIFY_PLAYBACK_SCOPES,
    });
    if (!auth) return spotifyJson({ error: 'spotify_reauth' }, 401);
    return spotifyJson({ accessToken: auth.accessToken });
  } catch (error) {
    return spotifyErrorResponse(error);
  }
}
