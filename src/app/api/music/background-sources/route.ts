// @polsia:user-owned — GET /api/music/background-sources?q=: cerca lo stesso brano di un video
// YouTube nelle fonti in più di «Ascolta in background»: i brani in evidenza di Solco con i diritti
// dichiarati (featured-search.server) e i brani musicali di audio.com (audiocom.server: account
// collegato dall'admin, cache, limite globale e quota personale). Stesse funzioni e stessi limiti
// della ricerca unificata, senza interrogare le fonti che qui non servono (radio, podcast, YouTube).
// Ogni fonte ha il suo tempo massimo e il suo stato: una fonte lenta o ferma non blocca l'altra.
import 'server-only';
import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { enforceRateLimit, getRateLimitIdentity } from '@/lib/business/rate-limit.server';
import type { AudioComSourceStatus, AudioComTrack } from '@/lib/contracts/audiocom';
import { BackgroundSourcesResponseSchema } from '@/lib/contracts/background-sources';
import { type HomeTrack, HomeTrackResultSchema } from '@/lib/contracts/home-tracks';
import {
  UNIFIED_AUDIOCOM_LIMIT,
  UNIFIED_FEATURED_LIMIT,
  type UnifiedSourceStatus,
} from '@/lib/contracts/unified-search';
import { searchAudioCom } from '@/lib/music/audiocom.server';
import { searchFeaturedTracks } from '@/lib/music/featured-search.server';

export const dynamic = 'force-dynamic';
export const maxDuration = 15;

/** Come nella ricerca unificata: oltre, la fonte è "unavailable" e l'altra prosegue. */
const FEATURED_TIMEOUT_MS = 6_000;
const AUDIOCOM_TIMEOUT_MS = 7_000;

// La quota di audio.com è personale: l'esito non va mai servito ad altri da una cache condivisa.
const headers = { 'Cache-Control': 'private, no-store' };

type FeaturedSection = { status: UnifiedSourceStatus; tracks: HomeTrack[] };
type AudioComSection = { status: AudioComSourceStatus; tracks: AudioComTrack[] };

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

async function audiocomSection(query: string, identity: string | null): Promise<AudioComSection> {
  const result = await searchAudioCom(query, { identity });
  return { status: result.status, tracks: result.tracks.slice(0, UNIFIED_AUDIOCOM_LIMIT) };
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
  const [featured, audiocom] = await Promise.all([
    withDeadline<FeaturedSection>(() => featuredSection(query), FEATURED_TIMEOUT_MS, {
      status: 'unavailable',
      tracks: [],
    }),
    withDeadline<AudioComSection>(() => audiocomSection(query, identity), AUDIOCOM_TIMEOUT_MS, {
      status: 'unavailable',
      tracks: [],
    }),
  ]);
  return NextResponse.json(BackgroundSourcesResponseSchema.parse({ featured, audiocom }), {
    headers,
  });
}
