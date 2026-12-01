// @polsia:user-owned — migrazione dei file da Vercel Blob al bucket Google Cloud Storage.
// - GET: stato (configurazione, driver attivo, righe ancora su Vercel Blob);
// - POST { action: 'copy', cursor?, dryRun? }: un lotto di copia (≈45 s), da ripetere col cursore;
// - POST { action: 'rewrite', dryRun? }: punta righe e record iOS agli oggetti GCS già copiati.
// Solo amministratori con email verificata, stessa origine, limite per admin; nessuna cancellazione
// da Vercel Blob. Logica in src/lib/storage/migrate-blob-to-gcs.server.ts.
import 'server-only';
import { z } from 'zod';
import {
  accountAdminError,
  accountAdminJson,
  accountAdminRateLimit,
  logAccountAdminError,
  requireAccountAdmin,
} from '@/lib/admin/account-admin-route.server';
import { limitedJsonError, readJsonLimited } from '@/lib/business/request-body.server';
import { sameOrigin } from '@/lib/same-origin';
import {
  copyBlobBatch,
  MigrationNotConfigured,
  migrationStatus,
  reasonOf,
  rewriteReferences,
} from '@/lib/storage/migrate-blob-to-gcs.server';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const BodySchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('copy'),
    cursor: z.string().max(2000).nullish(),
    dryRun: z.boolean().default(true),
  }),
  z.object({ action: z.literal('rewrite'), dryRun: z.boolean().default(true) }),
]);

export async function GET(request: Request) {
  const access = await requireAccountAdmin(request);
  if (!access.allowed) return access.response;
  try {
    return accountAdminJson(await migrationStatus());
  } catch (error) {
    logAccountAdminError('stato della migrazione non disponibile', error);
    return accountAdminError('status_unavailable', 500, 'Stato non disponibile, riprova.');
  }
}

export async function POST(request: Request) {
  if (!sameOrigin(request))
    return accountAdminError('forbidden_origin', 403, 'Richiesta non consentita.');
  const access = await requireAccountAdmin(request);
  if (!access.allowed) return access.response;
  const limited = await accountAdminRateLimit(access.userId);
  if (limited) return limited;

  const payload = await readJsonLimited(request, 4_096);
  if (!payload.ok) return limitedJsonError(payload);
  const parsed = BodySchema.safeParse(payload.value);
  if (!parsed.success) return accountAdminError('invalid_body', 400, 'Richiesta non valida.');

  try {
    if (parsed.data.action === 'copy') {
      return accountAdminJson(
        await copyBlobBatch({ cursor: parsed.data.cursor, dryRun: parsed.data.dryRun }),
      );
    }
    return accountAdminJson(await rewriteReferences({ dryRun: parsed.data.dryRun }));
  } catch (error) {
    if (error instanceof MigrationNotConfigured) {
      return accountAdminError('not_configured', 503, error.message);
    }
    logAccountAdminError(`migrazione (${parsed.data.action}) non riuscita`, error);
    // Il motivo (senza token né firme) torna all'admin: senza, un lotto fallito è indiagnosticabile.
    return accountAdminError('migration_failed', 502, `Lotto non riuscito: ${reasonOf(error)}`);
  }
}
