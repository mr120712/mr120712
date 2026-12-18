// @polsia:user-owned — Firestore (Firebase) accanto a Postgres: stato e verifica del collegamento.
// - GET: configurazione vista dal server (nomi delle variabili presenti, mai i valori);
// - POST { action: 'ping' }: scrive e rilegge `_solco/health` con l'identità senza chiavi.
// Solo amministratori con email verificata, stessa origine, limite per admin.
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
import {
  FirestoreNotConfigured,
  firestoreConfig,
  firestoreEnvPresence,
  pingFirestore,
} from '@/lib/firestore/firestore.server';
import { sameOrigin } from '@/lib/same-origin';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

const BodySchema = z.object({ action: z.literal('ping') });

export async function GET(request: Request) {
  const access = await requireAccountAdmin(request);
  if (!access.allowed) return access.response;
  const cfg = firestoreConfig();
  return accountAdminJson({
    configured: Boolean(cfg),
    projectId: cfg?.projectId ?? null,
    database: cfg?.database ?? null,
    env: firestoreEnvPresence(),
  });
}

export async function POST(request: Request) {
  if (!sameOrigin(request))
    return accountAdminError('forbidden_origin', 403, 'Richiesta non consentita.');
  const access = await requireAccountAdmin(request);
  if (!access.allowed) return access.response;
  const limited = await accountAdminRateLimit(access.userId);
  if (limited) return limited;

  const payload = await readJsonLimited(request, 1_024);
  if (!payload.ok) return limitedJsonError(payload);
  if (!BodySchema.safeParse(payload.value).success)
    return accountAdminError('invalid_body', 400, 'Richiesta non valida.');

  try {
    const { latencyMs } = await pingFirestore();
    return accountAdminJson({ ok: true, latencyMs });
  } catch (error) {
    if (error instanceof FirestoreNotConfigured) {
      return accountAdminError('not_configured', 503, error.message);
    }
    logAccountAdminError('verifica Firestore non riuscita', error);
    // Il motivo (codice HTTP/stato Google o passo dell'autenticazione) aiuta a capire cosa manca.
    // FirestoreError e gli errori di gcp-auth non contengono token né dati.
    const reason = error instanceof Error ? error.message : 'errore sconosciuto';
    return accountAdminError('ping_failed', 502, `Collegamento non riuscito: ${reason}`);
  }
}
