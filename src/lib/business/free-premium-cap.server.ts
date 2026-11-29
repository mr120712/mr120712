// @polsia:user-owned — lettura del tetto al Premium gratuito dei premi dallo store (tabella
// PremiumGrant). Regole e matematica pura: free-premium-cap.ts.
import 'server-only';
import type { PrismaClient } from '@prisma/client';
import {
  coveredDaysUsed,
  type DateInterval,
  freePremiumCapReached,
} from '@/lib/business/free-premium-cap';
import { prisma } from '@/lib/db';

export type FreePremiumCapDb = Pick<PrismaClient, 'premiumGrant'>;

/** Giorni di Premium gratuito (premi) già usufruiti dall'account, intervalli uniti e troncati a now. */
export async function freePremiumDaysUsed(
  userId: string,
  now: Date = new Date(),
  db: FreePremiumCapDb = prisma,
): Promise<number> {
  const grants = await db.premiumGrant.findMany({
    where: { userId },
    select: { startsAt: true, endsAt: true },
  });
  const intervals: DateInterval[] = grants.map((grant) => ({
    start: grant.startsAt,
    end: grant.endsAt,
  }));
  return coveredDaysUsed(intervals, now);
}

/**
 * true quando l'account ha superato il tetto dei giorni di Premium gratuito: i premi non danno più
 * accesso, serve un abbonamento a pagamento. Fail-OPEN sul proprio errore (ritorna false): un guasto
 * temporaneo della lettura non deve declassare un utente ancora nel limite — e comunque chi paga
 * viene servito dalle fonti a pagamento controllate dopo in premiumAccessSource.
 */
export async function freePremiumCapExhausted(
  userId: string,
  now: Date = new Date(),
  db: FreePremiumCapDb = prisma,
): Promise<boolean> {
  try {
    return freePremiumCapReached(await freePremiumDaysUsed(userId, now, db));
  } catch {
    return false;
  }
}
