// @polsia:user-owned — GET /api/music/background-sources?q=: cerca lo stesso brano di un video
// YouTube nella prima fonte di «Ascolta in background»: i brani in evidenza di Solco con i diritti
// dichiarati (featured-search.server); dice anche se quello store è configurato. Stessa funzione e stessi limiti della ricerca unificata,
// senza interrogare le fonti che qui non servono (radio, podcast, YouTube). La fonte ha il suo
// tempo massimo e il suo stato.
import 'server-only';
import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { hasPremiumAccess } from '@/lib/business/premium-access.server';
import { enforceRateLimit, getRateLimitIdentity } from '@/lib/business/rate-limit.server';
import { BackgroundSourcesResponseSchema } from '@/lib/contracts/background-sources';
import { type HomeTrack, HomeTrackResultSchema } from '@/lib/contracts/home-tracks';
import { UNIFIED_FEATURED_LIMIT, type UnifiedSourceStatus } from '@/lib/contracts/unified-search';
import { env } from '@/lib/env';
import { searchFeaturedTracks } from '@/lib/music/featured-search.server';

export const dynamic = 'force-dynamic';
export const maxDuration = 15;

/** Come nella ricerca unificata: oltre, la fonte è "unavailable". */
const FEATURED_TIMEOUT_MS = 6_000;

const headers = { 'Cache-Control': 'private, no-store' };

type FeaturedSection = { status: UnifiedSourceStatus; tracks: HomeTrack[] };

function withDeadline<T>(task: () => Promise<T>, ms: number, fallback: T): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<T>((resolve) => {
    timer = setTimeout(() => resolve(fallback), ms);
  });
  const work = Promise.resolve()
    .then(task)
    .catch(() => fallback);
  return Promise.race([work, deadline]).finally(() => clearTimeout(timer));
}

async function featuredSection(query: string): Promise<FeaturedSection> {
  const result = await searchFeaturedTracks(query, UNIFIED_FEATURED_LIMIT);
  // Una voce anomala non fa fallire la fonte.
  const tracks = result.tracks
    .flatMap((track) => {
      const parsed = HomeTrackResultSchema.safeParse(track);
      return parsed.success ? [parsed.data] : [];
    })
    .slice(0, UNIFIED_FEATURED_LIMIT);
  if (result.outcome === 'unavailable') return { status: 'unavailable', tracks: [] };
  return { status: tracks.length > 0 ? 'results' : 'empty', tracks };
}

export async function GET(request: Request) {
  const query = new URL(request.url).searchParams.get('q')?.trim() ?? '';
  if (!query || query.length > 80) {
    return NextResponse.json(
      { errors: { q: 'Inserisci una ricerca da 1 a 80 caratteri.' } },
      { status: 400, headers },
    );
  }
  const session = await auth.api.getSession({ headers: request.headers }).catch(() => null);
  const identity = getRateLimitIdentity(session?.user.id ?? null, request.headers);
  if (identity) {
    const limited = await enforceRateLimit('music.search', identity);
    if (limited) {
      limited.headers.set('Cache-Control', headers['Cache-Control']);
      return limited;
    }
  }
  // «Ascolta in background» riproduce brani in evidenza: è una funzione del Premium. Un Free (o un
  // ospite) non riceve nessun brano da questa fonte.
  const premium = session?.user
    ? await hasPremiumAccess(session.user.id).catch(() => false)
    : false;
  const featured: FeaturedSection = premium
    ? await withDeadline<FeaturedSection>(() => featuredSection(query), FEATURED_TIMEOUT_MS, {
        status: 'unavailable',
        tracks: [],
      })
    : { status: 'empty', tracks: [] };
  const configured = Boolean(env.BLOB_READ_WRITE_TOKEN);
  return NextResponse.json(
    BackgroundSourcesResponseSchema.parse({ featured: { ...featured, configured } }),
    { headers },
  );
}
