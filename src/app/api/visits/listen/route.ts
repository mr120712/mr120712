// @polsia:user-owned — POST /api/visits/listen: il segnale «ascolto avviato» del player
// (src/lib/listen-beacon.ts), per sapere quante visite di una campagna (link con utm_*, es. i video
// YouTube di Solco) diventano un ascolto. Stesse regole di POST /api/visits: stessa origine, limite
// per IP, corpo piccolo e validato, nessun IP né identificativo scritto. Il server registra SOLO chi
// è arrivato da una campagna (vedi recordListenStart). Risponde 204 senza corpo.
import 'server-only';
import { NextResponse } from 'next/server';
import { recordListenStart } from '@/lib/admin/visitors.server';
import { enforceRateLimit, getRateLimitIdentity } from '@/lib/business/rate-limit.server';
import { limitedJsonError, readJsonLimited } from '@/lib/business/request-body.server';
import { ListenStartBeaconSchema } from '@/lib/contracts/site-visit';
import { sameOrigin } from '@/lib/same-origin';

export const dynamic = 'force-dynamic';

const NO_STORE = { 'Cache-Control': 'no-store' };

export async function POST(request: Request) {
  if (!sameOrigin(request)) {
    return NextResponse.json({ error: 'forbidden_origin' }, { status: 403, headers: NO_STORE });
  }
  const identity = getRateLimitIdentity(null, request.headers);
  const limited = identity ? await enforceRateLimit('site.visit', identity) : null;
  if (limited) return limited;

  const payload = await readJsonLimited(request, 1024);
  if (!payload.ok) return limitedJsonError(payload);
  const parsed = ListenStartBeaconSchema.safeParse(payload.value);
  if (!parsed.success) {
    return NextResponse.json({ error: 'invalid_listen' }, { status: 400, headers: NO_STORE });
  }
  try {
    await recordListenStart({
      source: parsed.data.source,
      utm: parsed.data.utm,
      headers: request.headers,
    });
  } catch (error) {
    // biome-ignore lint/suspicious/noConsole: log del server col solo nome dell'errore (nessun dettaglio).
    console.error(
      '[visits/listen] registrazione non riuscita:',
      error instanceof Error ? error.name : typeof error,
    );
    return NextResponse.json({ error: 'listen_unavailable' }, { status: 503, headers: NO_STORE });
  }
  return new NextResponse(null, { status: 204, headers: NO_STORE });
}
