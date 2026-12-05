// @polsia:user-owned — classifica «Brani più ascoltati» dei brani in evidenza.
//
// Regola: negli ultimi 30 giorni, al massimo UN ascolto al giorno per persona e per brano (come la
// classifica della community: nessuno può gonfiarla riascoltando). Le fonti sono due e si uniscono
// senza doppioni (UNION sulle terne brano/persona/giorno):
//   - FeaturedTrackPlay: ogni avvio dalla route di stream, account Free e Premium (da ora in poi);
//   - MusicPlay con id `upload:<pathname>`: gli avvii già registrati dal limite Free (solo i brani in
//     evidenza usano quel prefisso), così la classifica parte dagli ascolti già fatti.
// In uscita solo totali per brano: mai chi ha ascoltato.
import 'server-only';
import { Prisma } from '@prisma/client';
import { romeDay } from '@/lib/business/rewards';
import { prisma } from '@/lib/db';
import { FEATURED_QUALIFIED_PREFIX } from '@/lib/music/featured-track-id';

export const FEATURED_CHART_WINDOW_DAYS = 30;
/** Risultato in memoria per istanza: la Home lo chiede spesso, la CDN fa il resto. */
const CACHE_MS = 60_000;

let cached: { at: number; plays: Map<string, number> } | null = null;

/** Registra l'avvio di un brano in evidenza (idempotente per brano, persona e giorno). */
export async function recordFeaturedChartPlay(pathname: string, userId: string, now = new Date()) {
  await prisma.featuredTrackPlay.createMany({
    data: [{ pathname, userId, day: romeDay(now) }],
    skipDuplicates: true,
  });
}

/** Ascolti degli ultimi 30 giorni per brano (pathname → numero). */
export async function featuredChartPlays(now = new Date()): Promise<Map<string, number>> {
  if (cached && now.getTime() - cached.at < CACHE_MS) return cached.plays;
  const since = new Date(now.getTime() - FEATURED_CHART_WINDOW_DAYS * 24 * 60 * 60 * 1000);
  const prefixLength = FEATURED_QUALIFIED_PREFIX.length + 1;
  const likePrefix = `${FEATURED_QUALIFIED_PREFIX}%`;
  const rows = await prisma.$queryRaw<{ pathname: string; plays: number }[]>(Prisma.sql`
    SELECT t.pathname, COUNT(*)::int AS plays
    FROM (
      SELECT substring(mp."qualifiedId" from ${prefixLength}::int) AS pathname,
             mp."userId" AS user_id,
             to_char((mp."createdAt" AT TIME ZONE 'UTC') AT TIME ZONE 'Europe/Rome', 'YYYY-MM-DD') AS day
      FROM "MusicPlay" mp
      WHERE mp."qualifiedId" LIKE ${likePrefix} AND mp."createdAt" >= ${since}
      UNION
      SELECT f.pathname, f."userId" AS user_id, f.day
      FROM "featured_track_play" f
      WHERE f."createdAt" >= ${since}
    ) t
    GROUP BY t.pathname
  `);
  const plays = new Map(rows.map((row) => [row.pathname, Number(row.plays)]));
  cached = { at: now.getTime(), plays };
  return plays;
}

/** Solo per i test. */
export function resetFeaturedChartCache() {
  cached = null;
}
