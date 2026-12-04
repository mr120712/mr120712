// @polsia:user-owned — webhook Stripe degli abbonamenti Solco.
//
// Stripe → Dashboard → Developers → Webhooks → endpoint
//   https://<sito>/api/subscriptions/stripe/webhook
// con gli eventi di STRIPE_WEBHOOK_EVENTS; il "Signing secret" (whsec_…) va in STRIPE_WEBHOOK_SECRET.
//
// La firma (Stripe-Signature) si verifica sul corpo grezzo. L'evento è solo un INNESCO: se ne
// prendono gli id e si rilegge l'abbonamento da Stripe, quindi un evento ripetuto o fuori ordine
// scrive sempre lo stato attuale (idempotente senza tabella degli eventi). Niente controllo
// same-origin: chi chiama è Stripe, autenticato dalla firma.
import 'server-only';
import { NextResponse } from 'next/server';
import {
  handleStripeEvent,
  stripeWebhookSecret,
  verifyStripeSignature,
} from '@/lib/business/stripe-subscriptions.server';
import { readRawBodyLimited } from '@/lib/business/webhook-body.server';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  const secret = stripeWebhookSecret();
  if (!secret) {
    return NextResponse.json({ error: 'not_configured' }, { status: 503 });
  }
  const raw = await readRawBodyLimited(request);
  if (raw === null) return NextResponse.json({ error: 'too_large' }, { status: 413 });
  if (!verifyStripeSignature(raw, request.headers.get('stripe-signature'), secret)) {
    return NextResponse.json({ error: 'invalid_signature' }, { status: 400 });
  }
  let event: Record<string, unknown>;
  try {
    event = JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: 'invalid_request' }, { status: 400 });
  }
  try {
    const synced = await handleStripeEvent(event);
    return NextResponse.json({ received: true, synced });
  } catch (error) {
    // 500: Stripe ritenta l'evento più tardi.
    // biome-ignore lint/suspicious/noConsole: server log (tipo di evento, nessun dato personale).
    console.error('[stripe-webhook] sync failed', {
      type: String(event.type ?? ''),
      error: error instanceof Error ? error.name : 'unknown',
    });
    return NextResponse.json({ error: 'sync_failed' }, { status: 500 });
  }
}
