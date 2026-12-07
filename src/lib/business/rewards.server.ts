// @polsia:user-owned — Premium gratuito già regalato (tabella PremiumGrant). I «Premi Solco»
// (inviti, fondatori, ascolto, fedeltà, compleanno) sono stati tolti: non se ne assegnano più, ma
// i periodi già regalati valgono fino alla loro scadenza.
import 'server-only';
import { prisma } from '@/lib/db';

/**
 * Premi Premium in corso adesso: già iniziati e non ancora finiti. Lo usano getActiveGrant (con
 * l'utente) e il conteggio admin dei Pro (src/lib/admin/signups.server.ts): la regola è una sola.
 */
export function activePremiumGrantWhere(now: Date) {
  return { startsAt: { lte: now }, endsAt: { gt: now } };
}

export async function getActiveGrant(userId: string, now = new Date()) {
  return prisma.premiumGrant.findFirst({
    where: { userId, ...activePremiumGrantWhere(now) },
    orderBy: { endsAt: 'desc' },
  });
}
