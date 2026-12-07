// @polsia:user-owned — planner delle e-mail di offerta agli utenti registrati.
//
// Come funziona:
//  1. L'amministratore scrive l'offerta in /admin/email-offerte e la salva come bozza o la
//     programma per una data (ora italiana).
//  2. Ogni ora un lavoro di GitHub Actions (.github/workflows/cron-email-offerte.yml) chiama
//     /api/cron/offer-emails, che esegue processDueOfferEmails(): le campagne arrivate all'orario
//     fissano la lista dei destinatari (una riga OfferEmailDelivery per utente) e partono a
//     scaglioni. «Invia ora» nel pannello lancia lo stesso giro subito, senza aspettare l'ora.
//  3. Limiti: al massimo OFFER_EMAIL_DAILY_LIMIT e-mail di offerta per giorno italiano (100 se non
//     impostato, il tetto del piano gratuito di Resend) e PER_RUN_MAX per giro; quello che resta
//     parte ai giri successivi.
//
// Chi riceve: account con e-mail verificata e reale (non quella provvisoria degli account col
// telefono), non bloccati, non disiscritti, e del gruppo scelto (tutti / Free / Premium). Il
// gruppo si fissa all'orario di invio; la disiscrizione si ricontrolla prima di OGNI singolo invio.
// Ogni e-mail ha il link per disiscriversi (firmato HMAC con BETTER_AUTH_SECRET): senza il segreto
// il planner non invia nulla.
import 'server-only';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { activePremiumUserIds } from '@/lib/admin/signups.server';
import { checkSchedule, dateToRomeLocal, romeMidnight } from '@/lib/business/offer-emails';
import { isPhoneAccountEmail } from '@/lib/business/phone-auth';
import type {
  OfferAudience,
  OfferEmailCampaign,
  OfferEmailInput,
  OfferEmailOverview,
  OfferEmailStats,
  OfferIntent,
  OfferStatus,
} from '@/lib/contracts/offer-emails';
import { OfferAudienceSchema, OfferStatusSchema } from '@/lib/contracts/offer-emails';
import { prisma } from '@/lib/db';
import { sendEmail } from '@/lib/email/send';
import { offerEmail } from '@/lib/email/templates';
import { siteUrl } from '@/lib/site';

export const DEFAULT_DAILY_LIMIT = 100;
/** E-mail al massimo per giro (il giro dura al più ~4 minuti). */
export const PER_RUN_MAX = 150;
/** Pausa tra due invii: Resend accetta 2 richieste al secondo. */
export const SEND_GAP_MS = 600;
/** Un invio rimasto "in corso" oltre questo tempo (processo interrotto) si considera fallito. */
const STALE_SENDING_MS = 15 * 60 * 1000;
const DELIVERY_BATCH = 25;
const INSERT_CHUNK = 1000;

type Env = Record<string, string | undefined>;

export function dailyLimit(env: Env = process.env): number {
  const value = Number.parseInt(env.OFFER_EMAIL_DAILY_LIMIT?.trim() ?? '', 10);
  return Number.isFinite(value) && value >= 1 && value <= 100_000 ? value : DEFAULT_DAILY_LIMIT;
}

// ─── Disiscrizione ───

function unsubscribeSecret(env: Env = process.env): string | null {
  const secret = env.BETTER_AUTH_SECRET?.trim();
  return secret && secret.length >= 16 ? secret : null;
}

export function unsubscribeToken(userId: string, secret: string): string {
  return createHmac('sha256', `solco-offer-unsubscribe:${secret}`)
    .update(userId)
    .digest('base64url')
    .slice(0, 32);
}

export function verifyUnsubscribeToken(
  userId: string,
  token: string,
  env: Env = process.env,
): boolean {
  const secret = unsubscribeSecret(env);
  if (!secret || !userId || !token) return false;
  const expected = Buffer.from(unsubscribeToken(userId, secret));
  const given = Buffer.from(token);
  return expected.length === given.length && timingSafeEqual(expected, given);
}

export function unsubscribeUrl(userId: string, secret: string): string {
  const params = new URLSearchParams({ u: userId, t: unsubscribeToken(userId, secret) });
  return `${siteUrl}/disiscrizione?${params.toString()}`;
}

export async function setOfferSubscription(userId: string, subscribed: boolean): Promise<void> {
  if (subscribed) {
    await prisma.marketingEmailOptOut.deleteMany({ where: { userId } });
  } else {
    await prisma.marketingEmailOptOut.createMany({ data: [{ userId }], skipDuplicates: true });
  }
}

export async function isOfferSubscribed(userId: string): Promise<boolean> {
  const row = await prisma.marketingEmailOptOut.findUnique({ where: { userId } });
  return !row;
}

// ─── Destinatari ───

type Recipient = { id: string; email: string };

function notBannedWhere(now: Date) {
  return {
    OR: [{ banned: false }, { banned: null }, { banExpires: { lte: now } }],
  };
}

async function reachableUsers(now: Date): Promise<Recipient[]> {
  const [users, optOuts] = await Promise.all([
    prisma.user.findMany({
      where: { emailVerified: true, ...notBannedWhere(now) },
      select: { id: true, email: true },
    }),
    prisma.marketingEmailOptOut.findMany({ select: { userId: true } }),
  ]);
  const optedOut = new Set(optOuts.map((row) => row.userId));
  return users.filter(
    (user) => user.email.trim() && !isPhoneAccountEmail(user.email) && !optedOut.has(user.id),
  );
}

export function filterAudience(
  users: readonly Recipient[],
  audience: OfferAudience,
  premium: ReadonlySet<string>,
): Recipient[] {
  if (audience === 'all') return [...users];
  const wantPremium = audience === 'premium';
  return users.filter((user) => premium.has(user.id) === wantPremium);
}

async function recipientsFor(audience: OfferAudience, now: Date): Promise<Recipient[]> {
  const users = await reachableUsers(now);
  if (audience === 'all') return users;
  return filterAudience(users, audience, await activePremiumUserIds(now));
}

// ─── Lettura ───

type CampaignRow = Awaited<ReturnType<typeof prisma.offerEmailCampaign.findFirstOrThrow>>;

const EMPTY_STATS: OfferEmailStats = { total: 0, pending: 0, sent: 0, failed: 0, skipped: 0 };

function toCampaign(row: CampaignRow, stats: OfferEmailStats = EMPTY_STATS): OfferEmailCampaign {
  const audience = OfferAudienceSchema.safeParse(row.audience);
  const status = OfferStatusSchema.safeParse(row.status);
  return {
    id: row.id,
    title: row.title,
    subject: row.subject,
    heading: row.heading,
    body: row.body,
    ctaLabel: row.ctaLabel,
    ctaUrl: row.ctaUrl,
    audience: audience.success ? audience.data : 'all',
    status: status.success ? status.data : 'draft',
    scheduledAt: row.scheduledAt?.toISOString() ?? null,
    scheduledAtLocal: row.scheduledAt ? dateToRomeLocal(row.scheduledAt) : null,
    startedAt: row.startedAt?.toISOString() ?? null,
    completedAt: row.completedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    stats,
  };
}

async function statsFor(ids: string[]): Promise<Map<string, OfferEmailStats>> {
  const result = new Map<string, OfferEmailStats>();
  if (ids.length === 0) return result;
  const groups = await prisma.offerEmailDelivery.groupBy({
    by: ['campaignId', 'status'],
    where: { campaignId: { in: ids } },
    _count: { _all: true },
  });
  for (const group of groups) {
    const stats = result.get(group.campaignId) ?? { ...EMPTY_STATS };
    const count = group._count._all;
    stats.total += count;
    if (group.status === 'sent') stats.sent += count;
    else if (group.status === 'failed') stats.failed += count;
    else if (group.status === 'skipped') stats.skipped += count;
    else stats.pending += count;
    result.set(group.campaignId, stats);
  }
  return result;
}

async function loadCampaign(id: string): Promise<OfferEmailCampaign | null> {
  const row = await prisma.offerEmailCampaign.findUnique({ where: { id } });
  if (!row) return null;
  const stats = await statsFor([id]);
  return toCampaign(row, stats.get(id));
}

export async function getOfferOverview(
  now: Date = new Date(),
  env: Env = process.env,
): Promise<OfferEmailOverview> {
  const [rows, users, premium, optedOut, sentToday] = await Promise.all([
    prisma.offerEmailCampaign.findMany({ orderBy: { createdAt: 'desc' }, take: 100 }),
    reachableUsers(now),
    activePremiumUserIds(now),
    prisma.marketingEmailOptOut.count(),
    prisma.offerEmailDelivery.count({ where: { sentAt: { gte: romeMidnight(now) } } }),
  ]);
  const stats = await statsFor(rows.map((row) => row.id));
  const premiumCount = users.filter((user) => premium.has(user.id)).length;
  return {
    items: rows.map((row) => toCampaign(row, stats.get(row.id))),
    audienceCounts: {
      all: users.length,
      premium: premiumCount,
      free: users.length - premiumCount,
    },
    optedOut,
    dailyLimit: dailyLimit(env),
    sentToday,
    canSend: unsubscribeSecret(env) !== null,
  };
}

// ─── Scrittura ───

export type OfferMutationResult =
  | { ok: true; item: OfferEmailCampaign | null; message: string }
  | { ok: false; status: number; error: string; message: string; errors?: Record<string, string> };

function campaignData(input: OfferEmailInput) {
  return {
    title: input.title,
    subject: input.subject,
    heading: input.heading,
    body: input.body,
    ctaLabel: input.ctaLabel || null,
    ctaUrl: input.ctaUrl || null,
    audience: input.audience,
  };
}

function scheduleError(message: string): OfferMutationResult {
  return {
    ok: false,
    status: 400,
    error: 'invalid_schedule',
    message,
    errors: { scheduledAt: message },
  };
}

function conflict(message: string): OfferMutationResult {
  return { ok: false, status: 409, error: 'conflict', message };
}

function notFound(): OfferMutationResult {
  return { ok: false, status: 404, error: 'not_found', message: 'Offerta non trovata.' };
}

const EDITABLE: OfferStatus[] = ['draft', 'scheduled'];

function savedMessage(intent: OfferIntent, at: Date | null): string {
  if (intent === 'draft') return 'Bozza salvata.';
  return at ? `Invio programmato per il ${formatRome(at)}.` : 'Invio programmato.';
}

export function formatRome(date: Date): string {
  return new Intl.DateTimeFormat('it-IT', {
    timeZone: 'Europe/Rome',
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

export async function createOfferCampaign(
  input: OfferEmailInput,
  intent: OfferIntent,
  now: Date = new Date(),
): Promise<OfferMutationResult> {
  const schedule = checkSchedule(input.scheduledAt, intent, now);
  if (!schedule.ok) return scheduleError(schedule.message);
  const row = await prisma.offerEmailCampaign.create({
    data: {
      ...campaignData(input),
      status: intent === 'schedule' ? 'scheduled' : 'draft',
      scheduledAt: schedule.at,
    },
  });
  return { ok: true, item: toCampaign(row), message: savedMessage(intent, schedule.at) };
}

export async function updateOfferCampaign(
  id: string,
  input: OfferEmailInput,
  intent: OfferIntent,
  now: Date = new Date(),
): Promise<OfferMutationResult> {
  const schedule = checkSchedule(input.scheduledAt, intent, now);
  if (!schedule.ok) return scheduleError(schedule.message);
  const res = await prisma.offerEmailCampaign.updateMany({
    where: { id, status: { in: EDITABLE } },
    data: {
      ...campaignData(input),
      status: intent === 'schedule' ? 'scheduled' : 'draft',
      scheduledAt: schedule.at,
    },
  });
  if (res.count === 0) {
    const exists = await prisma.offerEmailCampaign.findUnique({ where: { id } });
    return exists
      ? conflict('Questa offerta è già partita: non si può più modificare.')
      : notFound();
  }
  return { ok: true, item: await loadCampaign(id), message: savedMessage(intent, schedule.at) };
}

/** Porta la campagna all'orario attuale: il giro che segue (lanciato dalla route) la invia. */
export async function sendOfferNow(
  id: string,
  now: Date = new Date(),
): Promise<OfferMutationResult> {
  const res = await prisma.offerEmailCampaign.updateMany({
    where: { id, status: { in: EDITABLE } },
    data: { status: 'scheduled', scheduledAt: now },
  });
  if (res.count === 0) {
    const exists = await prisma.offerEmailCampaign.findUnique({ where: { id } });
    return exists ? conflict('Questa offerta è già partita o è stata annullata.') : notFound();
  }
  return { ok: true, item: await loadCampaign(id), message: 'Invio avviato.' };
}

export async function cancelOfferCampaign(
  id: string,
  now: Date = new Date(),
): Promise<OfferMutationResult> {
  const res = await prisma.offerEmailCampaign.updateMany({
    where: { id, status: { in: ['scheduled', 'sending'] } },
    data: { status: 'cancelled', completedAt: now },
  });
  if (res.count === 0) {
    const exists = await prisma.offerEmailCampaign.findUnique({ where: { id } });
    return exists
      ? conflict('Si possono annullare solo offerte programmate o in invio.')
      : notFound();
  }
  // Chi non l'ha ancora ricevuta non la riceverà.
  await prisma.offerEmailDelivery.updateMany({
    where: { campaignId: id, status: 'pending' },
    data: { status: 'skipped' },
  });
  return { ok: true, item: await loadCampaign(id), message: 'Offerta annullata.' };
}

export async function deleteOfferCampaign(id: string): Promise<OfferMutationResult> {
  const res = await prisma.offerEmailCampaign.deleteMany({
    where: { id, status: { in: ['draft', 'cancelled'] } },
  });
  if (res.count === 0) {
    const exists = await prisma.offerEmailCampaign.findUnique({ where: { id } });
    return exists ? conflict('Si possono eliminare solo bozze e offerte annullate.') : notFound();
  }
  await prisma.offerEmailDelivery.deleteMany({ where: { campaignId: id } });
  return { ok: true, item: null, message: 'Offerta eliminata.' };
}

/** Invia l'offerta all'amministratore stesso, con l'oggetto marcato [PROVA]. Nessuna traccia. */
export async function sendOfferTest(
  id: string,
  admin: { id: string; email: string },
  env: Env = process.env,
): Promise<OfferMutationResult> {
  const secret = unsubscribeSecret(env);
  if (!secret) return notConfigured();
  const row = await prisma.offerEmailCampaign.findUnique({ where: { id } });
  if (!row) return notFound();
  const content = buildOfferEmail(row, admin.id, secret);
  const result = await sendEmail({
    to: admin.email,
    ...content,
    subject: `[PROVA] ${content.subject}`,
  });
  if (!result.id) {
    return {
      ok: false,
      status: 502,
      error: 'suppressed',
      message: 'Il servizio e-mail non ha inviato la prova (indirizzo soppresso).',
    };
  }
  return { ok: true, item: null, message: `Prova inviata a ${admin.email}.` };
}

function notConfigured(): OfferMutationResult {
  return {
    ok: false,
    status: 503,
    error: 'not_configured',
    message: 'Manca BETTER_AUTH_SECRET: senza non posso firmare il link di disiscrizione.',
  };
}

function buildOfferEmail(
  row: Pick<CampaignRow, 'subject' | 'heading' | 'body' | 'ctaLabel' | 'ctaUrl'>,
  userId: string,
  secret: string,
) {
  return offerEmail({
    subject: row.subject,
    heading: row.heading,
    body: row.body,
    cta: row.ctaLabel && row.ctaUrl ? { label: row.ctaLabel, url: row.ctaUrl } : null,
    unsubscribeUrl: unsubscribeUrl(userId, secret),
  });
}

// ─── Invio ───

export type OfferRunSummary = {
  configured: boolean;
  started: number;
  sent: number;
  failed: number;
  skipped: number;
  completed: number;
  remainingToday: number;
};

export type OfferRunOptions = {
  now?: Date;
  /** Istante (ms) oltre il quale non si inizia un nuovo invio. */
  deadline?: number;
  env?: Env;
  sleep?: (ms: number) => Promise<void>;
  send?: typeof sendEmail;
};

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Fissa i destinatari delle campagne arrivate all'orario e le mette "in invio". */
async function startDueCampaigns(now: Date): Promise<number> {
  const due = await prisma.offerEmailCampaign.findMany({
    where: { status: 'scheduled', scheduledAt: { lte: now } },
    orderBy: { scheduledAt: 'asc' },
  });
  let started = 0;
  for (const campaign of due) {
    const audience = OfferAudienceSchema.safeParse(campaign.audience);
    const recipients = await recipientsFor(audience.success ? audience.data : 'all', now);
    // Idempotente: due giri in parallelo scrivono le stesse righe una volta sola.
    for (let i = 0; i < recipients.length; i += INSERT_CHUNK) {
      await prisma.offerEmailDelivery.createMany({
        data: recipients
          .slice(i, i + INSERT_CHUNK)
          .map((user) => ({ campaignId: campaign.id, userId: user.id })),
        skipDuplicates: true,
      });
    }
    const res = await prisma.offerEmailCampaign.updateMany({
      where: { id: campaign.id, status: 'scheduled' },
      data: { status: 'sending', startedAt: now },
    });
    started += res.count;
  }
  return started;
}

export async function processDueOfferEmails(
  options: OfferRunOptions = {},
): Promise<OfferRunSummary> {
  const now = options.now ?? new Date();
  const env = options.env ?? process.env;
  const deadline = options.deadline ?? Date.now() + 4 * 60 * 1000;
  const sleep = options.sleep ?? wait;
  const send = options.send ?? sendEmail;
  const summary: OfferRunSummary = {
    configured: true,
    started: 0,
    sent: 0,
    failed: 0,
    skipped: 0,
    completed: 0,
    remainingToday: 0,
  };
  const secret = unsubscribeSecret(env);
  if (!secret) return { ...summary, configured: false };

  await prisma.offerEmailDelivery.updateMany({
    where: { status: 'sending', attemptedAt: { lt: new Date(now.getTime() - STALE_SENDING_MS) } },
    data: { status: 'failed' },
  });
  summary.started = await startDueCampaigns(now);

  const sentToday = await prisma.offerEmailDelivery.count({
    where: { sentAt: { gte: romeMidnight(now) } },
  });
  let budget = Math.min(Math.max(dailyLimit(env) - sentToday, 0), PER_RUN_MAX);
  const sending = await prisma.offerEmailCampaign.findMany({
    where: { status: 'sending' },
    orderBy: { scheduledAt: 'asc' },
  });

  for (const campaign of sending) {
    while (budget > 0 && Date.now() < deadline) {
      const batch = await prisma.offerEmailDelivery.findMany({
        where: { campaignId: campaign.id, status: 'pending' },
        orderBy: { userId: 'asc' },
        take: Math.min(budget, DELIVERY_BATCH),
        select: { userId: true },
      });
      if (batch.length === 0) break;
      const ids = batch.map((row) => row.userId);
      const [users, optOuts] = await Promise.all([
        prisma.user.findMany({
          where: { id: { in: ids }, emailVerified: true, ...notBannedWhere(now) },
          select: { id: true, email: true },
        }),
        prisma.marketingEmailOptOut.findMany({
          where: { userId: { in: ids } },
          select: { userId: true },
        }),
      ]);
      const emails = new Map(users.map((user) => [user.id, user.email]));
      const optedOut = new Set(optOuts.map((row) => row.userId));

      for (const userId of ids) {
        if (budget <= 0 || Date.now() >= deadline) break;
        const claim = await prisma.offerEmailDelivery.updateMany({
          where: { campaignId: campaign.id, userId, status: 'pending' },
          data: { status: 'sending', attemptedAt: new Date() },
        });
        if (claim.count === 0) continue; // un altro giro l'ha presa (o la campagna è annullata)
        const key = { campaignId_userId: { campaignId: campaign.id, userId } };
        const email = emails.get(userId);
        if (!email || isPhoneAccountEmail(email) || optedOut.has(userId)) {
          await prisma.offerEmailDelivery.update({ where: key, data: { status: 'skipped' } });
          summary.skipped += 1;
          continue;
        }
        try {
          const result = await send({ to: email, ...buildOfferEmail(campaign, userId, secret) });
          if (result.id) {
            await prisma.offerEmailDelivery.update({
              where: key,
              data: { status: 'sent', sentAt: new Date() },
            });
            summary.sent += 1;
            budget -= 1;
          } else {
            // Destinatario soppresso dal servizio (disiscritto o rimbalzato): nulla inviato.
            await prisma.offerEmailDelivery.update({ where: key, data: { status: 'skipped' } });
            summary.skipped += 1;
          }
        } catch {
          await prisma.offerEmailDelivery
            .update({ where: key, data: { status: 'failed' } })
            .catch(() => undefined);
          summary.failed += 1;
          budget -= 1;
        }
        await sleep(SEND_GAP_MS);
      }
    }

    const open = await prisma.offerEmailDelivery.count({
      where: { campaignId: campaign.id, status: { in: ['pending', 'sending'] } },
    });
    if (open === 0) {
      const done = await prisma.offerEmailCampaign.updateMany({
        where: { id: campaign.id, status: 'sending' },
        data: { status: 'sent', completedAt: new Date() },
      });
      summary.completed += done.count;
    }
  }

  summary.remainingToday = Math.max(dailyLimit(env) - sentToday - summary.sent, 0);
  return summary;
}
