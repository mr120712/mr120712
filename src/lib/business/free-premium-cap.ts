// @polsia:user-owned — tetto al Premium GRATUITO dei premi (inviti, founder, ascolto, fedeltà,
// compleanno). Dopo FREE_PREMIUM_CAP_DAYS giorni TOTALI di Premium gratuito già usufruiti (gli
// intervalli dei premi uniti e troncati a "adesso": niente doppi conteggi, niente giorni futuri non
// ancora vissuti), i premi NON danno più accesso: per continuare serve un abbonamento a pagamento.
// Non tocca gli abbonamenti (Stripe/PayPal/in-app), Solco Pro, la prova gratuita, né il Premium
// illimitato concesso dall'amministratore. Logica PURA (client, server e test); la lettura dallo
// store vive in free-premium-cap.server.ts.

/** Giorni di Premium gratuito (premi) compresi; oltre, per continuare bisogna pagare. */
export const FREE_PREMIUM_CAP_DAYS = 30;

const MS_PER_DAY = 24 * 60 * 60 * 1000;

/** Un periodo di Premium regalato (un premio): da `start` a `end`. */
export interface DateInterval {
  start: Date;
  end: Date;
}

/**
 * Giorni di Premium gratuito già VISSUTI dall'account: l'unione degli intervalli dei premi, con la
 * fine troncata a `now` (i giorni ancora futuri di un premio in corso non sono «usufruiti») e le
 * sovrapposizioni contate una sola volta. Ritorna un numero di giorni (anche frazionario).
 */
export function coveredDaysUsed(intervals: readonly DateInterval[], now: Date): number {
  const nowMs = now.getTime();
  const spans = intervals
    .map((i) => ({ start: i.start.getTime(), end: Math.min(i.end.getTime(), nowMs) }))
    .filter((i) => Number.isFinite(i.start) && Number.isFinite(i.end) && i.end > i.start)
    .sort((a, b) => a.start - b.start);

  let totalMs = 0;
  let curStart = Number.NEGATIVE_INFINITY;
  let curEnd = Number.NEGATIVE_INFINITY;
  for (const span of spans) {
    if (span.start > curEnd) {
      if (curEnd > curStart) totalMs += curEnd - curStart;
      curStart = span.start;
      curEnd = span.end;
    } else if (span.end > curEnd) {
      curEnd = span.end;
    }
  }
  if (curEnd > curStart) totalMs += curEnd - curStart;
  return totalMs / MS_PER_DAY;
}

/** true quando i giorni di Premium gratuito usufruiti superano il tetto: da qui serve pagare. */
export function freePremiumCapReached(daysUsed: number): boolean {
  return daysUsed > FREE_PREMIUM_CAP_DAYS;
}
