// @polsia:user-owned
// @vitest-environment node
import { createHmac } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  stripeUpsert: vi.fn(
    async (args: { create: Record<string, unknown>; update: Record<string, unknown> }) => ({
      id: 'row-1',
      firstPaidAt: null,
      ...args.create,
    }),
  ),
  stripeFindMany: vi.fn(async (_args?: unknown) => [] as { stripeSubscriptionId: string }[]),
  updateMany: vi.fn(async () => ({ count: 1 })),
  paypalFindUnique: vi.fn(async () => null as null | { nextBillingAt: Date | null }),
  paypalUpsert: vi.fn(
    async (args: { create: Record<string, unknown>; update: Record<string, unknown> }) => ({
      id: 'pp-1',
      firstPaidAt: null,
      ...args.create,
    }),
  ),
}));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/db', () => ({
  prisma: {
    solcoSubscription: {
      upsert: mocks.stripeUpsert,
      findMany: mocks.stripeFindMany,
      updateMany: mocks.updateMany,
    },
    payPalSubscription: {
      findUnique: mocks.paypalFindUnique,
      upsert: mocks.paypalUpsert,
      updateMany: mocks.updateMany,
    },
    payPalBillingPlan: {
      findUnique: vi.fn(async () => ({ paypalPlanId: 'P-1' })),
      upsert: vi.fn(),
    },
  },
}));

import {
  createPayPalSubscription,
  handlePayPalEvent,
  isPayPalSubscriptionActive,
  resetPayPalTokenCache,
  verifyPayPalWebhook,
} from '@/lib/business/paypal-subscriptions.server';
import {
  checkoutIdempotencyKey,
  createSubscriptionCheckout,
  handleStripeEvent,
  isSubscriptionActive,
  verifyStripeSignature,
} from '@/lib/business/stripe-subscriptions.server';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const DAY = 86_400_000;
const NOW = new Date('2026-12-03T12:00:00Z');

beforeEach(() => {
  vi.stubEnv('STRIPE_SECRET_KEY', 'sk_test_example');
  vi.stubEnv('PAYPAL_CLIENT_ID', 'client-id-example');
  vi.stubEnv('PAYPAL_CLIENT_SECRET', 'client-secret-example');
  vi.stubEnv('PAYPAL_WEBHOOK_ID', 'WH-123');
  resetPayPalTokenCache();
  for (const mock of Object.values(mocks)) mock.mockClear();
});
afterEach(() => vi.unstubAllEnvs());

describe('firma del webhook Stripe', () => {
  const secret = 'whsec_test';
  const body = '{"id":"evt_1","type":"invoice.paid"}';
  const sign = (t: number, payload = body, key = secret) =>
    createHmac('sha256', key).update(`${t}.${payload}`).digest('hex');

  it('accetta la firma giusta entro la tolleranza', () => {
    const t = 1_800_000_000;
    expect(verifyStripeSignature(body, `t=${t},v1=${sign(t)}`, secret, t + 10)).toBe(true);
    // Più firme v1 (rotazione del segreto): ne basta una.
    expect(verifyStripeSignature(body, `t=${t},v1=deadbeef,v1=${sign(t)}`, secret, t)).toBe(true);
  });

  it('rifiuta corpo alterato, segreto sbagliato, evento vecchio e intestazione mancante', () => {
    const t = 1_800_000_000;
    expect(verifyStripeSignature(`${body} `, `t=${t},v1=${sign(t)}`, secret, t)).toBe(false);
    expect(verifyStripeSignature(body, `t=${t},v1=${sign(t, body, 'altro')}`, secret, t)).toBe(
      false,
    );
    expect(verifyStripeSignature(body, `t=${t},v1=${sign(t)}`, secret, t + 301)).toBe(false);
    expect(verifyStripeSignature(body, null, secret, t)).toBe(false);
    expect(verifyStripeSignature(body, `t=${t},v1=${sign(t)}`, '', t)).toBe(false);
  });
});

describe('eventi Stripe: si rilegge l’abbonamento da Stripe', () => {
  const subscription = {
    id: 'sub_1',
    customer: 'cus_1',
    status: 'active',
    current_period_end: Math.floor(NOW.getTime() / 1000) + 20 * 86_400,
    cancel_at_period_end: false,
    metadata: { userId: 'user-1', planId: 'premium', period: 'month' },
    latest_invoice: { status: 'paid', amount_paid: 499 },
  };

  it('checkout completato senza ritorno sul sito: crea la riga per l’utente del checkout', async () => {
    const fetcher = vi.fn().mockResolvedValue(json(subscription));
    const synced = await handleStripeEvent(
      {
        type: 'checkout.session.completed',
        data: {
          object: { mode: 'subscription', subscription: 'sub_1', client_reference_id: 'user-1' },
        },
      },
      fetcher as unknown as typeof fetch,
    );
    expect(synced).toBe(1);
    expect(String(fetcher.mock.calls[0]?.[0])).toContain('/subscriptions/sub_1');
    expect(mocks.stripeUpsert.mock.calls[0]?.[0].create).toMatchObject({
      userId: 'user-1',
      stripeSubscriptionId: 'sub_1',
      status: 'active',
    });
    expect(mocks.updateMany).toHaveBeenCalled(); // primo pagamento verificato
  });

  it('checkout di un altro utente rispetto ai metadati: ignorato', async () => {
    const fetcher = vi.fn().mockResolvedValue(json(subscription));
    const synced = await handleStripeEvent(
      {
        type: 'checkout.session.completed',
        data: {
          object: { mode: 'subscription', subscription: 'sub_1', client_reference_id: 'intruso' },
        },
      },
      fetcher as unknown as typeof fetch,
    );
    expect(synced).toBe(0);
    expect(mocks.stripeUpsert).not.toHaveBeenCalled();
  });

  it('pagamento fallito (API basil: invoice.parent) e disdetta aggiornano lo stato', async () => {
    const fetcher = vi.fn().mockResolvedValue(json({ ...subscription, status: 'past_due' }));
    await handleStripeEvent(
      {
        type: 'invoice.payment_failed',
        data: { object: { parent: { subscription_details: { subscription: 'sub_1' } } } },
      },
      fetcher as unknown as typeof fetch,
    );
    expect(mocks.stripeUpsert.mock.calls[0]?.[0].update.status).toBe('past_due');
    fetcher.mockResolvedValue(json({ ...subscription, status: 'canceled' }));
    await handleStripeEvent(
      { type: 'customer.subscription.deleted', data: { object: { id: 'sub_1' } } },
      fetcher as unknown as typeof fetch,
    );
    expect(mocks.stripeUpsert.mock.calls[1]?.[0].update.status).toBe('canceled');
  });

  it('rimborso: riverifica gli abbonamenti di quel cliente', async () => {
    mocks.stripeFindMany.mockResolvedValueOnce([{ stripeSubscriptionId: 'sub_1' }]);
    const fetcher = vi.fn().mockResolvedValue(json({ ...subscription, status: 'canceled' }));
    const synced = await handleStripeEvent(
      { type: 'charge.refunded', data: { object: { customer: 'cus_1' } } },
      fetcher as unknown as typeof fetch,
    );
    expect(synced).toBe(1);
    expect(mocks.stripeFindMany.mock.calls[0]?.[0]).toMatchObject({
      where: { stripeCustomerId: 'cus_1' },
    });
  });

  it('eventi non pertinenti: nessuna chiamata', async () => {
    const fetcher = vi.fn();
    expect(
      await handleStripeEvent(
        { type: 'product.created', data: { object: {} } },
        fetcher as unknown as typeof fetch,
      ),
    ).toBe(0);
    expect(fetcher).not.toHaveBeenCalled();
  });
});

describe('rinnovo Stripe non pagato (past_due)', () => {
  it('accesso solo per 7 giorni dall’inizio del nuovo periodo', () => {
    const end = (days: number) => new Date(NOW.getTime() + days * DAY);
    expect(
      isSubscriptionActive({ status: 'past_due', currentPeriodEnd: end(28), period: 'month' }, NOW),
    ).toBe(true);
    expect(
      isSubscriptionActive({ status: 'past_due', currentPeriodEnd: end(20), period: 'month' }, NOW),
    ).toBe(false);
    expect(
      isSubscriptionActive({ status: 'past_due', currentPeriodEnd: end(360), period: 'year' }, NOW),
    ).toBe(true);
    expect(
      isSubscriptionActive({ status: 'active', currentPeriodEnd: end(20), period: 'month' }, NOW),
    ).toBe(true);
  });
});

describe('idempotenza', () => {
  it('checkout Stripe: stessa chiave nello stesso minuto, diversa per piano o minuto', async () => {
    const fetcher = vi
      .fn()
      .mockImplementation(async () => json({ url: 'https://checkout.stripe.com/x' }));
    const input = {
      userId: 'user-1',
      email: 'a@example.com',
      planId: 'premium' as const,
      period: 'month' as const,
      appUrl: 'https://solco.test',
    };
    await createSubscriptionCheckout(input, fetcher as unknown as typeof fetch, NOW);
    await createSubscriptionCheckout(
      input,
      fetcher as unknown as typeof fetch,
      new Date(NOW.getTime() + 5_000),
    );
    await createSubscriptionCheckout(
      { ...input, planId: 'family' },
      fetcher as unknown as typeof fetch,
      NOW,
    );
    const keys = fetcher.mock.calls.map(
      ([, init]) =>
        (init as RequestInit & { headers: Record<string, string> }).headers['Idempotency-Key'],
    );
    expect(keys[0]).toMatch(/^solco-checkout-[0-9a-f]{40}$/);
    expect(keys[1]).toBe(keys[0]);
    expect(keys[2]).not.toBe(keys[0]);
    expect(checkoutIdempotencyKey(input, new Date(NOW.getTime() + 61_000))).not.toBe(keys[0]);
  });

  it('PayPal: PayPal-Request-Id sulla creazione dell’abbonamento', async () => {
    const fetcher = vi.fn(async (url: RequestInfo | URL, _init?: RequestInit) =>
      String(url).endsWith('/oauth2/token')
        ? json({ access_token: 'tok', expires_in: 3600 })
        : json({ links: [{ rel: 'approve', href: 'https://www.paypal.com/approve' }] }),
    );
    await createPayPalSubscription(
      { userId: 'user-1', planId: 'premium', period: 'month', appUrl: 'https://solco.test' },
      fetcher as unknown as typeof fetch,
      NOW,
    );
    const call = fetcher.mock.calls.find(([url]) => String(url).endsWith('/billing/subscriptions'));
    const headers = (call?.[1] as unknown as { headers: Record<string, string> }).headers;
    expect(headers['PayPal-Request-Id']).toMatch(/^solco-sub-[0-9a-f]{40}$/);
  });
});

describe('accesso PayPal', () => {
  const at = (days: number) => new Date(NOW.getTime() + days * DAY);
  it('ACTIVE, APPROVED, CANCELLED e SUSPENDED', () => {
    expect(isPayPalSubscriptionActive({ status: 'ACTIVE', nextBillingAt: at(10) }, NOW)).toBe(true);
    expect(isPayPalSubscriptionActive({ status: 'ACTIVE', nextBillingAt: at(-8) }, NOW)).toBe(
      false,
    );
    expect(
      isPayPalSubscriptionActive(
        { status: 'APPROVED', createdAt: new Date(NOW.getTime() - 3_600_000) },
        NOW,
      ),
    ).toBe(true);
    expect(isPayPalSubscriptionActive({ status: 'APPROVED', createdAt: at(-2) }, NOW)).toBe(false);
    expect(isPayPalSubscriptionActive({ status: 'CANCELLED', nextBillingAt: at(5) }, NOW)).toBe(
      true,
    );
    expect(isPayPalSubscriptionActive({ status: 'CANCELLED', nextBillingAt: null }, NOW)).toBe(
      false,
    );
    expect(isPayPalSubscriptionActive({ status: 'SUSPENDED', nextBillingAt: at(5) }, NOW)).toBe(
      false,
    );
  });
});

describe('webhook PayPal', () => {
  const headers = new Headers({
    'paypal-auth-algo': 'SHA256withRSA',
    'paypal-cert-url': 'https://api.paypal.com/v1/notifications/certs/CERT-1',
    'paypal-transmission-id': 'tid',
    'paypal-transmission-sig': 'sig',
    'paypal-transmission-time': '2026-12-03T12:00:00Z',
  });
  const token = () => json({ access_token: 'tok', expires_in: 3600 });

  it('verifica con PayPal: solo SUCCESS passa, col webhook_id configurato', async () => {
    const fetcher = vi.fn(async (url: RequestInfo | URL, _init?: RequestInit) =>
      String(url).endsWith('/oauth2/token') ? token() : json({ verification_status: 'SUCCESS' }),
    );
    expect(
      await verifyPayPalWebhook(headers, { id: 'WH-EV' }, fetcher as unknown as typeof fetch),
    ).toBe(true);
    const call = fetcher.mock.calls.find(([url]) =>
      String(url).includes('verify-webhook-signature'),
    );
    expect(JSON.parse(String(call?.[1]?.body))).toMatchObject({
      webhook_id: 'WH-123',
      transmission_id: 'tid',
      webhook_event: { id: 'WH-EV' },
    });
    fetcher.mockImplementation(async (url: RequestInfo | URL) =>
      String(url).endsWith('/oauth2/token') ? token() : json({ verification_status: 'FAILURE' }),
    );
    expect(await verifyPayPalWebhook(headers, {}, fetcher as unknown as typeof fetch)).toBe(false);
  });

  it('intestazioni mancanti o certificato non PayPal: rifiutato senza chiamare PayPal', async () => {
    const fetcher = vi.fn();
    expect(await verifyPayPalWebhook(new Headers(), {}, fetcher as unknown as typeof fetch)).toBe(
      false,
    );
    const fake = new Headers(headers);
    fake.set('paypal-cert-url', 'https://evil.example/cert');
    expect(await verifyPayPalWebhook(fake, {}, fetcher as unknown as typeof fetch)).toBe(false);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('disdetta: rilegge da PayPal e conserva la fine del periodo pagato', async () => {
    mocks.paypalFindUnique.mockResolvedValueOnce({
      nextBillingAt: new Date('2026-12-20T00:00:00Z'),
    });
    const fetcher = vi.fn(async (url: RequestInfo | URL, _init?: RequestInit) =>
      String(url).endsWith('/oauth2/token')
        ? token()
        : json({
            id: 'I-ABC1234567',
            status: 'CANCELLED',
            custom_id: 'user-1|premium|month',
            billing_info: {},
          }),
    );
    const synced = await handlePayPalEvent(
      { event_type: 'BILLING.SUBSCRIPTION.CANCELLED', resource: { id: 'I-ABC1234567' } },
      fetcher as unknown as typeof fetch,
    );
    expect(synced).toBe(1);
    expect(mocks.paypalUpsert.mock.calls[0]?.[0].update).toMatchObject({
      status: 'CANCELLED',
      nextBillingAt: new Date('2026-12-20T00:00:00Z'),
    });
  });

  it('pagamento incassato (PAYMENT.SALE.COMPLETED) usa billing_agreement_id; id strani ignorati', async () => {
    const fetcher = vi.fn(async (url: RequestInfo | URL, _init?: RequestInit) =>
      String(url).endsWith('/oauth2/token')
        ? token()
        : json({ id: 'I-ABC1234567', status: 'ACTIVE', custom_id: 'user-1|premium|month' }),
    );
    expect(
      await handlePayPalEvent(
        {
          event_type: 'PAYMENT.SALE.COMPLETED',
          resource: { billing_agreement_id: 'I-ABC1234567' },
        },
        fetcher as unknown as typeof fetch,
      ),
    ).toBe(1);
    expect(
      await handlePayPalEvent(
        { event_type: 'BILLING.SUBSCRIPTION.ACTIVATED', resource: { id: '../../x' } },
        fetcher as unknown as typeof fetch,
      ),
    ).toBe(0);
  });
});

describe('route dei webhook', () => {
  it('Stripe: 503 senza segreto, 400 con firma sbagliata, 200 con firma giusta', async () => {
    const { POST } = await import('@/app/api/subscriptions/stripe/webhook/route');
    const body = JSON.stringify({ id: 'evt_1', type: 'product.created', data: { object: {} } });
    const request = (signature: string) =>
      new Request('https://solco.test/api/subscriptions/stripe/webhook', {
        method: 'POST',
        headers: { 'stripe-signature': signature, 'content-type': 'application/json' },
        body,
      });
    expect((await POST(request('t=1,v1=x'))).status).toBe(503);
    vi.stubEnv('STRIPE_WEBHOOK_SECRET', 'whsec_test');
    expect((await POST(request('t=1,v1=x'))).status).toBe(400);
    const t = Math.floor(Date.now() / 1000);
    const v1 = createHmac('sha256', 'whsec_test').update(`${t}.${body}`).digest('hex');
    const ok = await POST(request(`t=${t},v1=${v1}`));
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({ received: true, synced: 0 });
  });

  it('PayPal: 503 senza PAYPAL_WEBHOOK_ID, 400 senza intestazioni firmate', async () => {
    const { POST } = await import('@/app/api/subscriptions/paypal/webhook/route');
    const request = () =>
      new Request('https://solco.test/api/subscriptions/paypal/webhook', {
        method: 'POST',
        body: JSON.stringify({ event_type: 'BILLING.SUBSCRIPTION.ACTIVATED', resource: {} }),
      });
    vi.stubEnv('PAYPAL_WEBHOOK_ID', '');
    expect((await POST(request())).status).toBe(503);
    vi.stubEnv('PAYPAL_WEBHOOK_ID', 'WH-123');
    expect((await POST(request())).status).toBe(400);
  });
});
