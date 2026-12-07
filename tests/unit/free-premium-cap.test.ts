// @polsia:user-owned
// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import {
  coveredDaysUsed,
  FREE_PREMIUM_CAP_DAYS,
  freePremiumCapReached,
} from '@/lib/business/free-premium-cap';
import {
  type FreePremiumCapDb,
  freePremiumCapExhausted,
  freePremiumDaysUsed,
} from '@/lib/business/free-premium-cap.server';

const NOW = new Date('2026-06-01T00:00:00.000Z');
const day = (offset: number) => new Date(NOW.getTime() + offset * 24 * 60 * 60 * 1000);

/** Store finto: solo premiumGrant.findMany({ where: { userId } }). */
function fakeDb(byUser: Record<string, Array<{ startsAt: Date; endsAt: Date }>>): FreePremiumCapDb {
  return {
    premiumGrant: {
      // biome-ignore lint/suspicious/noExplicitAny: stub ristretto per il test.
      findMany: (async ({ where }: any) => byUser[where.userId] ?? []) as any,
    },
  } as unknown as FreePremiumCapDb;
}

describe('coveredDaysUsed', () => {
  it('nessun premio → 0 giorni', () => {
    expect(coveredDaysUsed([], NOW)).toBe(0);
  });

  it('un premio interamente trascorso conta per la sua durata', () => {
    expect(coveredDaysUsed([{ start: day(-40), end: day(-30) }], NOW)).toBe(10);
  });

  it('un premio in corso conta solo i giorni GIÀ vissuti (fine troncata a now)', () => {
    // Iniziato 31 giorni fa, finisce tra 29: usufruiti 31, non 60.
    expect(coveredDaysUsed([{ start: day(-31), end: day(29) }], NOW)).toBe(31);
  });

  it('premi concatenati si sommano (non si sovrappongono)', () => {
    const used = coveredDaysUsed(
      [
        { start: day(-50), end: day(-30) }, // 20
        { start: day(-30), end: day(-15) }, // 15
      ],
      NOW,
    );
    expect(used).toBe(35);
  });

  it('le sovrapposizioni si contano una sola volta', () => {
    const used = coveredDaysUsed(
      [
        { start: day(-20), end: day(-5) }, // 15
        { start: day(-10), end: day(-2) }, // sovrapposto, estende la fine a -2
      ],
      NOW,
    );
    expect(used).toBe(18); // da -20 a -2
  });

  it('un premio interamente nel futuro non conta nulla', () => {
    expect(coveredDaysUsed([{ start: day(5), end: day(20) }], NOW)).toBe(0);
  });
});

describe('freePremiumCapReached', () => {
  it('oltre il tetto è vero, entro il tetto è falso, al limite esatto è falso', () => {
    expect(freePremiumCapReached(FREE_PREMIUM_CAP_DAYS + 0.1)).toBe(true);
    expect(freePremiumCapReached(FREE_PREMIUM_CAP_DAYS)).toBe(false);
    expect(freePremiumCapReached(10)).toBe(false);
  });
});

describe('freePremiumDaysUsed / freePremiumCapExhausted (store finto)', () => {
  it('somma i giorni usufruiti dai premi dell’utente', async () => {
    const db = fakeDb({
      u1: [
        { startsAt: day(-40), endsAt: day(-30) }, // 10
        { startsAt: day(-30), endsAt: day(-5) }, // 25
      ],
    });
    expect(await freePremiumDaysUsed('u1', NOW, db)).toBe(35);
    expect(await freePremiumCapExhausted('u1', NOW, db)).toBe(true);
  });

  it('entro i 30 giorni non è esaurito', async () => {
    const db = fakeDb({ u2: [{ startsAt: day(-20), endsAt: day(10) }] }); // usufruiti 20
    expect(await freePremiumCapExhausted('u2', NOW, db)).toBe(false);
  });

  it('nessun premio → non esaurito', async () => {
    const db = fakeDb({});
    expect(await freePremiumDaysUsed('nobody', NOW, db)).toBe(0);
    expect(await freePremiumCapExhausted('nobody', NOW, db)).toBe(false);
  });

  it('fail-open: un errore di lettura non declassa (ritorna false)', async () => {
    const db = {
      premiumGrant: {
        findMany: async () => {
          throw new Error('db down');
        },
      },
    } as unknown as FreePremiumCapDb;
    expect(await freePremiumCapExhausted('u1', NOW, db)).toBe(false);
  });
});
