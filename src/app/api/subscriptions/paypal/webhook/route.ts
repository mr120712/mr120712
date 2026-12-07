// @polsia:user-owned — webhook PayPal degli abbonamenti Solco.
//
// PayPal Developer → App → Webhooks → URL
//   https://<sito>/api/subscriptions/paypal/webhook
// con gli eventi BILLING.SUBSCRIPTION.* e PAYMENT.SALE.*; l'ID del webhook va in PAYPAL_WEBHOOK_ID.
//
// Ogni evento si verifica con l'API verify-webhook-signature di PayPal; poi è solo un INNESCO: si
// rilegge l'abbonamento da PayPal (idempotente, anche per eventi ripetuti o fuori ordine).
import 'server-only';
import { NextResponse } from 'next/server';
import {
  handlePayPalEvent,
  paypalEnabled,
  paypalWebhookId,
  verifyPayPalWebhook,
} from '@/lib/business/paypal-subscriptions.server';
import { readRawBodyLimited } from '@/lib/business/webhook-body.server';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  if (!paypalEnabled() || !paypalWebhookId()) {
    return NextResponse.json({ error: 'not_configured' }, { status: 503 });
  }
  const raw = await readRawBodyLimited(request);
  if (raw === null) return NextResponse.json({ error: 'too_large' }, { status: 413 });
  let event: Record<string, unknown>;
  try {
    event = JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: 'invalid_request' }, { status: 400 });
  }
  let verified = false;
  try {
    verified = await verifyPayPalWebhook(request.headers, event);
  } catch {
    // PayPal non raggiungibile per la verifica: 500, PayPal ritenta.
    return NextResponse.json({ error: 'verification_unavailable' }, { status: 500 });
  }
  if (!verified) return NextResponse.json({ error: 'invalid_signature' }, { status: 400 });
  try {
    const synced = await handlePayPalEvent(event);
    return NextResponse.json({ received: true, synced });
  } catch (error) {
    // biome-ignore lint/suspicious/noConsole: server log (tipo di evento, nessun dato personale).
    console.error('[paypal-webhook] sync failed', {
      type: String(event.event_type ?? ''),
      error: error instanceof Error ? error.name : 'unknown',
    });
    return NextResponse.json({ error: 'sync_failed' }, { status: 500 });
  }
}
