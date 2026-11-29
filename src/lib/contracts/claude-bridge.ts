// @polsia:user-owned — contratto di «Solco AI»: la chat Premium con Claude tramite il Claude bridge
// (ai.solcomusic.online → /ai). La route e la pagina importano gli stessi schemi.
import { z } from 'zod';

export const BRIDGE_MESSAGE_MAX = 4_000;
/** Turns sent per request: the page keeps the conversation and sends the latest ones. */
export const BRIDGE_HISTORY_MAX = 20;

export const BridgeMessageSchema = z.object({
  role: z.enum(['user', 'assistant']),
  content: z
    .string()
    .trim()
    .min(1, 'Scrivi un messaggio.')
    .max(BRIDGE_MESSAGE_MAX, `Massimo ${BRIDGE_MESSAGE_MAX} caratteri.`),
});
export type BridgeMessage = z.infer<typeof BridgeMessageSchema>;

export const BridgeChatRequestSchema = z.object({
  messages: z
    .array(BridgeMessageSchema)
    .min(1, 'Scrivi un messaggio.')
    .max(BRIDGE_HISTORY_MAX, 'Conversazione troppo lunga: iniziane una nuova.')
    .refine((m) => m.at(-1)?.role === 'user', 'L’ultimo messaggio deve essere tuo.'),
});

export const BridgeChatResponseSchema = z.object({ reply: z.string() });

export const BridgeStatusSchema = z.object({
  enabled: z.boolean(),
  signedIn: z.boolean(),
  premium: z.boolean(),
});
export type BridgeStatus = z.infer<typeof BridgeStatusSchema>;
