// @polsia:user-owned — premiumAccessSource con il tetto dei 30 giorni sui PREMI: oltre il tetto i
// premi non danno più accesso, ma Solco Pro, gli abbonamenti a pagamento e l'illimitato admin restano.
// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

const mocks = vi.hoisted(() => ({
  solcoPro: vi.fn(),
  activeGrant: vi.fn(),
  capExhausted: vi.fn(),
  subscription: vi.fn(),
  iap: vi.fn(),
  emailGrant: vi.fn(),
}));

vi.mock('@/lib/business/solco-pro-entitlement', () => ({
  findActiveSolcoProEntitlement: mocks.solcoPro,
}));
vi.mock('@/lib/business/rewards.server', () => ({ getActiveGrant: mocks.activeGrant }));
vi.mock('@/lib/business/free-premium-cap.server', () => ({
  freePremiumCapExhausted: mocks.capExhausted,
}));
vi.mock('@/lib/business/stripe-subscriptions.server', () => ({
  hasActiveSubscription: mocks.subscription,
}));
vi.mock('@/lib/business/iap/entitlement.server', () => ({
  hasActiveIapSubscription: mocks.iap,
}));
vi.mock('@/lib/business/premium-grants.server', () => ({ hasEmailPremiumGrant: mocks.emailGrant }));
vi.mock('@/lib/require-auth', () => ({ getSessionUser: vi.fn() }));

import { premiumAccessSource } from '@/lib/business/premium-access.server';

beforeEach(() => {
  for (const m of Object.values(mocks)) m.mockReset();
  // Default: nessuna fonte attiva.
  mocks.solcoPro.mockResolvedValue(null);
  mocks.activeGrant.mockResolvedValue(null);
  mocks.capExhausted.mockResolvedValue(false);
  mocks.subscription.mockResolvedValue(false);
  mocks.iap.mockResolvedValue(false);
  mocks.emailGrant.mockResolvedValue(false);
});

describe('premiumAccessSource — tetto 30 giorni sui premi', () => {
  it('premio attivo ENTRO il tetto → rewards', async () => {
    mocks.activeGrant.mockResolvedValue({ id: 'g1' });
    mocks.capExhausted.mockResolvedValue(false);
    expect(await premiumAccessSource('u1')).toBe('rewards');
  });

  it('premio attivo OLTRE il tetto e nessun pagamento → Free (null)', async () => {
    mocks.activeGrant.mockResolvedValue({ id: 'g1' });
    mocks.capExhausted.mockResolvedValue(true);
    expect(await premiumAccessSource('u1')).toBeNull();
  });

  it('premio OLTRE il tetto ma con abbonamento a pagamento → subscription', async () => {
    mocks.activeGrant.mockResolvedValue({ id: 'g1' });
    mocks.capExhausted.mockResolvedValue(true);
    mocks.subscription.mockResolvedValue(true);
    expect(await premiumAccessSource('u1')).toBe('subscription');
  });

  it('premio OLTRE il tetto ma con illimitato admin → unlimited (non toccato dal tetto)', async () => {
    mocks.activeGrant.mockResolvedValue({ id: 'g1' });
    mocks.capExhausted.mockResolvedValue(true);
    mocks.emailGrant.mockResolvedValue(true);
    expect(await premiumAccessSource('u1')).toBe('unlimited');
  });

  it('Solco Pro vince comunque, senza nemmeno controllare il tetto', async () => {
    mocks.solcoPro.mockResolvedValue({ id: 'sp' });
    mocks.activeGrant.mockResolvedValue({ id: 'g1' });
    mocks.capExhausted.mockResolvedValue(true);
    expect(await premiumAccessSource('u1')).toBe('solcoPro');
    expect(mocks.capExhausted).not.toHaveBeenCalled();
  });

  it('senza alcun premio attivo il tetto non viene nemmeno calcolato', async () => {
    mocks.activeGrant.mockResolvedValue(null);
    mocks.iap.mockResolvedValue(true);
    expect(await premiumAccessSource('u1')).toBe('inApp');
    expect(mocks.capExhausted).not.toHaveBeenCalled();
  });
});
