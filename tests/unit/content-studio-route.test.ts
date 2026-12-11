// @polsia:user-owned
// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CONTENT_STUDIO_REQUEST_BYTES,
  type ContentStudioRequest,
  type ContentStudioSource,
} from '@/lib/contracts/content-studio';

const mocks = vi.hoisted(() => ({
  getSession: vi.fn(),
  sameOrigin: vi.fn(),
  limit: vi.fn(),
  generate: vi.fn(),
}));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/auth', () => ({ auth: { api: { getSession: mocks.getSession } } }));
vi.mock('@/lib/same-origin', () => ({ sameOrigin: mocks.sameOrigin }));
vi.mock('@/lib/business/rate-limit.server', () => ({
  enforceRateLimit: mocks.limit,
  getRateLimitIdentity: (id: string) => `user:${id}`,
}));
vi.mock('@/lib/business/content-studio.server', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/business/content-studio.server')>();
  return { ...actual, generateContentStudio: mocks.generate };
});

import { GET, POST } from '@/app/api/admin/content-studio/route';

const owner = {
  user: { id: 'admin-1', role: 'admin', email: 'bestmr12@icloud.com', emailVerified: true },
};
const payload: ContentStudioRequest = {
  provider: 'claude',
  durationSeconds: 24,
  sourceIds: ['site-player'],
  materials: [],
  objective: 'Presentare Solco',
  creativeDirection: 'Un vinile diventa interfaccia',
};

function request(body: unknown = payload, extraHeaders: Record<string, string> = {}) {
  return new Request('https://solco.test/api/admin/content-studio', {
    method: 'POST',
    headers: { origin: 'https://solco.test', 'content-type': 'application/json', ...extraHeaders },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getSession.mockResolvedValue(owner);
  mocks.sameOrigin.mockReturnValue(true);
  mocks.limit.mockResolvedValue(null);
  vi.stubEnv('ANTHROPIC_API_KEY', '');
  vi.stubEnv('ANTHROPHIC_API_KEY', '');
  vi.stubEnv('GEMINI_API_KEY', '');
  mocks.generate.mockImplementation(
    async (input: ContentStudioRequest, sources: ContentStudioSource[]) => ({
      ok: true,
      result: {
        provider: input.provider,
        model: 'claude-sonnet-5-5',
        sources,
        plan: {
          title: 'Il prossimo ascolto',
          logline: 'Un vinile rivela Solco.',
          hook: 'Segui il solco.',
          tagline: 'Un ascolto alla volta.',
          cta: 'Scopri Solco',
          caption: 'Musica, radio dal vivo e podcast.',
          aspectRatio: '9:16',
          durationSeconds: 24,
          scenes: [0, 8, 16].map((start) => ({
            start,
            end: start + 8,
            visual: 'Vinile',
            voiceover: '',
            onScreen: '',
            sound: 'Impulso',
            prompt: 'Vinile in macro',
          })),
          claims: [
            {
              text: 'Tre modi di ascoltare',
              sourceId: 'site-player',
              quote: 'Tre modi di ascoltare.',
            },
          ],
          productionNotes: ['Piano da rivedere.'],
          originalityNote: 'Metafora del vinile.',
        },
      },
    }),
  );
});
afterEach(() => vi.unstubAllEnvs());

describe('/api/admin/content-studio', () => {
  it.each([
    ['anonimo', null, 401],
    ['utente', { user: { ...owner.user, role: 'user' } }, 403],
    ['email non verificata', { user: { ...owner.user, emailVerified: false } }, 403],
    ['admin non designato', { user: { ...owner.user, email: 'other@example.test' } }, 403],
  ])('nega GET/POST a %s prima di fonti, limiti o provider', async (_label, session, status) => {
    mocks.getSession.mockResolvedValue(session);
    expect((await GET(new Request('https://solco.test/api/admin/content-studio'))).status).toBe(
      status,
    );
    expect((await POST(request())).status).toBe(status);
    expect(mocks.generate).not.toHaveBeenCalled();
    expect(mocks.limit).not.toHaveBeenCalled();
  });

  it('nega cross-origin prima di leggere la sessione o chiamare un provider', async () => {
    mocks.sameOrigin.mockReturnValue(false);
    expect((await POST(request())).status).toBe(403);
    expect(mocks.getSession).not.toHaveBeenCalled();
    expect(mocks.generate).not.toHaveBeenCalled();
  });

  it('GET espone solo fonti, stato locale e limiti con cache privata', async () => {
    const response = await GET(new Request('https://solco.test/api/admin/content-studio'));
    const body = await response.json();
    expect(response.status).toBe(200);
    expect(body.sources).toHaveLength(4);
    expect(body.providers.map((provider: { id: string }) => provider.id)).toEqual([
      'claude',
      'gemini',
    ]);
    expect(response.headers.get('cache-control')).toContain('no-store');
    expect(mocks.generate).not.toHaveBeenCalled();
  });

  it('rifiuta JSON malformato, altro content-type e corpi troppo grandi', async () => {
    expect((await POST(request(payload, { 'content-type': 'text/plain' }))).status).toBe(415);
    expect(
      (await POST(request(payload, { 'content-length': String(CONTENT_STUDIO_REQUEST_BYTES + 1) })))
        .status,
    ).toBe(413);
    expect(
      (
        await POST(
          new Request('https://solco.test/api/admin/content-studio', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: '{broken',
          }),
        )
      ).status,
    ).toBe(400);
    expect(
      (
        await POST(
          new Request('https://solco.test/api/admin/content-studio', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: ' '.repeat(CONTENT_STUDIO_REQUEST_BYTES + 1),
          }),
        )
      ).status,
    ).toBe(413);
    expect(mocks.generate).not.toHaveBeenCalled();
  });

  it('rifiuta materiale oltre limite, provider non permesso, URL e fonti sconosciute', async () => {
    for (const body of [
      { ...payload, materials: [{ title: 'Troppo lungo', text: 'x'.repeat(8_001) }] },
      { ...payload, provider: 'openai' },
      { ...payload, sourceIds: ['site-admin'] },
      { ...payload, sourceIds: ['material-0123456789abcdef'] },
      { ...payload, url: 'https://example.test/private' },
    ])
      expect((await POST(request(body))).status).toBe(400);
    expect(mocks.generate).not.toHaveBeenCalled();
    expect(mocks.limit).not.toHaveBeenCalled();
  });

  it('applica limiti per admin e globali prima della generazione', async () => {
    mocks.limit
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(Response.json({ error: 'rate_limited' }, { status: 429 }));
    const response = await POST(request());
    expect(response.status).toBe(429);
    expect(response.headers.get('cache-control')).toContain('no-store');
    expect(mocks.limit.mock.calls).toEqual([
      ['admin.content-studio', 'user:admin-1'],
      ['admin.content-studio.global', 'global'],
    ]);
    expect(mocks.generate).not.toHaveBeenCalled();
  });

  it('ritorna il piano con fonti server e mai un URL video fittizio', async () => {
    const response = await POST(request());
    const body = await response.json();
    expect(response.status).toBe(200);
    expect(body.plan.durationSeconds).toBe(24);
    expect(body.sources[0].id).toBe('site-player');
    expect(body).not.toHaveProperty('videoUrl');
    expect(mocks.generate).toHaveBeenCalledTimes(1);
    expect(response.headers.get('cache-control')).toContain('no-store');
  });

  it('restituisce errori tipizzati senza dettagli di provider o falsa bozza', async () => {
    for (const [error, status] of [
      ['not_configured', 503],
      ['invalid_model', 503],
      ['invalid_output', 502],
      ['busy', 503],
      ['refused', 422],
    ] as const) {
      mocks.generate.mockResolvedValueOnce({ ok: false, error });
      const response = await POST(request());
      expect(response.status).toBe(status);
      expect(await response.json()).not.toHaveProperty('plan');
    }
  });
});
