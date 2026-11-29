// @polsia:user-owned — webhook delle Real-time Developer Notifications di Google (Pub/Sub push).
//
// Le notifiche Pub/Sub autenticate avviano una rilettura dello stato autorevole su Google Play.
import 'server-only';
import { OAuth2Client } from 'google-auth-library';
import { NextResponse } from 'next/server';
import { googlePlayConfig } from '@/lib/business/iap/config.server';
import { resyncIapSubscription } from '@/lib/business/iap/entitlement.server';
import { readJsonLimited } from '@/lib/business/request-body.server';

export const dynamic = 'force-dynamic';

const MAX_BODY_BYTES = 64 * 1024;

const pubsubIdentity = new OAuth2Client();

async function isAuthenticatedPush(request: Request, audience: string, expectedEmail: string) {
  const token = /^Bearer\s+(\S+)$/i.exec(request.headers.get('authorization') ?? '')?.[1];
  if (!token) return false;

  try {
    const ticket = await pubsubIdentity.verifyIdToken({ idToken: token, audience });
    const identity = ticket.getPayload();
    return identity?.email_verified === true && identity.email === expectedEmail;
  } catch {
    return false;
  }
}

export async function POST(request: Request) {
  const config = googlePlayConfig();
  if (!config) {
    return NextResponse.json({ ok: false, reason: 'not_configured' }, { status: 200 });
  }
  const audience = process.env.GOOGLE_PLAY_RTDN_AUDIENCE?.trim();
  const serviceAccount = process.env.GOOGLE_PLAY_RTDN_SERVICE_ACCOUNT?.trim();
  if (!audience || !serviceAccount) {
    return NextResponse.json({ error: 'push_authentication_not_configured' }, { status: 503 });
  }
  if (!(await isAuthenticatedPush(request, audience, serviceAccount))) {
    return NextResponse.json({ error: 'forbidden' }, { status: 403 });
  }

  const body = await readJsonLimited(request, MAX_BODY_BYTES);
  if (!body.ok || typeof body.value !== 'object' || body.value === null) {
    return NextResponse.json({ error: 'invalid_request' }, { status: 400 });
  }
  const message = (body.value as Record<string, unknown>).message;
  if (typeof message !== 'object' || message === null) {
    return NextResponse.json({ ok: true }, { status: 200 });
  }
  const dataB64 = (message as Record<string, unknown>).data;
  if (typeof dataB64 !== 'string') {
    return NextResponse.json({ ok: true }, { status: 200 });
  }

  let notification: Record<string, unknown>;
  try {
    notification = JSON.parse(Buffer.from(dataB64, 'base64').toString('utf8')) as Record<
      string,
      unknown
    >;
  } catch {
    return NextResponse.json({ error: 'invalid_request' }, { status: 400 });
  }

  // Il packageName deve essere il nostro.
  if (notification.packageName !== config.packageName) {
    return NextResponse.json({ ok: true }, { status: 200 });
  }

  const subscriptionNotification = notification.subscriptionNotification;
  if (typeof subscriptionNotification === 'object' && subscriptionNotification !== null) {
    const purchaseToken = (subscriptionNotification as Record<string, unknown>).purchaseToken;
    if (typeof purchaseToken === 'string' && purchaseToken) {
      await resyncIapSubscription('google', purchaseToken);
    }
  }

  return NextResponse.json({ ok: true }, { status: 200 });
}
