// @polsia:user-owned — disiscrizione dalle e-mail di offerta (pagina /disiscrizione). Il link
// nell'e-mail porta alla pagina, che chiama questa route col POST: un GET non cambia nulla, così i
// filtri antispam che aprono i link in automatico non disiscrivono nessuno. Il token è un HMAC
// dell'id utente: niente accesso richiesto, ma nessuno può disiscrivere altri.
import 'server-only';
import { NextResponse } from 'next/server';
import {
  isOfferSubscribed,
  setOfferSubscription,
  verifyUnsubscribeToken,
} from '@/lib/business/offer-emails.server';
import {
  OfferUnsubscribeRequestSchema,
  OfferUnsubscribeResultSchema,
} from '@/lib/contracts/offer-emails';
import { sameOrigin } from '@/lib/same-origin';

export const dynamic = 'force-dynamic';

const noStore = { 'Cache-Control': 'no-store' };

function failure(error: string, status: number, message: string) {
  return NextResponse.json({ error, message }, { status, headers: noStore });
}

export async function POST(request: Request) {
  if (!sameOrigin(request)) return failure('forbidden_origin', 403, 'Richiesta non valida.');
  const parsed = OfferUnsubscribeRequestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success || !verifyUnsubscribeToken(parsed.data.u, parsed.data.t)) {
    return failure('invalid_link', 400, 'Il link non è valido: usa quello dell’ultima e-mail.');
  }
  try {
    await setOfferSubscription(parsed.data.u, parsed.data.subscribe);
    const subscribed = await isOfferSubscribed(parsed.data.u);
    return NextResponse.json(OfferUnsubscribeResultSchema.parse({ ok: true, subscribed }), {
      headers: noStore,
    });
  } catch {
    return failure('unavailable', 503, 'Non riesco a salvare la scelta adesso. Riprova tra poco.');
  }
}
