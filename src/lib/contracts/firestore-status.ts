// @polsia:user-owned — contratto di /api/admin/firestore (collegamento a Firestore, accanto a Postgres).
import { z } from 'zod';

export const FirestoreStatusSchema = z.object({
  configured: z.boolean(),
  projectId: z.string().nullable(),
  database: z.string().nullable(),
  /** Quali variabili il server vede: solo i nomi, mai i valori. */
  env: z.record(z.string(), z.boolean()),
});

export const FirestorePingSchema = z.object({
  ok: z.literal(true),
  latencyMs: z.number().nonnegative(),
});

export type FirestoreStatus = z.infer<typeof FirestoreStatusSchema>;
export type FirestorePing = z.infer<typeof FirestorePingSchema>;
