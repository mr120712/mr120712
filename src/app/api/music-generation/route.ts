// @polsia:user-owned — «Crea musica con l'AI» per gli abbonati (Premium, Premium Plus, Family e
// Solco Pro): canzoni con voce, strumentali, beat, jingle, colonne sonore, loop ed effetti sonori.
// GET: libreria personale e quota del mese. POST: crea un brano con ElevenLabs, lo salva come file
// privato su Vercel Blob e consuma una creazione della quota del piano.
import 'server-only';
import { NextResponse } from 'next/server';
import { enforceRateLimit, getRateLimitIdentity } from '@/lib/business/rate-limit.server';
import { limitedJsonError, readJsonLimited } from '@/lib/business/request-body.server';
import { requireSolcoPro } from '@/lib/business/solco-pro-entitlement';
import { createSongRequestSchema } from '@/lib/contracts/music-generation';
import {
  aiMusicQuota,
  aiMusicStorageConfigured,
  listAiMusicCreations,
  releaseAiMusicCreation,
  reserveAiMusicCreation,
  storeAiMusicCreation,
} from '@/lib/music/ai-music-library.server';
import { aiMusicProviderKey, generateAiMusic } from '@/lib/music/ai-music-provider.server';
import { sameOrigin } from '@/lib/same-origin';

export const dynamic = 'force-dynamic';
// Composing a 4-minute song can take a couple of minutes (provider deadline: 270 s).
export const maxDuration = 300;

const privateHeaders = { 'Cache-Control': 'private, no-store' };

const providerUnavailable = () =>
  NextResponse.json(
    { error: 'music_provider_not_configured' },
    { status: 503, headers: privateHeaders },
  );

const errorStatus = { not_configured: 503, refused: 422, busy: 503, failed: 502 } as const;
const errorMessage = {
  not_configured: 'La creazione musicale non è disponibile in questo momento.',
  refused:
    'Questa descrizione non si può usare (per esempio nomi di artisti reali o testi protetti). Riformulala con parole tue.',
  busy: 'Il servizio di creazione è molto richiesto. Riprova tra qualche minuto.',
  failed: 'La creazione non è riuscita e non è stata conteggiata. Riprova.',
} as const;

function enabled() {
  return Boolean(aiMusicProviderKey()) && aiMusicStorageConfigured();
}

export async function GET(request: Request) {
  const access = await requireSolcoPro(request);
  if (!access.allowed) return access.response;
  if (!enabled()) return providerUnavailable();
  const [quota, items] = await Promise.all([
    aiMusicQuota(access.user.id),
    listAiMusicCreations(access.user.id),
  ]);
  return NextResponse.json({ enabled: true, quota, items }, { headers: privateHeaders });
}

export async function POST(request: Request) {
  if (!sameOrigin(request)) {
    return NextResponse.json({ error: 'forbidden' }, { status: 403 });
  }
  const access = await requireSolcoPro(request);
  if (!access.allowed) return access.response;

  const body = await readJsonLimited(request, 16_384);
  if (!body.ok) return limitedJsonError(body);
  const parsed = createSongRequestSchema.safeParse(body.value);
  if (!parsed.success) {
    const errors: Record<string, string> = {};
    for (const issue of parsed.error.issues) {
      const field = String(issue.path[0] ?? 'prompt');
      errors[field] ??= issue.message;
    }
    return NextResponse.json(
      { error: 'invalid_prompt', errors },
      { status: 400, headers: privateHeaders },
    );
  }
  if (!enabled()) return providerUnavailable();

  const user = access.user;
  const limited = await enforceRateLimit(
    'music.generate',
    getRateLimitIdentity(user.id, request.headers),
  );
  if (limited) return limited;
  const globallyLimited = await enforceRateLimit('music.generate.global', 'global');
  if (globallyLimited) return globallyLimited;

  const reservation = await reserveAiMusicCreation(user.id, parsed.data).catch(() => undefined);
  if (reservation === undefined) {
    return NextResponse.json(
      { error: 'failed', message: errorMessage.failed },
      { status: 503, headers: privateHeaders },
    );
  }
  if (reservation === null) {
    const quota = await aiMusicQuota(user.id).catch(() => null);
    return NextResponse.json(
      {
        error: 'monthly_quota_reached',
        message: quota
          ? `Hai usato tutte le ${quota.limit} creazioni del mese incluse in ${quota.planName}. Passa a un piano superiore o aspetta il mese prossimo.`
          : 'Hai usato tutte le creazioni del mese incluse nel tuo piano.',
        quota,
      },
      { status: 429, headers: privateHeaders },
    );
  }

  const result = await generateAiMusic(parsed.data);
  if (!result.ok) {
    await releaseAiMusicCreation(reservation.id);
    return NextResponse.json(
      { error: result.error, message: errorMessage[result.error] },
      { status: errorStatus[result.error], headers: privateHeaders },
    );
  }
  const item = await storeAiMusicCreation(
    reservation.id,
    user.id,
    result.audio,
    result.mimeType,
  ).catch(() => null);
  if (!item) {
    await releaseAiMusicCreation(reservation.id);
    return NextResponse.json(
      { error: 'failed', message: errorMessage.failed },
      { status: 502, headers: privateHeaders },
    );
  }
  return NextResponse.json(
    { item, quota: reservation.quota },
    { status: 201, headers: privateHeaders },
  );
}
