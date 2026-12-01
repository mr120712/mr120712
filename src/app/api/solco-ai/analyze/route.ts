// @polsia:user-owned — Solco AI: la pagina di ai.solcomusic.online chiede qui (con la sessione di
// Solcomusic) e questa route inoltra al servizio dei modelli con il segreto condiviso. Premium:
// senza quota mensile; Free con email verificata: 2 domande al mese (solco-ai-quota.server.ts).
// Per tutti: limite di frequenza e solo i modelli permessi (solco-ai-models.ts).
import 'server-only';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { enforceRateLimit, getRateLimitIdentity } from '@/lib/business/rate-limit.server';
import { readJsonLimited } from '@/lib/business/request-body.server';
import { solcoAiModelAllowed } from '@/lib/business/solco-ai-models';
import { AiAccessError, runWithSolcoAiQuota } from '@/lib/business/solco-ai-quota.server';
import { sameOrigin } from '@/lib/same-origin';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const site = 'https://ai.solcomusic.online';
const headers = {
  'Access-Control-Allow-Origin': site,
  'Access-Control-Allow-Credentials': 'true',
  'Cache-Control': 'private, no-store',
  Vary: 'Origin, Cookie',
};
const payload = z.object({
  model: z.string().min(3).max(200),
  prompt: z.string().trim().min(1).max(2000),
});
const answer = z.object({ model: z.string(), answer: z.string().min(1) });

export function OPTIONS() {
  return new Response(null, {
    status: 204,
    headers: {
      ...headers,
      'Access-Control-Allow-Headers': 'Content-Type',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
    },
  });
}

export async function POST(request: Request) {
  const respond = (data: unknown, status: number) => NextResponse.json(data, { status, headers });
  if (request.headers.get('origin') !== site && !sameOrigin(request)) {
    return respond({ detail: 'forbidden_origin' }, 403);
  }
  if (!request.headers.get('content-type')?.startsWith('application/json')) {
    return respond({ detail: 'invalid_content_type' }, 415);
  }
  const body = await readJsonLimited(request, 16 * 1024);
  const parsed = body.ok ? payload.safeParse(body.value) : null;
  if (!parsed?.success) return respond({ detail: 'invalid_request' }, 400);
  if (!solcoAiModelAllowed(parsed.data.model)) return respond({ detail: 'model_not_allowed' }, 400);
  const key = process.env.SOLCO_AI_BRIDGE_SECRET;
  // Only needed while the ai.solcomusic.online deployment is behind Vercel Authentication.
  const protection = process.env.SOLCO_AI_VERCEL_BYPASS?.trim();
  if (!key) return respond({ detail: 'bridge_unavailable' }, 503);
  try {
    const result = await runWithSolcoAiQuota(async ({ userId }) => {
      // Premium included: every question is a paid provider call.
      const limited =
        (await enforceRateLimit(
          'solco_ai.analyze',
          getRateLimitIdentity(userId, request.headers),
        )) ?? (await enforceRateLimit('solco_ai.analyze.global', 'global'));
      if (limited) throw new AiAccessError(429, 'rate_limited');
      const response = await fetch(`${site}/api/analyze`, {
        method: 'POST',
        redirect: 'error',
        cache: 'no-store',
        signal: AbortSignal.timeout(40_000),
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${key}`,
          ...(protection ? { 'x-vercel-protection-bypass': protection } : {}),
        },
        body: JSON.stringify(parsed.data),
      });
      if (!response.ok) {
        throw new AiAccessError(response.status === 429 ? 429 : 502, 'provider_unavailable');
      }
      return answer.parse(await response.json());
    });
    return respond(result, 200);
  } catch (error) {
    if (error instanceof AiAccessError) return respond({ detail: error.reason }, error.status);
    return respond({ detail: 'bridge_unavailable' }, 503);
  }
}
