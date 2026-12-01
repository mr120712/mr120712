// @polsia:user-owned — contratto della migrazione Vercel Blob → Google Cloud Storage (/admin/storage).
import { z } from 'zod';

export const StorageMigrationStatusSchema = z.object({
  configured: z.boolean(),
  driver: z.enum(['blob', 'gcs']),
  uploadsOnBlob: z.number().int().nonnegative(),
  uploadsOnGcs: z.number().int().nonnegative(),
});

export const StorageCopyBatchSchema = z.object({
  dryRun: z.boolean(),
  cursor: z.string().nullable(),
  done: z.boolean(),
  scanned: z.number().int().nonnegative(),
  copied: z.number().int().nonnegative(),
  skipped: z.number().int().nonnegative(),
  bytes: z.number().nonnegative(),
  failures: z.array(z.object({ pathname: z.string(), reason: z.string() })),
});

export const StorageRewriteSchema = z.object({
  dryRun: z.boolean(),
  uploads: z.object({
    total: z.number().int().nonnegative(),
    rewritten: z.number().int().nonnegative(),
    missing: z.array(z.string()),
  }),
  iosRecord: z.enum(['rewritten', 'already', 'absent', 'missing_object']),
});

export type StorageMigrationStatus = z.infer<typeof StorageMigrationStatusSchema>;
export type StorageCopyBatch = z.infer<typeof StorageCopyBatchSchema>;
export type StorageRewrite = z.infer<typeof StorageRewriteSchema>;
