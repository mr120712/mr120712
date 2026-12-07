// @polsia:user-owned — controllo di accesso condiviso dalle route admin del planner delle e-mail di
// offerta (/api/admin/offer-emails/**): solo l'amministratore verificato, risposte mai in cache.
import 'server-only';
import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { isAuthorizedAdmin } from '@/lib/business/admin-account-policy';

export const privateHeaders = { 'Cache-Control': 'private, no-store', Vary: 'Cookie' };

export function failure(error: string, status: number, extra: Record<string, unknown> = {}) {
  return NextResponse.json({ error, ...extra }, { status, headers: privateHeaders });
}

export type OfferAdminAccess =
  | { allowed: true; user: { id: string; email: string } }
  | { allowed: false; response: Response };

export async function requireOfferAdmin(request: Request): Promise<OfferAdminAccess> {
  try {
    const session = await auth.api.getSession({ headers: request.headers });
    if (!session?.user) return { allowed: false, response: failure('unauthorized', 401) };
    if (!isAuthorizedAdmin(session.user)) {
      return { allowed: false, response: failure('forbidden', 403) };
    }
    return { allowed: true, user: { id: session.user.id, email: session.user.email } };
  } catch {
    return { allowed: false, response: failure('session_unavailable', 503) };
  }
}

/** Nome dell'errore nei log, mai dati o messaggi (possono contenere indirizzi). */
export function logOfferError(scope: string, error: unknown) {
  // biome-ignore lint/suspicious/noConsole: log del server col solo nome dell'errore.
  console.error(`[offer-emails] ${scope}:`, error instanceof Error ? error.name : typeof error);
}

/** Errori di zod → { campo: messaggio } per applyServerErrors nel modulo. */
export function fieldErrors(issues: { path: PropertyKey[]; message: string }[]) {
  const errors: Record<string, string> = {};
  for (const issue of issues) {
    const field = issue.path.at(-1);
    if (typeof field === 'string' && !errors[field]) errors[field] = issue.message;
  }
  return errors;
}
