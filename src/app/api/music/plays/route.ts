// @polsia:user-owned — il player chiede il permesso prima di avviare un brano (limite free).
// È solo una verifica: l'ascolto viene registrato dalle route di stream quando l'audio parte
// davvero, così un brano che fallisce (verifica /playback, licenza, fonte giù) non costa nulla.
// I brani in evidenza della Home (`upload:<pathname>`, conteggio Free a parte di 30 avvii al mese)
// sono solo verificati qui, come Audius: registra la loro route /api/music/home-tracks/stream.
import 'server-only';
import { NextResponse } from 'next/server';
import { isValidPlayId } from '@/lib/business/play-quota';
import { playDeniedResponse } from '@/lib/business/play-quota.server';
import { limitedJsonError, readJsonLimited } from '@/lib/business/request-body.server';
import { checkStreamPlay } from '@/lib/music/stream-play.server';
import { sameOrigin } from '@/lib/same-origin';

export const dynamic = 'force-dynamic';

const privateHeaders = { 'Cache-Control': 'private, no-store', Vary: 'Cookie' };

export async function POST(request: Request) {
  if (!sameOrigin(request)) {
    return NextResponse.json({ error: 'forbidden_origin' }, { status: 403 });
  }
  // Un id di brano in evidenza porta il pathname del file (fino a 1024 caratteri, in JSON).
  const payload = await readJsonLimited(request, 2048);
  if (!payload.ok) return limitedJsonError(payload);
  const qualifiedId =
    payload.value && typeof payload.value === 'object'
      ? (payload.value as { qualifiedId?: unknown }).qualifiedId
      : null;
  if (typeof qualifiedId !== 'string' || !isValidPlayId(qualifiedId)) {
    return NextResponse.json({ error: 'invalid_track' }, { status: 400 });
  }
  // Same read-only decision as the stream routes (Jamendo switched off included).
  const play = await checkStreamPlay(qualifiedId);
  if (!play.decision.allowed) return playDeniedResponse(play.decision);
  return NextResponse.json(
    { allowed: true, used: play.decision.used, limit: play.decision.limit },
    { headers: privateHeaders },
  );
}
