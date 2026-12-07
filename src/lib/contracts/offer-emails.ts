// @polsia:user-owned — contratto condiviso del planner delle e-mail di offerta
// (/admin/email-offerte ↔ /api/admin/offer-emails). Pannello e route importano gli STESSI schemi.
import { z } from 'zod';

export const OFFER_AUDIENCES = ['all', 'free', 'premium'] as const;
export const OfferAudienceSchema = z.enum(OFFER_AUDIENCES);
export type OfferAudience = z.infer<typeof OfferAudienceSchema>;

export const OFFER_STATUSES = ['draft', 'scheduled', 'sending', 'sent', 'cancelled'] as const;
export const OfferStatusSchema = z.enum(OFFER_STATUSES);
export type OfferStatus = z.infer<typeof OfferStatusSchema>;

/** Data e ora "da calendario" in Italia, come la dà un <input type="datetime-local">. */
export const LOCAL_DATE_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;

export const OFFER_LIMITS = {
  title: 120,
  subject: 150,
  heading: 150,
  body: 5000,
  ctaLabel: 40,
  ctaUrl: 500,
} as const;

const trimmed = (max: number, message: string) =>
  z.string().trim().min(1, message).max(max, `Massimo ${max} caratteri.`);

/** I campi che l'amministratore scrive nel modulo. */
export const OfferEmailInputSchema = z
  .object({
    title: trimmed(OFFER_LIMITS.title, 'Dai un nome interno all’offerta.'),
    subject: trimmed(OFFER_LIMITS.subject, 'Scrivi l’oggetto dell’e-mail.'),
    heading: trimmed(OFFER_LIMITS.heading, 'Scrivi il titolo dell’e-mail.'),
    body: trimmed(OFFER_LIMITS.body, 'Scrivi il testo dell’offerta.'),
    ctaLabel: z
      .string()
      .trim()
      .max(OFFER_LIMITS.ctaLabel, `Massimo ${OFFER_LIMITS.ctaLabel} caratteri.`),
    ctaUrl: z
      .string()
      .trim()
      .max(OFFER_LIMITS.ctaUrl, 'Link troppo lungo.')
      .refine(
        (value) => value === '' || isHttpsUrl(value),
        'Usa un link completo che inizi con https://',
      ),
    audience: OfferAudienceSchema,
    /** Ora italiana; vuoto = nessuna data (solo bozza). */
    scheduledAt: z
      .string()
      .trim()
      .refine((value) => value === '' || LOCAL_DATE_TIME.test(value), 'Data e ora non valide.'),
  })
  .superRefine((value, ctx) => {
    if (value.ctaLabel && !value.ctaUrl) {
      ctx.addIssue({ code: 'custom', path: ['ctaUrl'], message: 'Aggiungi il link del bottone.' });
    }
    if (value.ctaUrl && !value.ctaLabel) {
      ctx.addIssue({ code: 'custom', path: ['ctaLabel'], message: 'Scrivi il testo del bottone.' });
    }
  });
export type OfferEmailInput = z.infer<typeof OfferEmailInputSchema>;

export function isHttpsUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && Boolean(url.hostname);
  } catch {
    return false;
  }
}

/** Salva come bozza oppure programma l'invio alla data scelta. */
export const OfferIntentSchema = z.enum(['draft', 'schedule']);
export type OfferIntent = z.infer<typeof OfferIntentSchema>;

export const OfferEmailCreateSchema = z.object({
  campaign: OfferEmailInputSchema,
  intent: OfferIntentSchema,
});

export const OfferEmailActionSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('update'),
    campaign: OfferEmailInputSchema,
    intent: OfferIntentSchema,
  }),
  z.object({ action: z.literal('send_now') }),
  z.object({ action: z.literal('cancel') }),
  z.object({ action: z.literal('test') }),
]);
export type OfferEmailAction = z.infer<typeof OfferEmailActionSchema>;

export const OfferEmailStatsSchema = z.object({
  total: z.number().int().nonnegative(),
  pending: z.number().int().nonnegative(),
  sent: z.number().int().nonnegative(),
  failed: z.number().int().nonnegative(),
  skipped: z.number().int().nonnegative(),
});
export type OfferEmailStats = z.infer<typeof OfferEmailStatsSchema>;

export const OfferEmailCampaignSchema = z.object({
  id: z.string(),
  title: z.string(),
  subject: z.string(),
  heading: z.string(),
  body: z.string(),
  ctaLabel: z.string().nullable(),
  ctaUrl: z.string().nullable(),
  audience: OfferAudienceSchema,
  status: OfferStatusSchema,
  scheduledAt: z.string().nullable(),
  /** scheduledAt in ora italiana per il modulo (YYYY-MM-DDTHH:mm). */
  scheduledAtLocal: z.string().nullable(),
  startedAt: z.string().nullable(),
  completedAt: z.string().nullable(),
  createdAt: z.string(),
  stats: OfferEmailStatsSchema,
});
export type OfferEmailCampaign = z.infer<typeof OfferEmailCampaignSchema>;

export const OfferEmailOverviewSchema = z.object({
  items: z.array(OfferEmailCampaignSchema),
  audienceCounts: z.object({
    all: z.number().int().nonnegative(),
    free: z.number().int().nonnegative(),
    premium: z.number().int().nonnegative(),
  }),
  optedOut: z.number().int().nonnegative(),
  dailyLimit: z.number().int().positive(),
  sentToday: z.number().int().nonnegative(),
  /** false se manca la configurazione per firmare i link di disiscrizione: niente invii. */
  canSend: z.boolean(),
});
export type OfferEmailOverview = z.infer<typeof OfferEmailOverviewSchema>;

export const OfferEmailMutationSchema = z.object({
  ok: z.literal(true),
  item: OfferEmailCampaignSchema.nullable(),
  message: z.string(),
});
export type OfferEmailMutation = z.infer<typeof OfferEmailMutationSchema>;

export const OfferUnsubscribeRequestSchema = z.object({
  u: z.string().min(1).max(100),
  t: z.string().min(1).max(100),
  subscribe: z.boolean(),
});

export const OfferUnsubscribeResultSchema = z.object({
  ok: z.literal(true),
  subscribed: z.boolean(),
});
