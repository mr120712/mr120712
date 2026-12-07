// @polsia:user-owned — azioni su una singola offerta: modifica / programma (update), invia ora,
// annulla, prova a me stesso (PATCH) ed eliminazione di bozze e annullate (DELETE). Stessa origine
// e solo amministratore verificato. «Invia ora» avvia il giro di invio dopo la risposta (after()).
import 'server-only';
import { after, NextResponse } from 'next/server';
import {
  failure,
  fieldErrors,
  logOfferError,
  privateHeaders,
  requireOfferAdmin,
} from '@/lib/admin/offer-email-access.server';
import {
  cancelOfferCampaign,
  deleteOfferCampaign,
  type OfferMutationResult,
  processDueOfferEmails,
  sendOfferNow,
  sendOfferTest,
  updateOfferCampaign,
} from '@/lib/business/offer-emails.server';
import { OfferEmailActionSchema, OfferEmailMutationSchema } from '@/lib/contracts/offer-emails';
import { sameOrigin } from '@/lib/same-origin';

export const dynamic = 'force-dynamic';
/** «Invia ora» continua a inviare dopo la risposta, fino a ~4 minuti. */
export const maxDuration = 300;

type Context = { params: Promise<{ id: string }> };

function respond(result: OfferMutationResult) {
  if (!result.ok) {
    return failure(result.error, result.status, { message: result.message, errors: result.errors });
  }
  return NextResponse.json(OfferEmailMutationSchema.parse(result), { headers: privateHeaders });
}

export async function PATCH(request: Request, context: Context) {
  if (!sameOrigin(request)) return failure('forbidden_origin', 403);
  const access = await requireOfferAdmin(request);
  if (!access.allowed) return access.response;
  const { id } = await context.params;
  const parsed = OfferEmailActionSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return failure('validation', 400, {
      message: 'Controlla i campi evidenziati.',
      errors: fieldErrors(parsed.error.issues),
    });
  }
  const action = parsed.data;
  try {
    switch (action.action) {
      case 'update':
        return respond(await updateOfferCampaign(id, action.campaign, action.intent));
      case 'cancel':
        return respond(await cancelOfferCampaign(id));
      case 'test':
        return respond(await sendOfferTest(id, access.user));
      case 'send_now': {
        const result = await sendOfferNow(id);
        if (result.ok) {
          const deadline = Date.now() + 4 * 60 * 1000;
          after(async () => {
            try {
              await processDueOfferEmails({ deadline });
            } catch (error) {
              logOfferError('send_now', error);
            }
          });
        }
        return respond(result);
      }
    }
  } catch (error) {
    logOfferError(action.action, error);
    return failure('action_failed', 500, { message: 'Operazione non riuscita. Riprova.' });
  }
}

export async function DELETE(request: Request, context: Context) {
  if (!sameOrigin(request)) return failure('forbidden_origin', 403);
  const access = await requireOfferAdmin(request);
  if (!access.allowed) return access.response;
  const { id } = await context.params;
  try {
    return respond(await deleteOfferCampaign(id));
  } catch (error) {
    logOfferError('delete', error);
    return failure('delete_failed', 500, { message: 'Eliminazione non riuscita. Riprova.' });
  }
}
