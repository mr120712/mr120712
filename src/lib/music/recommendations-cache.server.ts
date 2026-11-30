// @polsia:user-owned — dati salvati in passato da «Potrebbe piacerti» (funzione rimossa): nessuno li
// scrive più, restano solo la pulizia della cache dei consigli personali ancora presente e la sua
// cancellazione per un utente (con «Cancella cronologia»). Modulo minimo (solo il database).
import 'server-only';
import { prisma } from '@/lib/db';

const DAY_MS = 24 * 60 * 60 * 1000;
/** Righe di cache più vecchie di così vengono cancellate (pulizia giornaliera e a ogni scrittura). */
export const RECOMMENDATION_CACHE_MAX_AGE_MS = 2 * DAY_MS;

/** Cancella le cache dei consigli più vecchie di 2 giorni. Mai throw. */
export async function purgeStaleRecommendations(now = new Date()) {
  try {
    return await prisma.recommendationCache.deleteMany({
      where: { generatedAt: { lt: new Date(now.getTime() - RECOMMENDATION_CACHE_MAX_AGE_MS) } },
    });
  } catch {
    return { count: 0 };
  }
}

/**
 * Cancella i consigli preparati in passato per un utente (es. dopo «Cancella cronologia»).
 * Mai throw: la cronologia è già cancellata e la cache scade comunque.
 */
export async function clearRecommendationCache(userId: string) {
  try {
    return await prisma.recommendationCache.deleteMany({ where: { userId } });
  } catch {
    // biome-ignore lint/suspicious/noConsole: log del server senza dati (né utente né errore).
    console.warn('[solco] recommendations: cache non cancellata dopo la cronologia');
    return { count: 0 };
  }
}
