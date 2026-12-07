// @polsia:user-owned — giro orario del planner delle e-mail di offerta (GitHub Actions,
// .github/workflows/cron-email-offerte.yml): fa partire le offerte arrivate all'orario e invia a
// scaglioni entro il limite giornaliero. Senza "Authorization: Bearer <CRON_SECRET>" valido: 401.
import 'server-only';
import { NextResponse } from 'next/server';
import { cronAuthorized } from '@/lib/business/cron-auth.server';
import { processDueOfferEmails } from '@/lib/business/offer-emails.server';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

const noStore = { 'Cache-Control': 'no-store' };

export async function GET(request: Request) {
  if (!cronAuthorized(request)) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401, headers: noStore });
  }
  try {
    // Margine di un minuto sul maxDuration per chiudere l'ultimo invio e rispondere.
    const summary = await processDueOfferEmails({ deadline: Date.now() + 4 * 60 * 1000 });
    return NextResponse.json(summary, { headers: noStore });
  } catch (error) {
    // biome-ignore lint/suspicious/noConsole: log del server col solo nome dell'errore.
    console.error('[cron/offer-emails]', error instanceof Error ? error.name : typeof error);
    return NextResponse.json({ error: 'offer_emails_failed' }, { status: 500, headers: noStore });
  }
}
