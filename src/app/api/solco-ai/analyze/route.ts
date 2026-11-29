import { NextResponse } from 'next/server';
import { z } from 'zod';
import { readJsonLimited } from '@/lib/business/request-body.server';
import { AiAccessError, runWithSolcoAiQuota } from '@/lib/business/solco-ai-quota.server';
import { sameOrigin } from '@/lib/same-origin';

const site = 'https://ai.solcomusic.online';
const headers = {
  'Access-Control-Allow-Origin': site,
  'Access-Control-Allow-Credentials': 'true',
  'Cache-Control': 'private, no-store',
  'Vary': 'Origin, Cookie',
};
const payload = z.object({ model: z.string().min(3).max(200), prompt: z.string().trim().min(1).max(2000) });
export const maxDuration = 60;
export function OPTIONS() {
  return new Response(null, { status: 204, headers: {
    ...headers, 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Allow-Methods': 'POST, OPTIONS',
  } });
}
export async function POST(request: Request) {
  const respond = (data: unknown, status: number) => NextResponse.json(data, {status, headers});
  if (request.headers.get('origin') !== site && !sameOrigin(request)) return respond({detail:'forbidden_origin'},403);
  if (!request.headers.get('content-type')?.startsWith('application/json')) return respond({detail:'invalid_content_type'},415);
  const body = await readJsonLimited(request, 16 * 1024);
  const parsed = body.ok && payload.safeParse(body.value);
  if (!parsed || !parsed.success) return respond({detail:'invalid_request'},400);
  const key = process.env.SOLCO_AI_BRIDGE_SECRET;
  const protection = process.env.SOLCO_AI_VERCEL_BYPASS;
  if (!key || !protection) return respond({detail:'bridge_unavailable'},503);
  try {
    const result = await runWithSolcoAiQuota(async () => {
      const response = await fetch(site + '/api/analyze', {
        method:'POST', redirect:'error', cache:'no-store', signal:AbortSignal.timeout(40000),
        headers:{'Content-Type':'application/json','Authorization':'Bearer ' + key,'x-vercel-protection-bypass':protection},
        body:JSON.stringify(parsed.data),
      });
      if (!response.ok) throw new AiAccessError(response.status === 429 ? 429 : 502, 'provider_unavailable');
      const value = z.object({model:z.string(),answer:z.string().min(1)}).parse(await response.json());
      return value;
    });
    return respond(result,200);
  } catch (error) {
    if (error instanceof AiAccessError) return respond({detail:error.reason},error.status);
    return respond({detail:'bridge_unavailable'},503);
  }
}
