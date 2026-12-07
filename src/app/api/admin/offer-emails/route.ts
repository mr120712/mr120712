// @polsia:user-owned — planner delle e-mail di offerta (/admin/email-offerte): elenco delle offerte
// con i numeri di invio e dei destinatari possibili (GET), nuova offerta in bozza o programmata
// (POST, stessa origine). Solo l'amministratore verificato.
import 'server-only';
import { NextResponse } from 'next/server';
import {
  failure,
  fieldErrors,
  logOfferError,
  privateHeaders,
  requireOfferAdmin,
} from '@/lib/admin/offer-email-access.server';
import { createOfferCampaign, getOfferOverview } from '@/lib/business/offer-emails.server';
import {
  OfferEmailCreateSchema,
  OfferEmailMutationSchema,
  OfferEmailOverviewSchema,
} from '@/lib/contracts/offer-emails';
import { sameOrigin } from '@/lib/same-origin';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const access = await requireOfferAdmin(request);
  if (!access.allowed) return access.response;
  try {
    const body = OfferEmailOverviewSchema.parse(await getOfferOverview());
    return NextResponse.json(body, { headers: privateHeaders });
  } catch (error) {
    logOfferError('overview', error);
    return failure('overview_unavailable', 500, {
      message:
        'Non riesco a leggere le offerte. Se è la prima volta, applica lo schema del database (Actions → «Schema database»).',
    });
  }
}

export async function POST(request: Request) {
  if (!sameOrigin(request)) return failure('forbidden_origin', 403);
  const access = await requireOfferAdmin(request);
  if (!access.allowed) return access.response;
  const parsed = OfferEmailCreateSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return failure('validation', 400, {
      message: 'Controlla i campi evidenziati.',
      errors: fieldErrors(parsed.error.issues),
    });
  }
  try {
    const result = await createOfferCampaign(parsed.data.campaign, parsed.data.intent);
    if (!result.ok) {
      return failure(result.error, result.status, {
        message: result.message,
        errors: result.errors,
      });
    }
    const body = OfferEmailMutationSchema.parse(result);
    return NextResponse.json(body, { status: 201, headers: privateHeaders });
  } catch (error) {
    logOfferError('create', error);
    return failure('save_failed', 500, { message: 'Salvataggio non riuscito. Riprova.' });
  }
}
