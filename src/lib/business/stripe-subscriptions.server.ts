// @polsia:user-owned — abbonamenti con Stripe Checkout sull'account Stripe del titolare
// (chiave STRIPE_SECRET_KEY). Lo stato si legge da Stripe alla conferma del checkout, a ogni evento
// del webhook firmato (/api/subscriptions/stripe/webhook, STRIPE_WEBHOOK_SECRET) e con una
// riverifica periodica. Il webhook è solo un innesco: si rilegge sempre l'abbonamento da Stripe.
import 'server-only';
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { isPhoneAccountEmail } from '@/lib/business/phone-auth';
import { getSolcoProPricing } from '@/lib/business/solco-pro-pricing';
import type { BillingPeriod, PaidPlanId } from '@/lib/contracts/subscriptions';
import { prisma } from '@/lib/db';

const STRIPE_API = 'https://api.stripe.com/v1';
const RECHECK_MS = 60 * 60 * 1000;
/** Abbonamento scaduto (o verifica fallita): al massimo una chiamata a Stripe ogni 5 minuti. */
const EXPIRED_RECHECK_MS = 5 * 60 * 1000;
/**
 * Stati Stripe che danno accesso finché il periodo pagato non è finito ('past_due' = rinnovo non
 * riuscito, Stripe sta ritentando). Condivisi col conteggio admin dei Pro.
 */
export const STRIPE_ACCESS_STATUSES: ReadonlySet<string> = new Set([
  'active',
  'trialing',
  'past_due',
]);
/**
 * L'abbonamento che decide l'accesso è l'ULTIMO creato dall'utente, anche se non è attivo: le righe
 * più vecchie non vengono più riverificate e possono restare "active" nel database.
 */
export const LATEST_STRIPE_SUBSCRIPTION_ORDER = Object.freeze({ createdAt: 'desc' } as const);
/**
 * Rinnovo non pagato ('past_due'): Stripe ha già spostato la fine del periodo in avanti e ritenta
 * per settimane. L'accesso resta solo per questi giorni dall'inizio del nuovo periodo.
 */
export const PAST_DUE_GRACE_MS = 7 * 24 * 60 * 60 * 1000;

export class StripeSubscriptionError extends Error {
  constructor(
    readonly code:
      | 'not_configured'
      | 'stripe_error'
      | 'not_found'
      | 'account_mismatch'
      | 'incomplete',
    message: string,
    /** Stripe's own error code (e.g. "account_invalid"); never contains secrets. */
    readonly stripeCode: string | null = null,
  ) {
    super(message);
    this.name = 'StripeSubscriptionError';
  }
}

type FetchLike = typeof fetch;
type StripeObject = Record<string, unknown>;

export function stripeSecretKey() {
  return process.env.STRIPE_SECRET_KEY?.trim() ?? '';
}

export function subscriptionsEnabled() {
  return /^(sk|rk)_(live|test)_/.test(stripeSecretKey());
}

/** Prezzo in centesimi del piano richiesto, dal listino Solco (unica fonte dei prezzi). */
export function planPrice(planId: PaidPlanId, period: BillingPeriod) {
  const plan = getSolcoProPricing().plans.find((item) => item.id === planId);
  if (!plan) throw new StripeSubscriptionError('not_found', 'Piano non trovato.');
  const amount = period === 'month' ? plan.monthlyEuroCents : plan.annualEuroCents;
  if (amount <= 0) throw new StripeSubscriptionError('not_found', 'Piano non a pagamento.');
  return { name: plan.name, amount };
}

function form(params: Record<string, string>) {
  return new URLSearchParams(params).toString();
}

async function stripeRequest(
  method: 'GET' | 'POST',
  path: string,
  params: Record<string, string> = {},
  fetcher: FetchLike = fetch,
  /** Chiave di idempotenza (solo POST): la stessa richiesta ripetuta non crea un secondo oggetto. */
  idempotencyKey?: string,
): Promise<StripeObject> {
  const key = stripeSecretKey();
  if (!subscriptionsEnabled()) {
    throw new StripeSubscriptionError('not_configured', 'Pagamenti non ancora configurati.');
  }
  const query = method === 'GET' && Object.keys(params).length ? `?${form(params)}` : '';
  let response: Response;
  try {
    response = await fetcher(`${STRIPE_API}${path}${query}`, {
      method,
      headers: {
        Authorization: `Bearer ${key}`,
        'Content-Type': 'application/x-www-form-urlencoded',
        'Stripe-Version': '2025-03-31.basil',
        ...(method === 'POST' && idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}),
      },
      body: method === 'POST' ? form(params) : undefined,
      cache: 'no-store',
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    throw new StripeSubscriptionError('stripe_error', 'Stripe non ha risposto. Riprova.');
  }
  const body = (await response.json().catch(() => ({}))) as StripeObject;
  if (!response.ok) {
    const error = (body.error ?? {}) as StripeObject;
    const stripeCode = String(error.code ?? error.type ?? `http_${response.status}`).slice(0, 80);
    // biome-ignore lint/suspicious/noConsole: server log of Stripe's error code (no secrets).
    console.error('[stripe] request failed', {
      path,
      status: response.status,
      code: stripeCode,
      message: typeof error.message === 'string' ? error.message.slice(0, 300) : null,
    });
    if (response.status === 404)
      throw new StripeSubscriptionError('not_found', 'Non trovato su Stripe.', stripeCode);
    throw new StripeSubscriptionError(
      'stripe_error',
      'Stripe ha rifiutato la richiesta.',
      stripeCode,
    );
  }
  return body;
}

export async function createSubscriptionCheckout(
  input: {
    userId: string;
    email: string;
    planId: PaidPlanId;
    period: BillingPeriod;
    appUrl: string;
    customerId?: string | null;
    /** Giorni di prova gratuita (0 = nessuna prova). */
    trialDays?: number;
  },
  fetcher: FetchLike = fetch,
  now = new Date(),
) {
  const price = planPrice(input.planId, input.period);
  const params: Record<string, string> = {
    mode: 'subscription',
    client_reference_id: input.userId,
    success_url: `${input.appUrl}/piani/grazie?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${input.appUrl}/piani`,
    allow_promotion_codes: 'true',
    locale: 'it',
    'line_items[0][quantity]': '1',
    'line_items[0][price_data][currency]': 'eur',
    'line_items[0][price_data][unit_amount]': String(price.amount),
    'line_items[0][price_data][recurring][interval]': input.period,
    'line_items[0][price_data][product_data][name]': `Solco ${price.name}`,
    // Required by Stripe Managed Payments; default = electronically supplied services.
    'line_items[0][price_data][product_data][tax_code]':
      process.env.STRIPE_TAX_CODE?.trim() || 'txcd_10000000',
    'metadata[userId]': input.userId,
    'metadata[planId]': input.planId,
    'metadata[period]': input.period,
    'subscription_data[metadata][userId]': input.userId,
    'subscription_data[metadata][planId]': input.planId,
    'subscription_data[metadata][period]': input.period,
    // The card (or PayPal) is collected now; the first charge happens after the trial.
    ...(input.trialDays && input.trialDays > 0
      ? {
          'subscription_data[trial_period_days]': String(input.trialDays),
          payment_method_collection: 'always',
        }
      : {}),
  };
  // No payment_method_types: Stripe shows every method enabled in the Dashboard
  // (cards, PayPal, Apple Pay, Google Pay…).
  if (input.customerId) params.customer = input.customerId;
  // Account col telefono: l'email è provvisoria (.invalid); Stripe chiede quella vera.
  else if (!isPhoneAccountEmail(input.email)) params.customer_email = input.email;
  const session = await stripeRequest(
    'POST',
    '/checkout/sessions',
    params,
    fetcher,
    checkoutIdempotencyKey(input, now),
  );
  if (typeof session.url !== 'string') {
    throw new StripeSubscriptionError('stripe_error', 'Stripe non ha restituito il checkout.');
  }
  return session.url;
}

/**
 * Doppio clic o richiesta ripetuta nello stesso minuto, con gli stessi dati: Stripe restituisce lo
 * STESSO checkout invece di crearne un altro.
 */
export function checkoutIdempotencyKey(
  input: {
    userId: string;
    planId: string;
    period: string;
    customerId?: string | null;
    trialDays?: number;
  },
  now = new Date(),
) {
  const minute = Math.floor(now.getTime() / 60_000);
  const parts = [
    input.userId,
    input.planId,
    input.period,
    input.customerId ?? '',
    input.trialDays ?? 0,
    minute,
  ];
  return `solco-checkout-${createHash('sha256').update(parts.join('|')).digest('hex').slice(0, 40)}`;
}

function toDate(seconds: unknown) {
  return typeof seconds === 'number' ? new Date(seconds * 1000) : null;
}

function readSubscription(sub: StripeObject) {
  const metadata = (sub.metadata ?? {}) as Record<string, string>;
  const item = ((sub.items as StripeObject | undefined)?.data as StripeObject[] | undefined)?.[0];
  return {
    id: String(sub.id ?? ''),
    customerId:
      typeof sub.customer === 'string'
        ? sub.customer
        : String((sub.customer as StripeObject)?.id ?? ''),
    status: String(sub.status ?? 'incomplete'),
    // Newer API versions moved current_period_end onto subscription items.
    currentPeriodEnd: toDate(sub.current_period_end ?? item?.current_period_end),
    cancelAtPeriodEnd: sub.cancel_at_period_end === true,
    userId: metadata.userId ?? null,
    planId: metadata.planId ?? null,
    period: metadata.period ?? null,
  };
}

/** Conferma un checkout completato e salva l'abbonamento per l'utente che lo ha avviato. */
export async function confirmSubscriptionCheckout(
  userId: string,
  sessionId: string,
  fetcher: FetchLike = fetch,
) {
  const session = await stripeRequest(
    'GET',
    `/checkout/sessions/${encodeURIComponent(sessionId)}`,
    { 'expand[]': 'subscription' },
    fetcher,
  );
  if (session.client_reference_id !== userId) {
    throw new StripeSubscriptionError(
      'account_mismatch',
      'Il pagamento appartiene a un altro account.',
    );
  }
  if (
    session.status !== 'complete' ||
    typeof session.subscription !== 'object' ||
    !session.subscription
  ) {
    throw new StripeSubscriptionError('incomplete', 'Il pagamento non risulta completato.');
  }
  const sub = readSubscription(session.subscription as StripeObject);
  // A valid payment: Stripe marks the session paid and something was actually charged.
  const paid =
    session.payment_status === 'paid' &&
    typeof session.amount_total === 'number' &&
    session.amount_total > 0;
  if (!sub.id || sub.userId !== userId || !sub.planId || !sub.period) {
    throw new StripeSubscriptionError(
      'account_mismatch',
      'Abbonamento non associato a questo account.',
    );
  }
  const row = await prisma.solcoSubscription.upsert({
    where: { stripeSubscriptionId: sub.id },
    create: {
      userId,
      planId: sub.planId,
      period: sub.period,
      stripeCustomerId: sub.customerId,
      stripeSubscriptionId: sub.id,
      status: sub.status,
      currentPeriodEnd: sub.currentPeriodEnd,
      cancelAtPeriodEnd: sub.cancelAtPeriodEnd,
    },
    update: {
      status: sub.status,
      currentPeriodEnd: sub.currentPeriodEnd,
      cancelAtPeriodEnd: sub.cancelAtPeriodEnd,
      checkedAt: new Date(),
    },
  });
  if (paid && !row.firstPaidAt) await markFirstPayment(row.id);
  return prisma.solcoSubscription.findUniqueOrThrow({ where: { id: row.id } });
}

async function markFirstPayment(rowId: string) {
  await prisma.solcoSubscription.updateMany({
    where: { id: rowId, firstPaidAt: null },
    data: { firstPaidAt: new Date() },
  });
}

/** Inizio stimato del periodo in corso (fine periodo meno un mese o un anno). */
function periodStart(end: Date, period: string | undefined) {
  const start = new Date(end);
  if (period === 'year') start.setUTCFullYear(start.getUTCFullYear() - 1);
  else start.setUTCMonth(start.getUTCMonth() - 1);
  return start;
}

export function isSubscriptionActive(
  row: { status: string; currentPeriodEnd: Date | null; period?: string } | null,
  now = new Date(),
) {
  if (!row || !STRIPE_ACCESS_STATUSES.has(row.status)) return false;
  if (row.currentPeriodEnd && row.currentPeriodEnd.getTime() <= now.getTime()) return false;
  if (row.status === 'past_due' && row.currentPeriodEnd) {
    // Rinnovo fallito: niente periodo intero gratis mentre Stripe ritenta.
    const start = periodStart(row.currentPeriodEnd, row.period);
    return now.getTime() < start.getTime() + PAST_DUE_GRACE_MS;
  }
  return true;
}

/**
 * Serve una nuova verifica su Stripe? Ogni ora; per un abbonamento scaduto subito dopo la
 * scadenza (rinnovo) e poi al massimo ogni pochi minuti, non a ogni richiesta.
 * `checkedAt` è l'ultimo tentativo di sincronizzazione.
 */
export function needsStripeRecheck(
  row: { checkedAt: Date; currentPeriodEnd: Date | null },
  now = new Date(),
) {
  const checkedAt = row.checkedAt.getTime();
  const sinceCheck = now.getTime() - checkedAt;
  if (sinceCheck > RECHECK_MS) return true;
  const periodEnd = row.currentPeriodEnd?.getTime();
  if (periodEnd === undefined || periodEnd > now.getTime()) return false;
  return checkedAt <= periodEnd || sinceCheck > EXPIRED_RECHECK_MS;
}

/** Ultimo abbonamento dell'utente; riverifica con Stripe se scaduto o non controllato da un'ora. */
export async function getUserSubscription(
  userId: string,
  now = new Date(),
  fetcher: FetchLike = fetch,
) {
  const row = await prisma.solcoSubscription.findFirst({
    where: { userId },
    orderBy: LATEST_STRIPE_SUBSCRIPTION_ORDER,
  });
  if (!row || !subscriptionsEnabled()) return row;
  if (!needsStripeRecheck(row, now)) return row;
  try {
    const raw = await stripeRequest(
      'GET',
      `/subscriptions/${encodeURIComponent(row.stripeSubscriptionId)}`,
      { 'expand[]': 'latest_invoice' },
      fetcher,
    );
    const sub = readSubscription(raw);
    const invoice = raw.latest_invoice as StripeObject | undefined;
    if (
      !row.firstPaidAt &&
      invoice &&
      invoice.status === 'paid' &&
      typeof invoice.amount_paid === 'number' &&
      invoice.amount_paid > 0
    ) {
      await markFirstPayment(row.id);
    }
    return await prisma.solcoSubscription.update({
      where: { id: row.id },
      data: {
        status: sub.status,
        currentPeriodEnd: sub.currentPeriodEnd,
        cancelAtPeriodEnd: sub.cancelAtPeriodEnd,
        checkedAt: now,
      },
    });
  } catch {
    // Stripe unreachable: keep the stored state rather than locking the user out, but record
    // the attempt so the next call to Stripe waits EXPIRED_RECHECK_MS instead of every request.
    const expired =
      row.currentPeriodEnd !== null && row.currentPeriodEnd.getTime() <= now.getTime();
    const attemptedAt = expired ? now : new Date(now.getTime() - RECHECK_MS + EXPIRED_RECHECK_MS);
    await prisma.solcoSubscription
      .updateMany({ where: { id: row.id }, data: { checkedAt: attemptedAt } })
      .catch(() => undefined);
    return row;
  }
}

/**
 * Rilegge un abbonamento da Stripe e lo salva (crea la riga se manca: pagamento riuscito ma
 * l'utente non è tornato sul sito). L'utente viene dai metadati scritti dal NOSTRO checkout;
 * `expectedUserId` (client_reference_id del checkout) deve coincidere. Idempotente: lo stesso
 * evento ricevuto due volte scrive lo stesso stato. Ritorna false se l'abbonamento non è di Solco.
 */
export async function syncStripeSubscription(
  subscriptionId: string,
  expectedUserId: string | null = null,
  fetcher: FetchLike = fetch,
  now = new Date(),
) {
  const raw = await stripeRequest(
    'GET',
    `/subscriptions/${encodeURIComponent(subscriptionId)}`,
    { 'expand[]': 'latest_invoice' },
    fetcher,
  );
  const sub = readSubscription(raw);
  if (!sub.id || !sub.userId || !sub.planId || !sub.period) return false;
  if (expectedUserId && expectedUserId !== sub.userId) return false;
  const row = await prisma.solcoSubscription.upsert({
    where: { stripeSubscriptionId: sub.id },
    create: {
      userId: sub.userId,
      planId: sub.planId,
      period: sub.period,
      stripeCustomerId: sub.customerId,
      stripeSubscriptionId: sub.id,
      status: sub.status,
      currentPeriodEnd: sub.currentPeriodEnd,
      cancelAtPeriodEnd: sub.cancelAtPeriodEnd,
      checkedAt: now,
    },
    update: {
      status: sub.status,
      currentPeriodEnd: sub.currentPeriodEnd,
      cancelAtPeriodEnd: sub.cancelAtPeriodEnd,
      checkedAt: now,
    },
  });
  const invoice = raw.latest_invoice as StripeObject | undefined;
  if (
    !row.firstPaidAt &&
    invoice &&
    invoice.status === 'paid' &&
    typeof invoice.amount_paid === 'number' &&
    invoice.amount_paid > 0
  ) {
    await markFirstPayment(row.id);
  }
  return true;
}

/** Tolleranza sull'ora della firma Stripe (contro il replay di eventi vecchi). */
export const STRIPE_WEBHOOK_TOLERANCE_S = 300;

/**
 * Verifica l'intestazione Stripe-Signature (t=…,v1=…) sul corpo GREZZO della richiesta: HMAC-SHA256
 * di `${t}.${corpo}` con il segreto dell'endpoint, confronto a tempo costante, ora entro 5 minuti.
 */
export function verifyStripeSignature(
  rawBody: string,
  header: string | null,
  secret: string,
  nowSeconds = Math.floor(Date.now() / 1000),
) {
  if (!header || !secret) return false;
  let timestamp = Number.NaN;
  const signatures: string[] = [];
  for (const part of header.split(',')) {
    const [key, value] = part.split('=', 2).map((item) => item?.trim() ?? '');
    if (key === 't') timestamp = Number(value);
    else if (key === 'v1' && value) signatures.push(value);
  }
  if (!Number.isFinite(timestamp) || signatures.length === 0) return false;
  if (Math.abs(nowSeconds - timestamp) > STRIPE_WEBHOOK_TOLERANCE_S) return false;
  const expected = Buffer.from(
    createHmac('sha256', secret).update(`${timestamp}.${rawBody}`).digest('hex'),
  );
  return signatures.some((signature) => {
    const given = Buffer.from(signature);
    return given.length === expected.length && timingSafeEqual(given, expected);
  });
}

export function stripeWebhookSecret() {
  return process.env.STRIPE_WEBHOOK_SECRET?.trim() ?? '';
}

function idOf(value: unknown) {
  if (typeof value === 'string' && value) return value;
  const id = (value as StripeObject | null | undefined)?.id;
  return typeof id === 'string' && id ? id : null;
}

/** L'abbonamento di una fattura (vecchie API: invoice.subscription; basil: invoice.parent). */
function invoiceSubscriptionId(invoice: StripeObject) {
  const parent = invoice.parent as StripeObject | undefined;
  const details = parent?.subscription_details as StripeObject | undefined;
  return idOf(invoice.subscription) ?? idOf(details?.subscription);
}

/** Eventi Stripe che il webhook gestisce (da selezionare nel Dashboard). */
export const STRIPE_WEBHOOK_EVENTS = [
  'checkout.session.completed',
  'customer.subscription.created',
  'customer.subscription.updated',
  'customer.subscription.deleted',
  'invoice.paid',
  'invoice.payment_failed',
  'charge.refunded',
  'charge.dispute.created',
] as const;

/**
 * Applica un evento Stripe GIÀ VERIFICATO: ne prende solo gli id e rilegge lo stato da Stripe.
 * Ritorna quanti abbonamenti ha sincronizzato (0 = evento non pertinente).
 */
export async function handleStripeEvent(event: StripeObject, fetcher: FetchLike = fetch) {
  const type = String(event.type ?? '');
  const object = ((event.data as StripeObject | undefined)?.object ?? {}) as StripeObject;
  switch (type) {
    case 'checkout.session.completed': {
      const subscriptionId = idOf(object.subscription);
      if (object.mode !== 'subscription' || !subscriptionId) return 0;
      const userId =
        typeof object.client_reference_id === 'string' ? object.client_reference_id : null;
      return (await syncStripeSubscription(subscriptionId, userId, fetcher)) ? 1 : 0;
    }
    case 'customer.subscription.created':
    case 'customer.subscription.updated':
    case 'customer.subscription.deleted': {
      const subscriptionId = idOf(object.id);
      if (!subscriptionId) return 0;
      return (await syncStripeSubscription(subscriptionId, null, fetcher)) ? 1 : 0;
    }
    case 'invoice.paid':
    case 'invoice.payment_failed': {
      const subscriptionId = invoiceSubscriptionId(object);
      if (!subscriptionId) return 0;
      return (await syncStripeSubscription(subscriptionId, null, fetcher)) ? 1 : 0;
    }
    case 'charge.refunded':
    case 'charge.dispute.created': {
      // Rimborso o contestazione: si riverificano gli abbonamenti di quel cliente (se l'abbonamento
      // è stato annullato insieme al rimborso, l'accesso finisce qui).
      const customerId = idOf(object.customer);
      if (!customerId) return 0;
      const rows = await prisma.solcoSubscription.findMany({
        where: { stripeCustomerId: customerId },
        select: { stripeSubscriptionId: true },
      });
      let synced = 0;
      for (const row of rows) {
        if (await syncStripeSubscription(row.stripeSubscriptionId, null, fetcher)) synced += 1;
      }
      return synced;
    }
    default:
      return 0;
  }
}

export async function hasActiveSubscription(userId: string, now = new Date()) {
  if (isSubscriptionActive(await getUserSubscription(userId, now), now)) return true;
  // PayPal subscriptions grant the same access (imported lazily to avoid a cycle).
  const paypal = await import('@/lib/business/paypal-subscriptions.server');
  return paypal.isPayPalSubscriptionActive(await paypal.getUserPayPalSubscription(userId, now));
}

export async function createBillingPortal(
  customerId: string,
  returnUrl: string,
  fetcher: FetchLike = fetch,
) {
  const portal = await stripeRequest(
    'POST',
    '/billing_portal/sessions',
    { customer: customerId, return_url: returnUrl, locale: 'it' },
    fetcher,
  );
  if (typeof portal.url !== 'string') {
    throw new StripeSubscriptionError('stripe_error', 'Portale di fatturazione non disponibile.');
  }
  return portal.url;
}
