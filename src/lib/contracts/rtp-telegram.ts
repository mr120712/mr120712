// @polsia:user-owned — contratto del relay degli avvisi RTP demo.
import { z } from 'zod';

export const RtpTelegramAlertType = z.enum([
  'ML_REVIEW',
  'DATA_REJECTED',
  'SOURCE_CHANGED',
  'SOURCE_INVALID',
  'MISSING',
  'SOURCE_UNAVAILABLE',
  'RTP_MODEL_DEVIATION',
  'CONNECTION_TEST',
]);

// Il destinatario e il token Telegram appartengono esclusivamente alla configurazione server.
export const RtpTelegramAlert = z
  .object({
    mode: z.literal('demo'),
    id: z.string().regex(/^[a-fA-F0-9]{64}$/),
    type: RtpTelegramAlertType,
    created_at: z.string().datetime({ offset: true }),
    message: z.string().min(1).max(3000),
  })
  .strict();

export type RtpTelegramAlertInput = z.infer<typeof RtpTelegramAlert>;

export const RtpTelegramVerified = z
  .object({
    ok: z.literal(true),
    bot: z.object({ id: z.number().int().positive(), username: z.string().min(1) }).strict(),
    chat: z.object({ id: z.number().int().positive(), type: z.literal('private') }).strict(),
    read_only: z.literal(true),
  })
  .strict();

export const RtpTelegramSent = z
  .object({
    ok: z.literal(true),
    result: z.object({ message_id: z.number().int().positive() }).strict(),
  })
  .strict();

export type RtpTelegramVerifiedOutput = z.infer<typeof RtpTelegramVerified>;
export type RtpTelegramSentOutput = z.infer<typeof RtpTelegramSent>;
