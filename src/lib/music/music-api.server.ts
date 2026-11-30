// @polsia:user-owned
import 'server-only';
import type { MusicSearchSource } from '@/lib/contracts/music';
import { sourceStatus } from '@/lib/music/source-policy';
import {
  withYouTubeSearchBudget,
  type YouTubeSearchLoader,
} from '@/lib/music/youtube-budget.server';
import {
  contractUnavailableReason,
  youtubeSearchNotice,
  youtubeShareOwner,
} from '@/lib/music/youtube-notice';
import { searchYouTubeMusic } from '@/lib/music/youtube-search.server';
import {
  createYouTubeSearchCache,
  YOUTUBE_SEARCH_CACHE_TTL_MS,
} from '@/lib/music/youtube-search-cache.server';
import {
  type StoredYouTubeSearch,
  storedYouTubeSearchWithTime,
} from '@/lib/music/youtube-search-store.server';

/** Videos returned to a listener's search (YouTube is always asked for 25 and they are saved). */
export const LISTENER_SEARCH_RESULTS = 10;

// Only current results are kept in memory: a saved (older) result or a blocked search depends on
// who is searching (their personal share), so it is worked out again for each request.
const youtubeSearchCache = createYouTubeSearchCache<StoredYouTubeSearch>({
  ttlMs: YOUTUBE_SEARCH_CACHE_TTL_MS,
  cacheable: (stored) => !stored.stale && stored.result.outcome !== 'unavailable',
});

export type MusicSource = 'youtube';

export function readYouTubeApiKey() {
  return process.env.YOUTUBE_DATA_API_KEY?.trim() ?? '';
}

export function getMusicSourceStatuses(
  outcomes: Partial<Record<MusicSource, MusicSearchSource['searchOutcome']>> = {},
) {
  const youtubeApiKey = readYouTubeApiKey();
  return [
    sourceStatus({
      id: 'youtube',
      active: Boolean(youtubeApiKey),
      outcome: outcomes.youtube ?? (youtubeApiKey ? 'idle' : 'inactive'),
      youtubeConfigured: Boolean(youtubeApiKey),
      ...(!youtubeApiKey ? { unavailableReason: 'not_configured' as const } : {}),
    }),
  ] satisfies MusicSearchSource[];
}

/**
 * `youtubeIdentity` is the rate-limit identity of the person searching: YouTube searches that miss
 * the cache count against their daily share and the app-wide pool (see youtube-budget.server.ts).
 */
export async function searchMusic(
  source: MusicSource,
  query: string,
  options: { youtubeIdentity?: string | null } = {},
) {
  const apiKey = readYouTubeApiKey();
  if (!apiKey) {
    const status = getMusicSourceStatuses({ youtube: 'unavailable' })[0];
    return {
      source,
      outcome: 'unavailable' as const,
      videos: [],
      sourceStatus: { ...status, unavailableReason: 'not_configured' as const },
    };
  }
  const search: YouTubeSearchLoader = (term, size) => searchYouTubeMusic(term, apiKey, fetch, size);
  const stored = await youtubeSearchCache.get(query, () =>
    storedYouTubeSearchWithTime(
      query,
      LISTENER_SEARCH_RESULTS,
      withYouTubeSearchBudget(search, {
        identity: options.youtubeIdentity ?? null,
        purpose: 'listener',
      }),
      // A search saved 1 to 7 days ago answers at once, spending nobody's share; the new search
      // runs after the response, only with quota to spare (purpose 'refresh').
      { reuse: { refresh: withYouTubeSearchBudget(search, { purpose: 'refresh' }) } },
    ),
  );
  const { result } = stored;
  const status = getMusicSourceStatuses({ youtube: result.outcome })[0];
  const unavailableReason = contractUnavailableReason(result.unavailableReason);
  return {
    source,
    outcome: result.outcome,
    videos: result.videos,
    sourceStatus: { ...status, ...(unavailableReason ? { unavailableReason } : {}) },
    youtube: youtubeSearchNotice(stored, new Date(), youtubeShareOwner(options.youtubeIdentity)),
  };
}

export function clearYouTubeSearchCacheForTests() {
  youtubeSearchCache.clear();
}
