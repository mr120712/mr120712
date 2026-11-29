// @polsia:user-owned
// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  sameOrigin: vi.fn(),
  enforceRateLimit: vi.fn(),
  premium: true,
  caller: { userId: 'u1', premium: true },
}));

vi.mock('server-only', () => ({}));
vi.mock('@/lib/same-origin', () => ({ sameOrigin: mocks.sameOrigin }));
vi.mock('@/lib/business/rate-limit.server', () => ({
  enforceRateLimit: mocks.enforceRateLimit,
  getRateLimitIdentity: (id: string) => id,
}));
vi.mock('@/lib/business/solco-ai-quota.server', async () => {
  class AiAccessError extends Error {
    constructor(
      readonly status: number,
      readonly reason: string,
    ) {
      super(reason);
    }
  }
  return {
    AiAccessError,
    runWithSolcoAiQuota: (generate: (c: typeof mocks.caller) => Promise<unknown>) =>
      generate(mocks.caller),
  };
});

import { OPTIONS, POST } from '@/app/api/solco-ai/analyze/route';

const AI = 'https://ai.solcomusic.online';

function post(body: unknown, origin = AI) {
  return new Request('https://www.solcomusic.online/api/solco-ai/analyze', {
    method: 'POST',
    headers: { origin, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

const fetchMock = vi.fn();

beforeEach(() => {
  vi.resetAllMocks();
  vi.unstubAllEnvs();
  vi.stubEnv('SOLCO_AI_BRIDGE_SECRET', 'shared');
  vi.stubEnv('SOLCO_AI_VERCEL_BYPASS', '');
  vi.stubEnv('SOLCO_AI_ALLOWED_MODELS', '');
  vi.stubGlobal('fetch', fetchMock);
  mocks.sameOrigin.mockReturnValue(false);
  mocks.enforceRateLimit.mockResolvedValue(null);
  fetchMock.mockResolvedValue(Response.json({ model: 'anthropic/claude-haiku-5-5', answer: 'Ok' }));
});

describe('/api/solco-ai/analyze', () => {
  it('CORS: solo ai.solcomusic.online, con le credenziali', () => {
    const res = OPTIONS();
    expect(res.headers.get('access-control-allow-origin')).toBe(AI);
    expect(res.headers.get('access-control-allow-credentials')).toBe('true');
  });

  it('rifiuta le altre origini', async () => {
    const res = await POST(
      post({ model: 'anthropic/claude-haiku-5-5', prompt: 'x' }, 'https://evil.test'),
    );
    expect(res.status).toBe(403);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('rifiuta i modelli non permessi', async () => {
    const res = await POST(post({ model: 'anthropic/claude-opus-5-5', prompt: 'x' }));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ detail: 'model_not_allowed' });
  });

  it('senza segreto condiviso risponde 503', async () => {
    vi.stubEnv('SOLCO_AI_BRIDGE_SECRET', '');
    const res = await POST(post({ model: 'anthropic/claude-haiku-5-5', prompt: 'x' }));
    expect(res.status).toBe(503);
  });

  it('inoltra al servizio di ai con il segreto, senza bypass se non impostato', async () => {
    const res = await POST(post({ model: 'anthropic/claude-haiku-5-5', prompt: 'Ciao' }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ model: 'anthropic/claude-haiku-5-5', answer: 'Ok' });
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(`${AI}/api/analyze`);
    const headers = init.headers as Record<string, string>;
    expect(headers.Authorization).toBe('Bearer shared');
    expect(headers).not.toHaveProperty('x-vercel-protection-bypass');
  });

  it('il limite di frequenza vale anche per i Premium', async () => {
    mocks.enforceRateLimit.mockResolvedValueOnce(Response.json({}, { status: 429 }));
    const res = await POST(post({ model: 'anthropic/claude-haiku-5-5', prompt: 'x' }));
    expect(res.status).toBe(429);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
