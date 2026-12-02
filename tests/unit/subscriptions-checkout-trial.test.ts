// @polsia:user-owned — il checkout dell'abbonamento addebita SUBITO (niente prova gratuita Stripe):
// la rotta chiede createSubscriptionCheckout con trialDays 0. La «prova» è disdici-quando-vuoi.
// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  sameOrigin: vi.fn(),
  signedIn: vi.fn(),
  enforceRateLimit: vi.fn(),
  readJsonLimited: vi.fn(),
  getUserSubscription: vi.fn(),
  hasActiveSubscription: vi.fn(),
  createSubscriptionCheckout: vi.fn(),
}));

vi.mock('server-only', () => ({}));
vi.mock('@/lib/same-origin', () => ({ sameOrigin: mocks.sameOrigin }));
vi.mock('@/lib/site', () => ({ siteUrl: 'https://www.solcomusic.online' }));
vi.mock('@/lib/business/rate-limit.server', () => ({ enforceRateLimit: mocks.enforceRateLimit }));
vi.mock('@/lib/business/request-body.server', () => ({
  readJsonLimited: mocks.readJsonLimited,
  limitedJsonError: () => new Response('too large', { status: 413 }),
}));
vi.mock('@/lib/business/subscription-routes.server', () => ({
  privateHeaders: {},
  signedIn: mocks.signedIn,
  stripeErrorResponse: () => new Response('stripe', { status: 502 }),
}));
vi.mock('@/lib/business/stripe-subscriptions.server', () => ({
  getUserSubscription: mocks.getUserSubscription,
  hasActiveSubscription: mocks.hasActiveSubscription,
  createSubscriptionCheckout: mocks.createSubscriptionCheckout,
}));

import { POST } from '@/app/api/subscriptions/checkout/route';

const request = () =>
  new Request('https://www.solcomusic.online/api/subscriptions/checkout', {
    method: 'POST',
    headers: { origin: 'https://www.solcomusic.online' },
  });

beforeEach(() => {
  vi.resetAllMocks();
  mocks.sameOrigin.mockReturnValue(true);
  mocks.signedIn.mockResolvedValue({ user: { id: 'u1', email: 'u1@example.test' } });
  mocks.enforceRateLimit.mockResolvedValue(null);
  mocks.readJsonLimited.mockResolvedValue({
    ok: true,
    value: { planId: 'premium', period: 'month' },
  });
  mocks.getUserSubscription.mockResolvedValue(null);
  mocks.hasActiveSubscription.mockResolvedValue(false);
  mocks.createSubscriptionCheckout.mockResolvedValue('https://checkout.stripe.test/session');
});

describe('POST /api/subscriptions/checkout — pagamento immediato', () => {
  it('chiede il checkout con trialDays 0 (addebito subito, nessuna prova gratuita)', async () => {
    const response = await POST(request());
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ url: 'https://checkout.stripe.test/session' });
    expect(mocks.createSubscriptionCheckout).toHaveBeenCalledTimes(1);
    expect(mocks.createSubscriptionCheckout.mock.calls[0]?.[0]).toMatchObject({
      userId: 'u1',
      planId: 'premium',
      period: 'month',
      trialDays: 0,
    });
  });

  it('con un abbonamento già attivo risponde 409 e non apre il checkout', async () => {
    mocks.hasActiveSubscription.mockResolvedValue(true);
    const response = await POST(request());
    expect(response.status).toBe(409);
    expect(mocks.createSubscriptionCheckout).not.toHaveBeenCalled();
  });
});
