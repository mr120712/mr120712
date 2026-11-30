// @polsia:user-owned — pulizia giornaliera (Vercel Cron, vedi vercel.json). Dati dell'API YouTube
// (norme: cancellati o aggiornati entro 30 giorni da quando YouTube li ha inviati; qui con
// margine, così tra due esecuzioni nulla supera circa 29 giorni): ricerche salvate oltre 28
// giorni e classifiche oltre 24 ore, brani risolti scaduti o arrivati da YouTube oltre 28 giorni
// fa, metadati delle raccolte che scadono entro la prossima pulizia, voci YouTube della
// cronologia di ascolto i cui dati sono arrivati da YouTube oltre 28 giorni fa (o senza data).
// Poi contatori della quota dei giorni passati, contatori dei limiti per azione (account o IP
// con hash) fermi da 2 giorni, piani AI scaduti, esiti dei controlli automatici oltre 30
// giorni, ascolti contati della classifica della community (chiavi HMAC) oltre 35 giorni e visite
// della scheda Visitatori (impronte giornaliere, nessun dato personale) oltre 90 giorni.
// Infine le trascrizioni IA dei testi conservate cifrate e non usate da 180 giorni (a lotti
// limitati; se la loro pulizia fallisce si riprova il giorno dopo, senza fermare le altre) e i
// consigli personali in cache («Potrebbe piacerti») più vecchi di 2 giorni; poi ricalcola la
// classifica aggregata «Piace alla community» (solo conteggi, mai chi ha ascoltato).
// A fine lavoro salva il battito 'cleanup', letto dal controllo "Pulizia giornaliera".
// Vercel invia "Authorization: Bearer <CRON_SECRET>"; senza segreto valido risponde 401.
import 'server-only';
import { NextResponse } from 'next/server';
import { cronAuthorized } from '@/lib/business/cron-auth.server';
import { VISITORS_RETENTION_DAYS } from '@/lib/contracts/admin-visitors';
import { prisma } from '@/lib/db';
import { CLEANUP_HEARTBEAT } from '@/lib/monitoring/checks.server';
import { recordHeartbeat } from '@/lib/monitoring/monitor.server';
import { expireYouTubeCollectionMetadata } from '@/lib/music/collections.server';
import {
  purgeStaleRecommendations,
  refreshRecommendationCommunity,
} from '@/lib/music/recommendations-cache.server';
import { FOUND_TTL_MS } from '@/lib/music/song-resolve.server';
import { purgeStaleTranscriptions } from '@/lib/music/transcription-cache.server';
import { deleteOldYouTubeQuotaUsage } from '@/lib/music/youtube-budget.server';
import {
  YOUTUBE_CHART_KEY_PREFIX,
  YOUTUBE_CHART_STALE_MS,
} from '@/lib/music/youtube-chart-store.server';
import { deleteExpiredYouTubeHistory } from '@/lib/music/youtube-history.server';
import { YOUTUBE_STORE_MAX_AGE_MS } from '@/lib/music/youtube-search-store.server';

export const dynamic = 'force-dynamic';

const DAY_MS = 24 * 60 * 60 * 1000;
const MONITOR_RUN_MAX_AGE_MS = 30 * DAY_MS;
/**
 * Rate-limit rows not written for this long only hold timestamps outside every window (the
 * longest in ACTION_RATE_LIMITS is 24 h; the YouTube budget reads only today's old counters).
 */
const RATE_LIMIT_ROW_MAX_AGE_MS = 2 * DAY_MS;
/** The cleanup runs once a day: metadata expiring before the next run goes now. */
const NEXT_RUN_MS = DAY_MS;
/**
 * Ascolti contati della classifica della community (una riga per ascoltatore, brano e giorno):
 * per non contare due volte basta il giorno corrente; si tengono circa 35 giorni, poi si cancellano.
 */
const PUBLIC_UPLOAD_PLAY_MAX_AGE_MS = 35 * DAY_MS;
/** Visite della scheda Visitatori: conservate 90 giorni (vedi src/lib/admin/visitors.server.ts). */
const SITE_VISIT_MAX_AGE_MS = VISITORS_RETENTION_DAYS * DAY_MS;

export async function GET(request: Request) {
  if (!cronAuthorized(request)) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }
  const now = new Date();
  const [
    collections,
    resolutions,
    searches,
    history,
    quotaDays,
    rateLimits,
    plans,
    monitorRuns,
    communityPlays,
    transcriptions,
    recommendations,
    siteVisits,
  ] = await Promise.all([
    expireYouTubeCollectionMetadata(new Date(now.getTime() + NEXT_RUN_MS)),
    // createdAt is when YouTube sent the data: rows written with the older 29-day expiry
    // would otherwise stay until about 30 days.
    prisma.songResolution.deleteMany({
      where: {
        OR: [
          { expiresAt: { lte: now } },
          { createdAt: { lt: new Date(now.getTime() - FOUND_TTL_MS) } },
        ],
      },
    }),
    prisma.youTubeSearchCache.deleteMany({
      where: {
        OR: [
          { createdAt: { lt: new Date(now.getTime() - YOUTUBE_STORE_MAX_AGE_MS) } },
          // A chart is never shown 24 h after YouTube sent it: no reason to keep it.
          {
            key: { startsWith: YOUTUBE_CHART_KEY_PREFIX },
            createdAt: { lt: new Date(now.getTime() - YOUTUBE_CHART_STALE_MS) },
          },
        ],
      },
    }),
    // Aged by when YouTube sent the data (YouTubeHistoryFetch), never by the last play.
    deleteExpiredYouTubeHistory(now),
    deleteOldYouTubeQuotaUsage(now),
    prisma.actionRateLimit.deleteMany({
      where: { updatedAt: { lt: new Date(now.getTime() - RATE_LIMIT_ROW_MAX_AGE_MS) } },
    }),
    prisma.aiMusicSearchCache.deleteMany({ where: { expiresAt: { lte: now } } }),
    prisma.monitorRun.deleteMany({
      where: { startedAt: { lt: new Date(now.getTime() - MONITOR_RUN_MAX_AGE_MS) } },
    }),
    // Solo le righe più vecchie del limite (indice su createdAt): idempotente, nessun altro dato.
    prisma.publicUploadPlay.deleteMany({
      where: { createdAt: { lt: new Date(now.getTime() - PUBLIC_UPLOAD_PLAY_MAX_AGE_MS) } },
    }),
    // Trascrizioni cifrate non riusate da 180 giorni: al massimo un lotto per esecuzione, mai throw.
    purgeStaleTranscriptions(now),
    // Consigli personali in cache oltre 2 giorni: mai throw (come le trascrizioni).
    purgeStaleRecommendations(now),
    // Visite della scheda Visitatori (impronte giornaliere, nessun dato personale) oltre 90 giorni.
    prisma.siteVisit.deleteMany({
      where: { createdAt: { lt: new Date(now.getTime() - SITE_VISIT_MAX_AGE_MS) } },
    }),
    // Classifica «Piace alla community» (conteggi aggregati) letta dai consigli: mai throw.
    refreshRecommendationCommunity(now),
  ]);
  // Primi ascolti attribuiti alle campagne, stessa conservazione delle visite: mai throw.
  try {
    await prisma.siteListenStart.deleteMany({
      where: { createdAt: { lt: new Date(now.getTime() - SITE_VISIT_MAX_AGE_MS) } },
    });
  } catch {
    // Il resto della pulizia è già fatto: si riprova alla prossima esecuzione.
  }
  const removed = {
    youtubeCollectionItems: collections.count,
    songResolutions: resolutions.count,
    youtubeSearches: searches.count,
    youtubeHistory: history.count,
    youtubeQuotaDays: quotaDays.count,
    rateLimitRows: rateLimits.count,
    aiPlans: plans.count,
    monitorRuns: monitorRuns.count,
    communityPlays: communityPlays.count,
    recommendations: recommendations.count,
    siteVisits: siteVisits.count,
  };
  await recordHeartbeat(
    CLEANUP_HEARTBEAT,
    `Rimossi: ${removed.youtubeCollectionItems} dati YouTube, ${removed.songResolutions} brani risolti, ` +
      `${removed.youtubeSearches} ricerche salvate, ${removed.youtubeHistory} ascolti YouTube vecchi, ` +
      `${removed.aiPlans} piani AI, ${removed.monitorRuns} controlli vecchi, ` +
      `${removed.communityPlays} ascolti della community vecchi, ` +
      `${removed.recommendations} consigli personali vecchi, ` +
      `${removed.siteVisits} visite oltre ${VISITORS_RETENTION_DAYS} giorni, ` +
      `${transcriptions.count} trascrizioni cifrate non usate`,
  );
  return NextResponse.json(removed, { headers: { 'Cache-Control': 'no-store' } });
}
