// @polsia:user-owned
// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  AI_MUSIC_MONTHLY_CREATIONS,
  aiMusicBenefit,
  aiMusicPlanId,
} from '@/lib/business/ai-music-plans';
import { createSongRequestSchema, creationTitle } from '@/lib/contracts/music-generation';
import { generateAiMusic, providerCall } from '@/lib/music/ai-music-provider.server';

vi.mock('server-only', () => ({}));

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const base = {
  genre: 'jazz' as const,
  prompt: 'Serata tranquilla in un locale fumoso',
  durationSeconds: 60,
};

describe('providerCall', () => {
  it('canzone con testo: Music API con voce e il testo dell’utente', () => {
    const call = providerCall({ ...base, kind: 'song', lyrics: 'Strofa uno' }, {});
    expect(call.path).toBe('/music');
    expect(call.body.force_instrumental).toBe(false);
    expect(call.body.music_length_ms).toBe(60_000);
    expect(String(call.body.prompt)).toContain('jazz song with vocals');
    expect(String(call.body.prompt)).toContain('Strofa uno');
    expect(call.body).not.toHaveProperty('model_id');
  });

  it('strumentale, beat e colonna sonora sono senza voce', () => {
    for (const kind of ['instrumental', 'beat', 'soundtrack'] as const) {
      expect(providerCall({ ...base, kind }, {}).body.force_instrumental).toBe(true);
    }
  });

  it('effetti sonori e loop usano Sound Generation', () => {
    const sfx = providerCall({ ...base, kind: 'sfx', genre: null, durationSeconds: 5 }, {});
    expect(sfx.path).toBe('/sound-generation');
    expect(sfx.body).toMatchObject({ text: base.prompt, duration_seconds: 5, loop: false });
    const loop = providerCall({ ...base, kind: 'loop', durationSeconds: 10 }, {});
    expect(loop.body).toMatchObject({ loop: true, duration_seconds: 10 });
    expect(String(loop.body.text)).toContain('jazz music loop');
  });

  it('modello facoltativo da ELEVENLABS_MUSIC_MODEL', () => {
    const call = providerCall({ ...base, kind: 'song' }, { ELEVENLABS_MUSIC_MODEL: 'music_v2' });
    expect(call.body.model_id).toBe('music_v2');
  });
});

describe('generateAiMusic', () => {
  const req = { ...base, kind: 'instrumental' as const };

  it('senza chiave non chiama il motore', async () => {
    vi.stubEnv('ELEVENLABS_API_KEY', '');
    const fetchImpl = vi.fn();
    expect(await generateAiMusic(req, fetchImpl)).toEqual({ ok: false, error: 'not_configured' });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('restituisce l’audio e manda la chiave nell’header', async () => {
    vi.stubEnv('ELEVENLABS_API_KEY', 'xi');
    const fetchImpl = vi.fn(async () => new Response(new Uint8Array(5000), { status: 200 }));
    const result = await generateAiMusic(req, fetchImpl);
    expect(result.ok && result.audio.byteLength).toBe(5000);
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.elevenlabs.io/v1/music?output_format=mp3_44100_128');
    expect((init.headers as Record<string, string>)['xi-api-key']).toBe('xi');
  });

  it('mappa gli errori del motore', async () => {
    vi.stubEnv('ELEVENLABS_API_KEY', 'xi');
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const res = (status: number, body = '') => vi.fn(async () => new Response(body, { status }));
    expect(await generateAiMusic(req, res(401))).toEqual({ ok: false, error: 'not_configured' });
    expect(await generateAiMusic(req, res(429))).toEqual({ ok: false, error: 'busy' });
    expect(await generateAiMusic(req, res(422, '{"detail":{"status":"bad_prompt"}}'))).toEqual({
      ok: false,
      error: 'refused',
    });
    expect(await generateAiMusic(req, res(500))).toEqual({ ok: false, error: 'failed' });
    expect(await generateAiMusic(req, res(200, 'x'))).toEqual({ ok: false, error: 'failed' });
  });
});

describe('piani e contratto', () => {
  it('ogni piano a pagamento ha le sue creazioni al mese', () => {
    expect(AI_MUSIC_MONTHLY_CREATIONS).toEqual({ premium: 10, 'premium-plus': 30, family: 60 });
    expect(aiMusicPlanId('family')).toBe('family');
    expect(aiMusicPlanId('free')).toBeNull();
    expect(aiMusicBenefit('premium-plus')).toContain('30 creazioni al mese');
  });

  it('la durata dipende dal tipo', () => {
    expect(
      createSongRequestSchema.safeParse({ ...base, kind: 'sfx', durationSeconds: 31 }).success,
    ).toBe(false);
    expect(
      createSongRequestSchema.safeParse({ ...base, kind: 'song', durationSeconds: 240 }).success,
    ).toBe(true);
    expect(
      createSongRequestSchema.safeParse({ ...base, kind: 'song', durationSeconds: 241 }).success,
    ).toBe(false);
  });

  it('titolo leggibile', () => {
    expect(creationTitle('beat', 'trap', 'Beat scuro')).toBe('Base / beat · Trap — Beat scuro');
  });
});
