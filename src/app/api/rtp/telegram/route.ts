// @polsia:user-owned — endpoint dedicato agli avvisi RTP demo del destinatario configurato.
import 'server-only';
import { NextResponse } from 'next/server';
import { readJsonLimited } from '@/lib/business/request-body.server';
import {
  RtpTelegramRelayError,
  rtpTelegramAuthorized,
  sendRtpTelegramAlert,
  verifyRtpTelegramRelay,
} from '@/lib/business/rtp-telegram-relay.server';
import { RtpTelegramAlert } from '@/lib/contracts/rtp-telegram';
import { sameOrigin } from '@/lib/same-origin';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const maxDuration = 25;

const privateHeaders = { 'Cache-Control': 'private, no-store, no-cache, must-revalidate' };

function failure(error: RtpTelegramRelayError) {
  return NextResponse.json(
    {
      ok: false,
      error_code: error.httpStatus,
      error: error.code,
      status: error.deliveryStatus,
      description: error.message,
      ...(error.retryAfter === undefined ? {} : { parameters: { retry_after: error.retryAfter } }),
    },
    { status: error.httpStatus, headers: privateHeaders },
  );
}

function unauthorized() {
  return failure(
    new RtpTelegramRelayError(401, 'unauthorized', 'not_sent', 'Accesso non autorizzato.'),
  );
}

/** Read-only: getMe + getChat. No send, webhook changes, persistence or account data returned. */
export async function GET(request: Request) {
  if (!rtpTelegramAuthorized(request)) return unauthorized();
  try {
    return NextResponse.json(await verifyRtpTelegramRelay(), { headers: privateHeaders });
  } catch (error) {
    return failure(
      error instanceof RtpTelegramRelayError
        ? error
        : new RtpTelegramRelayError(
            502,
            'verification_unavailable',
            'not_sent',
            'Verifica Telegram non completata. Nessun messaggio inviato.',
          ),
    );
  }
}

export async function POST(request: Request) {
  if (!sameOrigin(request)) {
    return failure(
      new RtpTelegramRelayError(403, 'forbidden_origin', 'not_sent', 'Origine non autorizzata.'),
    );
  }
  if (!rtpTelegramAuthorized(request)) return unauthorized();
  const body = await readJsonLimited(request, 16 * 1024);
  if (!body.ok) {
    return failure(
      new RtpTelegramRelayError(
        body.status,
        body.error,
        'not_sent',
        body.status === 413 ? 'La richiesta supera il limite consentito.' : 'JSON non valido.',
      ),
    );
  }
  const parsed = RtpTelegramAlert.safeParse(body.value);
  if (!parsed.success) {
    return failure(
      new RtpTelegramRelayError(
        400,
        'invalid_alert',
        'not_sent',
        'Avviso non valido: sono ammessi soltanto gli eventi demo previsti dal contratto.',
      ),
    );
  }
  try {
    return NextResponse.json(await sendRtpTelegramAlert(parsed.data), { headers: privateHeaders });
  } catch (error) {
    return failure(
      error instanceof RtpTelegramRelayError
        ? error
        : new RtpTelegramRelayError(
            502,
            'delivery_uncertain',
            'uncertain',
            'Esito dell’invio non confermato. Non ripetere automaticamente la richiesta.',
          ),
    );
  }
}
