// @polsia:user-owned — abbonamenti con PayPal Subscriptions sull'account PayPal Business del
// titolare (PAYPAL_CLIENT_ID / PAYPAL_CLIENT_SECRET, PAYPAL_ENV=live|sandbox).
// Prodotto e piani PayPal vengono creati alla prima richiesta dai prezzi del listino Solco.
// Lo stato arriva dalla conferma al ritorno, dal webhook verificato da PayPal
// (/api/subscriptions/paypal/webhook, PAYPAL_WEBHOOK_ID) e da una riverifica oraria: il webhook è
// solo un innesco, si rilegge sempre l'abbonamento da PayPal.
import 'server-only';
import { createHash } from 'node:crypto';
import { planPrice } from '@/lib/business/stripe-subscriptions.server';
import type { BillingPeriod, PaidPlanId } from '@/lib/contracts/subscriptions';
import { prisma } from '@/lib/db';

const RECHECK_MS = 60 * 60 * 1000;
const PRODUCT_KEY = 'product:solco';

export class PayPalSubscriptionError extends Error {
  constructor(
    readonly code:
      | 'not_configured'
      | 'paypal_error'
      | 'not_found'
      | 'account_mismatch'
      | 'incomplete',
    message: string,
  ) {
    super(message);
    this.name = 'PayPalSubscriptionError';
  }
}

type FetchLike = typeof fetch;
type PayPalObject = Record<string, unknown>;

function credentials() {
  return {
    id: process.env.PAYPAL_CLIENT_ID?.trim() ?? '',
    secret: process.env.PAYPAL_CLIENT_SECRET?.trim() ?? '',
  };
}

export function paypalEnabled() {
  const { id, secret } = credentials();
  return id.length > 10 && secret.length > 10;
}

export function paypalApiBase() {
  return process.env.PAYPAL_ENV?.trim() === 'sandbox'
    ? 'https://api-m.sandbox.paypal.com'
    : 'https://api-m.paypal.com';
}

let cachedToken: { value: string; expires: number } | null = null;

async function accessToken(fetcher: FetchLike) {
  if (cachedToken && cachedToken.expires > Date.now() + 60_000) return cachedToken.value;
  const { id, secret } = credentials();
  if (!paypalEnabled()) {
    throw new PayPalSubscriptionError('not_configured', 'PayPal non è ancora configurato.');
  }
  let response: Response;
  try {
    response = await fetcher(`${paypalApiBase()}/v1/oauth2/token`, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${Buffer.from(`${id}:${secret}`).toString('base64')}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: 'grant_type=client_credentials',
      cache: 'no-store',
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    throw new PayPalSubscriptionError('paypal_error', 'PayPal non ha risposto. Riprova.');
  }
  const body = (await response.json().catch(() => ({}))) as PayPalObject;
  if (!response.ok || typeof body.access_token !== 'string') {
    throw new PayPalSubscriptionError('paypal_error', 'Credenziali PayPal non valide.');
  }
  const ttl = typeof body.expires_in === 'number' ? body.expires_in * 1000 : 5 * 60_000;
  cachedToken = { value: body.access_token, expires: Date.now() + ttl };
  return cachedToken.value;
}

export function resetPayPalTokenCache() {
  cachedToken = null;
}

async function paypalRequest(
  method: 'GET' | 'POST',
  path: string,
  body: unknown,
  fetcher: FetchLike,
  /** PayPal-Request-Id: la stessa richiesta ripetuta non crea un secondo oggetto su PayPal. */
  requestId?: string,
): Promise<PayPalObject> {
  const token = await accessToken(fetcher);
  let response: Response;
  try {
    response = await fetcher(`${paypalApiBase()}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
        ...(method === 'POST' && requestId ? { 'PayPal-Request-Id': requestId } : {}),
      },
      body: method === 'POST' ? JSON.stringify(body ?? {}) : undefined,
      cache: 'no-store',
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    throw new PayPalSubscriptionError('paypal_error', 'PayPal non ha risposto. Riprova.');
  }
  const json = (await response.json().catch(() => ({}))) as PayPalObject;
  if (response.status === 404)
    throw new PayPalSubscriptionError('not_found', 'Non trovato su PayPal.');
  if (!response.ok)
    throw new PayPalSubscriptionError('paypal_error', 'PayPal ha rifiutato la richiesta.');
  return json;
}

async function ensureProduct(fetcher: FetchLike) {
  const existing = await prisma.payPalBillingPlan.findUnique({ where: { key: PRODUCT_KEY } });
  if (existing) return existing.paypalPlanId;
  const product = await paypalRequest(
    'POST',
    '/v1/catalogs/products',
    { name: 'Solco Premium', type: 'SERVICE', category: 'SOFTWARE' },
    fetcher,
    // Due richieste in parallelo alla prima attivazione: un solo prodotto su PayPal.
    'solco-product-v1',
  );
  const id = String(product.id ?? '');
  if (!id) throw new PayPalSubscriptionError('paypal_error', 'Prodotto PayPal non creato.');
  await prisma.payPalBillingPlan.upsert({
    where: { key: PRODUCT_KEY },
    create: { key: PRODUCT_KEY, paypalPlanId: id },
    update: {},
  });
  return id;
}

/** ID del piano PayPal per piano+periodo+prezzo; un cambio di prezzo crea un piano nuovo. */
export async function ensurePayPalPlan(
  planId: PaidPlanId,
  period: BillingPeriod,
  fetcher: FetchLike = fetch,
  trialDays = 0,
) {
  const price = planPrice(planId, period);
  const key = `${planId}:${period}:${price.amount}${trialDays > 0 ? `:trial${trialDays}` : ''}`;
  const regular = {
    frequency: { interval_unit: period === 'month' ? 'MONTH' : 'YEAR', interval_count: 1 },
    tenure_type: 'REGULAR',
    sequence: trialDays > 0 ? 2 : 1,
    total_cycles: 0,
    pricing_scheme: {
      fixed_price: { value: (price.amount / 100).toFixed(2), currency_code: 'EUR' },
    },
  };
  // Free trial cycle (no pricing_scheme = free) before the regular cycle.
  const trial = {
    frequency: { interval_unit: 'DAY', interval_count: trialDays },
    tenure_type: 'TRIAL',
    sequence: 1,
    total_cycles: 1,
  };
  const existing = await prisma.payPalBillingPlan.findUnique({ where: { key } });
  if (existing) return existing.paypalPlanId;
  const productId = await ensureProduct(fetcher);
  const plan = await paypalRequest(
    'POST',
    '/v1/billing/plans',
    {
      product_id: productId,
      name: `Solco ${price.name} (${period === 'month' ? 'mensile' : 'annuale'})${trialDays > 0 ? ` · prova ${trialDays} giorni` : ''}`,
      status: 'ACTIVE',
      billing_cycles: trialDays > 0 ? [trial, regular] : [regular],
      payment_preferences: { auto_bill_outstanding: true, payment_failure_threshold: 3 },
    },
    fetcher,
    `solco-plan-${key}`,
  );
  const id = String(plan.id ?? '');
  if (!id) throw new PayPalSubscriptionError('paypal_error', 'Piano PayPal non creato.');
  await prisma.payPalBillingPlan.upsert({
    where: { key },
    create: { key, paypalPlanId: id },
    update: {},
  });
  return id;
}

export async function createPayPalSubscription(
  input: {
    userId: string;
    planId: PaidPlanId;
    period: BillingPeriod;
    appUrl: string;
    trialDays?: number;
  },
  fetcher: FetchLike = fetch,
  now = new Date(),
) {
  const paypalPlanId = await ensurePayPalPlan(
    input.planId,
    input.period,
    fetcher,
    input.trialDays ?? 0,
  );
  const minute = Math.floor(now.getTime() / 60_000);
  const requestId = `solco-sub-${createHash('sha256')
    .update([input.userId, input.planId, input.period, input.trialDays ?? 0, minute].join('|'))
    .digest('hex')
    .slice(0, 40)}`;
  const subscription = await paypalRequest(
    'POST',
    '/v1/billing/subscriptions',
    {
      plan_id: paypalPlanId,
      custom_id: `${input.userId}|${input.planId}|${input.period}`,
      application_context: {
        brand_name: 'Solco',
        locale: 'it-IT',
        shipping_preference: 'NO_SHIPPING',
        user_action: 'SUBSCRIBE_NOW',
        return_url: `${input.appUrl}/piani/paypal`,
        cancel_url: `${input.appUrl}/piani`,
      },
    },
    fetcher,
    requestId,
  );
  const links = Array.isArray(subscription.links) ? (subscription.links as PayPalObject[]) : [];
  const approve = links.find((link) => link.rel === 'approve')?.href;
  if (typeof approve !== 'string' || !approve.startsWith('https://')) {
    throw new PayPalSubscriptionError(
      'paypal_error',
      'PayPal non ha restituito il link di pagamento.',
    );
  }
  return approve;
}

function parseCustomId(value: unknown) {
  const [userId, planId, period] = String(value ?? '').split('|');
  return { userId, planId, period };
}

/** PayPal reports the last captured payment; a positive amount means money was charged. */
export function paypalPaymentVerified(sub: PayPalObject) {
  const last = (sub.billing_info as PayPalObject | undefined)?.last_payment as
    | PayPalObject
    | undefined;
  const value = Number((last?.amount as PayPalObject | undefined)?.value ?? 0);
  return sub.status === 'ACTIVE' && Number.isFinite(value) && value > 0;
}

async function markPayPalFirstPayment(rowId: string) {
  await prisma.payPalSubscription.updateMany({
    where: { id: rowId, firstPaidAt: null },
    data: { firstPaidAt: new Date() },
  });
}

function nextBilling(sub: PayPalObject) {
  const time = (sub.billing_info as PayPalObject | undefined)?.next_billing_time;
  const date = typeof time === 'string' ? new Date(time) : null;
  return date && !Number.isNaN(date.valueOf()) ? date : null;
}

/** Conferma l'abbonamento approvato su PayPal e lo salva per l'utente che lo ha avviato. */
export async function confirmPayPalSubscription(
  userId: string,
  subscriptionId: string,
  fetcher: FetchLike = fetch,
) {
  const sub = await paypalRequest(
    'GET',
    `/v1/billing/subscriptions/${encodeURIComponent(subscriptionId)}`,
    null,
    fetcher,
  );
  const meta = parseCustomId(sub.custom_id);
  if (meta.userId !== userId || !meta.planId || !meta.period) {
    throw new PayPalSubscriptionError(
      'account_mismatch',
      'L’abbonamento appartiene a un altro account.',
    );
  }
  const status = String(sub.status ?? 'APPROVAL_PENDING');
  if (status === 'APPROVAL_PENDING') {
    throw new PayPalSubscriptionError(
      'incomplete',
      'L’abbonamento non è stato approvato su PayPal.',
    );
  }
  const row = await storePayPalSubscription(subscriptionId, sub, userId, {
    planId: meta.planId,
    period: meta.period,
  });
  return prisma.payPalSubscription.findUniqueOrThrow({ where: { id: row.id } });
}

/**
 * Salva lo stato letto da PayPal. Dopo una disdetta PayPal non indica più il prossimo addebito:
 * si conserva quello già salvato, che è la fine del periodo pagato (accesso fino a lì).
 */
async function storePayPalSubscription(
  subscriptionId: string,
  sub: PayPalObject,
  userId: string,
  meta: { planId: string; period: string },
  now = new Date(),
) {
  const status = String(sub.status ?? 'APPROVAL_PENDING');
  const next = nextBilling(sub);
  const existing = await prisma.payPalSubscription.findUnique({
    where: { paypalSubscriptionId: subscriptionId },
    select: { nextBillingAt: true },
  });
  const nextBillingAt = next ?? (status === 'CANCELLED' ? (existing?.nextBillingAt ?? null) : null);
  const row = await prisma.payPalSubscription.upsert({
    where: { paypalSubscriptionId: subscriptionId },
    create: {
      userId,
      planId: meta.planId,
      period: meta.period,
      paypalSubscriptionId: subscriptionId,
      status,
      nextBillingAt,
      checkedAt: now,
    },
    update: { status, nextBillingAt, checkedAt: now },
  });
  if (paypalPaymentVerified(sub) && !row.firstPaidAt) await markPayPalFirstPayment(row.id);
  return row;
}

/**
 * Rilegge un abbonamento da PayPal e lo salva (crea la riga se l'utente non è tornato sul sito).
 * L'utente viene dal custom_id scritto dal NOSTRO checkout. Ritorna false se non è di Solco.
 */
export async function syncPayPalSubscription(subscriptionId: string, fetcher: FetchLike = fetch) {
  const sub = await paypalRequest(
    'GET',
    `/v1/billing/subscriptions/${encodeURIComponent(subscriptionId)}`,
    null,
    fetcher,
  );
  const meta = parseCustomId(sub.custom_id);
  if (!meta.userId || !meta.planId || !meta.period) return false;
  if (String(sub.status ?? '') === 'APPROVAL_PENDING') return false;
  await storePayPalSubscription(subscriptionId, sub, meta.userId, {
    planId: meta.planId,
    period: meta.period,
  });
  return true;
}

export function paypalWebhookId() {
  return process.env.PAYPAL_WEBHOOK_ID?.trim() ?? '';
}

/** Intestazioni che PayPal firma su ogni webhook. */
const PAYPAL_SIGNATURE_HEADERS = {
  auth_algo: 'paypal-auth-algo',
  cert_url: 'paypal-cert-url',
  transmission_id: 'paypal-transmission-id',
  transmission_sig: 'paypal-transmission-sig',
  transmission_time: 'paypal-transmission-time',
} as const;

/**
 * Verifica un webhook con l'API di PayPal (verify-webhook-signature): firma, certificato e
 * webhook_id dell'endpoint. Solo verification_status SUCCESS è valido.
 */
export async function verifyPayPalWebhook(
  headers: Headers,
  event: unknown,
  fetcher: FetchLike = fetch,
) {
  const webhookId = paypalWebhookId();
  if (!webhookId) return false;
  const fields: Record<string, string> = {};
  for (const [field, header] of Object.entries(PAYPAL_SIGNATURE_HEADERS)) {
    const value = headers.get(header);
    if (!value) return false;
    fields[field] = value;
  }
  // Il certificato deve venire da PayPal (lo controlla anche PayPal; qui si scarta subito il resto).
  try {
    const host = new URL(fields.cert_url ?? '').hostname;
    if (!/(^|\.)paypal\.com$/.test(host)) return false;
  } catch {
    return false;
  }
  const result = await paypalRequest(
    'POST',
    '/v1/notifications/verify-webhook-signature',
    { ...fields, webhook_id: webhookId, webhook_event: event },
    fetcher,
  );
  return result.verification_status === 'SUCCESS';
}

/**
 * Applica un evento PayPal GIÀ VERIFICATO: prende l'id dell'abbonamento e rilegge da PayPal.
 * Ritorna 1 se ha sincronizzato un abbonamento Solco, 0 se l'evento non è pertinente.
 */
export async function handlePayPalEvent(event: PayPalObject, fetcher: FetchLike = fetch) {
  const type = String(event.event_type ?? '');
  const resource = (event.resource ?? {}) as PayPalObject;
  let subscriptionId: string | null = null;
  if (type.startsWith('BILLING.SUBSCRIPTION.')) subscriptionId = String(resource.id ?? '') || null;
  else if (type.startsWith('PAYMENT.SALE.')) {
    subscriptionId = String(resource.billing_agreement_id ?? '') || null;
  }
  if (!subscriptionId || !/^I-[A-Z0-9]{6,40}$/.test(subscriptionId)) return 0;
  return (await syncPayPalSubscription(subscriptionId, fetcher)) ? 1 : 0;
}

/**
 * Stati PayPal che POSSONO dare accesso; le regole di tempo sono in isPayPalSubscriptionActive.
 * Condivisi col conteggio admin dei Pro.
 */
export const PAYPAL_ACCESS_STATUSES: ReadonlySet<string> = new Set([
  'ACTIVE',
  'APPROVED',
  'CANCELLED',
]);
/** APPROVED (approvato, primo pagamento non ancora incassato) vale al massimo un giorno. */
export const PAYPAL_APPROVED_GRACE_MS = 24 * 60 * 60 * 1000;
/**
 * ACTIVE ma con il prossimo addebito passato da più di così: rinnovo non incassato (PayPal ritenta)
 * o stato non più verificabile. L'accesso finisce invece di restare aperto per sempre.
 */
export const PAYPAL_RENEWAL_GRACE_MS = 7 * 24 * 60 * 60 * 1000;
/** Come per Stripe, decide l'ULTIMO abbonamento PayPal creato dall'utente. */
export const LATEST_PAYPAL_SUBSCRIPTION_ORDER = Object.freeze({ createdAt: 'desc' } as const);

export function isPayPalSubscriptionActive(
  row: { status: string; nextBillingAt?: Date | null; createdAt?: Date } | null,
  now = new Date(),
) {
  if (!row) return false;
  const nowMs = now.getTime();
  switch (row.status) {
    case 'ACTIVE':
      return !row.nextBillingAt || row.nextBillingAt.getTime() + PAYPAL_RENEWAL_GRACE_MS > nowMs;
    case 'APPROVED':
      return !!row.createdAt && row.createdAt.getTime() + PAYPAL_APPROVED_GRACE_MS > nowMs;
    case 'CANCELLED':
      // Disdetto: accesso fino alla fine del periodo già pagato, come promesso nella pagina Piani.
      return !!row.nextBillingAt && row.nextBillingAt.getTime() > nowMs;
    default:
      return false; // SUSPENDED (pagamenti falliti), EXPIRED, APPROVAL_PENDING
  }
}

export async function getUserPayPalSubscription(
  userId: string,
  now = new Date(),
  fetcher: FetchLike = fetch,
) {
  const row = await prisma.payPalSubscription.findFirst({
    where: { userId },
    orderBy: LATEST_PAYPAL_SUBSCRIPTION_ORDER,
  });
  if (!row || !paypalEnabled()) return row;
  if (now.getTime() - row.checkedAt.getTime() <= RECHECK_MS) return row;
  try {
    const sub = await paypalRequest(
      'GET',
      `/v1/billing/subscriptions/${encodeURIComponent(row.paypalSubscriptionId)}`,
      null,
      fetcher,
    );
    await storePayPalSubscription(
      row.paypalSubscriptionId,
      { ...sub, status: sub.status ?? row.status },
      row.userId,
      { planId: row.planId, period: row.period },
      now,
    );
    return await prisma.payPalSubscription.findUniqueOrThrow({ where: { id: row.id } });
  } catch {
    // PayPal non raggiungibile: si tiene lo stato salvato, ma isPayPalSubscriptionActive chiude
    // l'accesso se il prossimo addebito è passato da troppo. Prossimo tentativo fra 5 minuti.
    await prisma.payPalSubscription
      .updateMany({
        where: { id: row.id },
        data: { checkedAt: new Date(now.getTime() - RECHECK_MS + 5 * 60_000) },
      })
      .catch(() => undefined);
    return row;
  }
}
