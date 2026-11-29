// @polsia:user-owned
// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SessionUser } from '@/lib/require-auth';

const mocks = vi.hoisted(() => ({
  requireSolcoPro: vi.fn(),
  sameOrigin: vi.fn(),
  enforceRateLimit: vi.fn(),
  providerKey: vi.fn(),
  generate: vi.fn(),
  storageConfigured: vi.fn(),
  quota: vi.fn(),
  list: vi.fn(),
  reserve: vi.fn(),
  release: vi.fn(),
  store: vi.fn(),
}));

vi.mock('server-only', () => ({}));
vi.mock('@/lib/business/solco-pro-entitlement', () => ({
  requireSolcoPro: mocks.requireSolcoPro,
}));
vi.mock('@/lib/same-origin', () => ({ sameOrigin: mocks.sameOrigin }));
vi.mock('@/lib/business/rate-limit.server', () => ({
  enforceRateLimit: mocks.enforceRateLimit,
  getRateLimitIdentity: (id: string) => id,
}));
vi.mock('@/lib/music/ai-music-provider.server', () => ({
  aiMusicProviderKey: mocks.providerKey,
  generateAiMusic: mocks.generate,
}));
vi.mock('@/lib/music/ai-music-library.server', () => ({
  aiMusicStorageConfigured: mocks.storageConfigured,
  aiMusicQuota: mocks.quota,
  listAiMusicCreations: mocks.list,
  reserveAiMusicCreation: mocks.reserve,
  releaseAiMusicCreation: mocks.release,
  storeAiMusicCreation: mocks.store,
}));

import { GET, POST } from '@/app/api/music-generation/route';

const proUser = { id: 'pro-account', email: 'pro@solco.test' } as SessionUser;
const quota = { used: 1, limit: 10, planName: 'Premium' };
const item = {
  id: 'c1',
  kind: 'song',
  genre: 'pop',
  title: 'Canzone con voce · Pop — Estate',
  prompt: 'Una canzone estiva leggera',
  durationSeconds: 60,
  createdAt: '2026-11-29T10:00:00.000Z',
  audioUrl: '/api/music-generation/c1/audio',
};
const validBody = {
  kind: 'song',
  genre: 'pop',
  prompt: 'Una canzone estiva leggera',
  durationSeconds: 60,
};

function request(method: 'GET' | 'POST', body?: unknown, origin = 'https://solco.test') {
  return new Request('https://solco.test/api/music-generation', {
    method,
    headers: method === 'POST' ? { origin, 'content-type': 'application/json' } : undefined,
    body: method === 'POST' ? JSON.stringify(body) : undefined,
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.sameOrigin.mockReturnValue(true);
  mocks.requireSolcoPro.mockResolvedValue({ allowed: true, user: proUser });
  mocks.enforceRateLimit.mockResolvedValue(null);
  mocks.providerKey.mockReturnValue('key');
  mocks.storageConfigured.mockReturnValue(true);
  mocks.quota.mockResolvedValue(quota);
  mocks.list.mockResolvedValue([item]);
  mocks.reserve.mockResolvedValue({ id: 'c1', quota });
  mocks.generate.mockResolvedValue({
    ok: true,
    audio: new Uint8Array(2000),
    mimeType: 'audio/mpeg',
  });
  mocks.store.mockResolvedValue(item);
});

describe('API di creazione musicale', () => {
  it('nega a un visitatore non autenticato prima di esporre la libreria', async () => {
    const unauthorized = Response.json({ error: 'Unauthorized' }, { status: 401 });
    mocks.requireSolcoPro.mockResolvedValueOnce({ allowed: false, response: unauthorized });
    const response = await GET(request('GET'));
    expect(response.status).toBe(401);
    expect(mocks.list).not.toHaveBeenCalled();
  });

  it('nega a un account senza piano senza avviare una generazione', async () => {
    const forbidden = Response.json({ error: 'pro_required' }, { status: 403 });
    mocks.requireSolcoPro.mockResolvedValueOnce({ allowed: false, response: forbidden });
    const response = await POST(request('POST', validBody));
    expect(response.status).toBe(403);
    expect(mocks.reserve).not.toHaveBeenCalled();
    expect(mocks.generate).not.toHaveBeenCalled();
  });

  it('rifiuta richieste cross-origin prima di ogni controllo', async () => {
    mocks.sameOrigin.mockReturnValueOnce(false);
    const response = await POST(request('POST', validBody, 'https://altro.test'));
    expect(response.status).toBe(403);
    expect(mocks.requireSolcoPro).not.toHaveBeenCalled();
  });

  it('senza motore configurato risponde 503 e non conta nulla', async () => {
    mocks.providerKey.mockReturnValue(undefined);
    expect((await GET(request('GET'))).status).toBe(503);
    const response = await POST(request('POST', validBody));
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: 'music_provider_not_configured' });
    expect(mocks.reserve).not.toHaveBeenCalled();
  });

  it('restituisce libreria e quota', async () => {
    const response = await GET(request('GET'));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ enabled: true, quota, items: [item] });
  });

  it('valida tipo e durata con errori per campo', async () => {
    const response = await POST(
      request('POST', { ...validBody, kind: 'sfx', durationSeconds: 120, lyrics: 'la la' }),
    );
    expect(response.status).toBe(400);
    const body = await response.json();
    expect(body.errors.durationSeconds).toContain('Durata');
    expect(body.errors.lyrics).toBeDefined();
    expect(mocks.generate).not.toHaveBeenCalled();
  });

  it('crea il brano, lo salva e consuma una creazione', async () => {
    const response = await POST(request('POST', validBody));
    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({ item, quota });
    expect(mocks.store).toHaveBeenCalledWith(
      'c1',
      'pro-account',
      expect.any(Uint8Array),
      'audio/mpeg',
    );
    expect(mocks.release).not.toHaveBeenCalled();
  });

  it('con la quota del mese esaurita risponde 429 senza chiamare il motore', async () => {
    mocks.reserve.mockResolvedValueOnce(null);
    mocks.quota.mockResolvedValueOnce({ used: 10, limit: 10, planName: 'Premium' });
    const response = await POST(request('POST', validBody));
    expect(response.status).toBe(429);
    expect((await response.json()).error).toBe('monthly_quota_reached');
    expect(mocks.generate).not.toHaveBeenCalled();
  });

  it('se il motore fallisce restituisce la creazione', async () => {
    mocks.generate.mockResolvedValueOnce({ ok: false, error: 'refused' });
    const response = await POST(request('POST', validBody));
    expect(response.status).toBe(422);
    expect(mocks.release).toHaveBeenCalledWith('c1');
    expect(mocks.store).not.toHaveBeenCalled();
  });

  it('se il salvataggio fallisce restituisce la creazione', async () => {
    mocks.store.mockRejectedValueOnce(new Error('blob down'));
    const response = await POST(request('POST', validBody));
    expect(response.status).toBe(502);
    expect(mocks.release).toHaveBeenCalledWith('c1');
  });

  it('il limite di frequenza ferma la richiesta prima della prenotazione', async () => {
    mocks.enforceRateLimit.mockResolvedValueOnce(
      Response.json({ error: 'rate_limited' }, { status: 429 }),
    );
    const response = await POST(request('POST', validBody));
    expect(response.status).toBe(429);
    expect(mocks.reserve).not.toHaveBeenCalled();
  });
});
