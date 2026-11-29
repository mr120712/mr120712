// @polsia:user-owned — «Solco AI» (ai.solcomusic.online → /ai): chat con Claude tramite il Claude
// bridge sul VPS, solo per gli abbonati Premium.
import 'server-only';
import { NextResponse } from 'next/server';
import { bridgeChat, claudeBridgeConfig } from '@/lib/business/claude-bridge.server';
import { currentAccess, hasPremiumAccess } from '@/lib/business/premium-access.server';
import { enforceRateLimit, getRateLimitIdentity } from '@/lib/business/rate-limit.server';
import { limitedJsonError, readJsonLimited } from '@/lib/business/request-body.server';
import { BridgeChatRequestSchema } from '@/lib/contracts/claude-bridge';
import { getSessionUser } from '@/lib/require-auth';
import { sameOrigin } from '@/lib/same-origin';

export const dynamic = 'force-dynamic';
// The bridge call has a 100 s deadline under this limit.
export const maxDuration = 120;

const privateHeaders = { 'Cache-Control': 'private, no-store' };

/** Whether Solco AI is configured, and whether this visitor may use it (Premium only). */
export async function GET() {
  const enabled = claudeBridgeConfig() !== null;
  const access = await currentAccess();
  return NextResponse.json({ enabled, ...access }, { headers: privateHeaders });
}

const errorStatus = { not_configured: 503, busy: 503, failed: 502 } as const;
const errorMessage = {
  not_configured: 'Solco AI non è ancora attivo.',
  busy: 'Solco AI è molto richiesto in questo momento. Riprova tra poco.',
  failed: 'Solco AI non ha risposto. Riprova.',
} as const;

export async function POST(request: Request) {
  if (!sameOrigin(request)) {
    return NextResponse.json({ error: 'forbidden_origin' }, { status: 403 });
  }
  const user = await getSessionUser().catch(() => null);
  if (!user) {
    return NextResponse.json(
      { error: 'login_required', message: 'Accedi per usare Solco AI.' },
      { status: 401, headers: privateHeaders },
    );
  }
  if (!(await hasPremiumAccess(user.id))) {
    return NextResponse.json(
      { error: 'premium_required', message: 'Solco AI è incluso in Premium.' },
      { status: 402, headers: privateHeaders },
    );
  }
  const limited = await enforceRateLimit(
    'ai.bridge',
    getRateLimitIdentity(user.id, request.headers),
  );
  if (limited) return limited;
  const globallyLimited = await enforceRateLimit('ai.bridge.global', 'global');
  if (globallyLimited) return globallyLimited;

  const body = await readJsonLimited(request, 128_000);
  if (!body.ok) return limitedJsonError(body);
  const parsed = BridgeChatRequestSchema.safeParse(body.value);
  if (!parsed.success) {
    return NextResponse.json(
      { errors: { message: parsed.error.issues[0]?.message ?? 'Messaggio non valido.' } },
      { status: 400, headers: privateHeaders },
    );
  }

  const result = await bridgeChat(parsed.data.messages);
  if (!result.ok) {
    return NextResponse.json(
      { error: result.error, message: errorMessage[result.error] },
      { status: errorStatus[result.error], headers: privateHeaders },
    );
  }
  return NextResponse.json({ reply: result.reply }, { headers: privateHeaders });
}
