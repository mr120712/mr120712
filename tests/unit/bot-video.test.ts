// @polsia:user-owned — unit della funzione sperimentale /video del bot: gating (flag, chat admin),
// anti-SSRF dell'URL del worker, interpretazione AI (riserva mockata) e risoluzione del download
// (worker finto, nessuna rete reale).
// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

const mocks = vi.hoisted(() => ({ freellmapiJson: vi.fn() }));
vi.mock('@/lib/business/ai-freellmapi.server', () => ({
  freellmapiJson: mocks.freellmapiJson,
}));

import {
  botVideoAiModel,
  botVideoExperimentalEnabled,
  deleteWorkerFile,
  extractUrl,
  interpretVideoRequest,
  isAdminTelegramChat,
  requestBotVideo,
  resolveVideoDownload,
  type VideoIntent,
  WORKER_COLD_START_DETAIL,
  wakeVideoWorker,
  ytdlpServiceUrl,
} from '@/lib/business/bot-video.server';

beforeEach(() => {
  vi.clearAllMocks();
});

describe('botVideoExperimentalEnabled', () => {
  it('accesa di default; spenta solo con 0/false/off/no', () => {
    expect(botVideoExperimentalEnabled({})).toBe(true);
    expect(botVideoExperimentalEnabled({ BOT_VIDEO_EXPERIMENTAL: '1' })).toBe(true);
    expect(botVideoExperimentalEnabled({ BOT_VIDEO_EXPERIMENTAL: 'on' })).toBe(true);
    expect(botVideoExperimentalEnabled({ BOT_VIDEO_EXPERIMENTAL: '0' })).toBe(false);
    expect(botVideoExperimentalEnabled({ BOT_VIDEO_EXPERIMENTAL: 'false' })).toBe(false);
    expect(botVideoExperimentalEnabled({ BOT_VIDEO_EXPERIMENTAL: 'off' })).toBe(false);
    expect(botVideoExperimentalEnabled({ BOT_VIDEO_EXPERIMENTAL: 'no' })).toBe(false);
  });
});

describe('botVideoAiModel', () => {
  it('ritorna l’agent FreeLLMAPI scelto, o undefined (scelta automatica della riserva)', () => {
    expect(botVideoAiModel({})).toBeUndefined();
    expect(botVideoAiModel({ BOT_VIDEO_AI_MODEL: '   ' })).toBeUndefined();
    expect(botVideoAiModel({ BOT_VIDEO_AI_MODEL: 'llama-3.3-70b-versatile' })).toBe(
      'llama-3.3-70b-versatile',
    );
  });
});

describe('ytdlpServiceUrl', () => {
  it('accetta solo HTTPS pubblico; rifiuta http, localhost, IP privati, host nudi', () => {
    expect(ytdlpServiceUrl({})).toBeNull();
    expect(ytdlpServiceUrl({ YTDLP_SERVICE_URL: 'http://ytdlp.example.com' })).toBeNull();
    expect(ytdlpServiceUrl({ YTDLP_SERVICE_URL: 'https://localhost/x' })).toBeNull();
    expect(ytdlpServiceUrl({ YTDLP_SERVICE_URL: 'https://127.0.0.1/x' })).toBeNull();
    expect(ytdlpServiceUrl({ YTDLP_SERVICE_URL: 'https://10.0.0.5/x' })).toBeNull();
    expect(ytdlpServiceUrl({ YTDLP_SERVICE_URL: 'https://worker/x' })).toBeNull(); // host nudo
    expect(ytdlpServiceUrl({ YTDLP_SERVICE_URL: 'https://ytdlp.example.com/' })).toBe(
      'https://ytdlp.example.com',
    );
  });
});

describe('isAdminTelegramChat', () => {
  it('true solo per le chat in SKYNET_TELEGRAM_CHAT_IDS', () => {
    const env = { SKYNET_TELEGRAM_CHAT_IDS: '111, 222 ,333' };
    expect(isAdminTelegramChat('222', env)).toBe(true);
    expect(isAdminTelegramChat('999', env)).toBe(false);
    expect(isAdminTelegramChat('222', {})).toBe(false);
  });

  it('tollera come l’ID viene incollato: virgolette, spazi, a capo, punto e virgola', () => {
    for (const value of ['"222"', " '222' ", '111;222', '111\n222', '111 222', '`222`,']) {
      expect(isAdminTelegramChat('222', { SKYNET_TELEGRAM_CHAT_IDS: value }), value).toBe(true);
    }
    // I gruppi hanno ID negativi; un valore non numerico (username, vuoto) non autorizza nessuno.
    expect(isAdminTelegramChat('-100123', { SKYNET_TELEGRAM_CHAT_IDS: '-100123' })).toBe(true);
    expect(isAdminTelegramChat('222', { SKYNET_TELEGRAM_CHAT_IDS: '@utente222' })).toBe(false);
    expect(isAdminTelegramChat('', { SKYNET_TELEGRAM_CHAT_IDS: ' , ' })).toBe(false);
  });
});

describe('extractUrl', () => {
  it('estrae il primo http(s) o null', () => {
    expect(extractUrl('guarda https://youtu.be/abc che bello')).toBe('https://youtu.be/abc');
    expect(extractUrl('nessun link qui')).toBeNull();
  });
});

describe('interpretVideoRequest', () => {
  it('con un URL non chiama l’AI e lo usa direttamente', async () => {
    const intent = await interpretVideoRequest('scarica https://youtu.be/abc grazie', {});
    expect(intent.url).toBe('https://youtu.be/abc');
    expect(intent.query).toBeNull();
    expect(mocks.freellmapiJson).not.toHaveBeenCalled();
  });

  it('senza URL usa l’AI per query + titolo', async () => {
    mocks.freellmapiJson.mockResolvedValue({
      query: 'maneskin sanremo 2021',
      title: 'Måneskin — Sanremo 2021',
    });
    const intent = await interpretVideoRequest('quel video dei maneskin a sanremo', {});
    expect(intent.url).toBeNull();
    expect(intent.query).toBe('maneskin sanremo 2021');
    expect(intent.title).toBe('Måneskin — Sanremo 2021');
  });

  it('usa l’agent FreeLLMAPI scelto (BOT_VIDEO_AI_MODEL) nella chiamata AI', async () => {
    mocks.freellmapiJson.mockResolvedValue({ query: 'x', title: 'y' });
    await interpretVideoRequest('un video', { BOT_VIDEO_AI_MODEL: 'gpt-oss-120b' });
    expect(mocks.freellmapiJson).toHaveBeenCalledWith(
      expect.objectContaining({ model: 'gpt-oss-120b' }),
    );
  });

  it('senza modello scelto, lascia decidere alla riserva (model undefined)', async () => {
    mocks.freellmapiJson.mockResolvedValue({ query: 'x', title: 'y' });
    await interpretVideoRequest('un video', {});
    expect(mocks.freellmapiJson).toHaveBeenCalledWith(
      expect.objectContaining({ model: undefined }),
    );
  });

  it('se l’AI fallisce, ricade sul testo grezzo', async () => {
    mocks.freellmapiJson.mockRejectedValue(new Error('reserve down'));
    const intent = await interpretVideoRequest('un video qualsiasi', {});
    expect(intent).toEqual({ url: null, query: 'un video qualsiasi', title: 'un video qualsiasi' });
  });
});

describe('resolveVideoDownload', () => {
  const env = { YTDLP_SERVICE_URL: 'https://ytdlp.example.com', YTDLP_SERVICE_KEY: 'k' };
  const intent: VideoIntent = { url: 'https://youtu.be/abc', query: null, title: 'Video' };

  it('senza worker configurato → not_configured', async () => {
    expect(await resolveVideoDownload(intent, {}, vi.fn())).toEqual({ status: 'not_configured' });
  });

  it('worker ok → ok con mediaUrl + titolo; chiama /download con url e Bearer', async () => {
    const fetchMock = vi.fn(
      async (_url: RequestInfo | URL, _init?: RequestInit) =>
        new Response(
          JSON.stringify({
            url: 'https://cdn.example.com/v.mp4',
            title: 'Bel video',
            ext: 'mp4',
            durationSeconds: 90,
            filesize: 1_048_576,
          }),
          { status: 200 },
        ),
    );
    const out = await resolveVideoDownload(intent, env, fetchMock as unknown as typeof fetch);
    expect(out).toEqual({
      status: 'ok',
      result: {
        mediaUrl: 'https://cdn.example.com/v.mp4',
        title: 'Bel video',
        ext: 'mp4',
        durationSeconds: 90,
        filesize: 1_048_576,
      },
    });
    const call = fetchMock.mock.calls[0];
    expect(call?.[0]).toBe('https://ytdlp.example.com/download');
    const init = call?.[1] as RequestInit | undefined;
    expect(init?.headers).toMatchObject({ authorization: 'Bearer k' });
    expect(JSON.parse(String(init?.body))).toMatchObject({ url: 'https://youtu.be/abc' });
  });

  it('worker HTTP 500 → failed', async () => {
    const fetchMock = vi.fn(async () => new Response('x', { status: 500 }));
    expect(
      (await resolveVideoDownload(intent, env, fetchMock as unknown as typeof fetch)).status,
    ).toBe('failed');
  });

  it('codici d’errore del worker → il dettaglio dice il rimedio, non un generico HTTP 502', async () => {
    const failure = async (status: number, body: unknown) => {
      const fetchMock = vi.fn(async () => new Response(JSON.stringify(body), { status }));
      const out = await resolveVideoDownload(intent, env, fetchMock as unknown as typeof fetch);
      return out.status === 'failed' ? out.detail : `unexpected:${out.status}`;
    };

    const botCheck = await failure(502, { detail: 'youtube_bot_check' });
    expect(botCheck).toContain('controllo anti-bot');
    // La prima leva proposta è quella gratuita che non chiede nulla all'owner; poi proxy e cookie.
    expect(botCheck).toContain('YTDLP_WARP=1');
    expect(botCheck).toContain('YTDLP_COOKIES');
    expect(botCheck).toContain('YTDLP_PROXY');
    // WARP acceso: se è fermato anche lui, o se non era pronto, il messaggio non dice più «accendilo».
    const viaWarp = await failure(502, { detail: 'youtube_bot_check+warp' });
    expect(viaWarp).toContain('anche uscendo da Cloudflare WARP');
    expect(viaWarp).toContain('YTDLP_COOKIES');
    expect(viaWarp).not.toContain('YTDLP_WARP');
    const warpAndCookies = await failure(502, { detail: 'youtube_bot_check+cookies+warp' });
    expect(warpAndCookies).toContain('riesporta cookies.txt');
    const warpDown = await failure(502, { detail: 'youtube_bot_check+warp_down' });
    expect(warpDown).toContain('non era pronta');
    expect(warpDown).toContain('riprova tra un minuto');
    expect(warpDown).not.toContain('YTDLP_');
    // Con una leva GIÀ attiva sul worker il consiglio cambia: non «impostala», ma cosa non va in quella.
    const viaProxy = await failure(502, { detail: 'youtube_bot_check+proxy' });
    expect(viaProxy).toContain('anche passando dal proxy');
    expect(viaProxy).toContain('residenziale');
    expect(viaProxy).not.toContain('YTDLP_PROXY');
    const withCookies = await failure(502, { detail: 'youtube_bot_check+cookies' });
    expect(withCookies).toContain('riesporta cookies.txt');
    expect(withCookies).toContain('YTDLP_PROXY');
    const withBoth = await failure(502, { detail: 'youtube_bot_check+cookies+proxy' });
    expect(withBoth).toContain('anche con i cookie e il proxy');
    expect(withBoth).not.toContain('imposta');
    // Proxy configurato male: il messaggio dice quale parte controllare.
    expect(await failure(502, { detail: 'proxy_unreachable' })).toContain('host e porta');
    expect(await failure(502, { detail: 'proxy_error' })).toContain('utente e password');
    expect(await failure(502, { detail: 'rate_limited' })).toContain('troppe richieste');
    expect(await failure(502, { detail: 'login_required' })).toContain('YTDLP_COOKIES');
    expect(await failure(502, { detail: 'unavailable' })).toContain('non è disponibile');
    expect(await failure(502, { detail: 'media_unavailable' })).toContain(
      'riprova tra qualche minuto',
    );
    expect(await failure(413, { detail: 'file too large or not downloadable' })).toContain(
      'troppo grande',
    );
    // Chiave diversa fra i due lati (401) e worker senza chiave (503): errori di configurazione.
    expect(await failure(401, { detail: 'unauthorized' })).toContain('stesso valore');
    expect(await failure(503, { detail: 'worker not configured: set WORKER_API_KEY' })).toContain(
      'WORKER_API_KEY',
    );
    // Errore generico di yt-dlp: suggerisce di riprovare e, se si ripete, di aggiornare yt-dlp.
    expect(await failure(502, { detail: 'download failed' })).toContain('aggiornare yt-dlp');
    expect(await failure(502, { detail: 'extraction failed' })).toContain('aggiornare yt-dlp');
    // 502 senza JSON: è la piattaforma del worker (processo interrotto), non yt-dlp.
    const gateway = async (status: number) => {
      const fetchMock = vi.fn(async () => new Response('<html>Bad Gateway</html>', { status }));
      const out = await resolveVideoDownload(intent, env, fetchMock as unknown as typeof fetch);
      return out.status === 'failed' ? out.detail : `unexpected:${out.status}`;
    };
    expect(await gateway(502)).toContain('si è interrotto durante il download');
    // Codice sconosciuto → resta lo stato HTTP, come prima.
    expect(await failure(502, { detail: 'altro errore' })).toBe('il servizio ha risposto HTTP 502');
    expect(await failure(500, 'x')).toBe('il servizio ha risposto HTTP 500');
    // Un `detail` non stringa (es. errori di validazione FastAPI) non rompe nulla.
    expect(await failure(422, { detail: [{ msg: 'field required' }] })).toBe(
      'il servizio ha risposto HTTP 422',
    );
  });

  it('rete che cade → failed', async () => {
    const fetchMock = vi.fn(async () => {
      throw new Error('ECONNRESET');
    });
    expect(
      (await resolveVideoDownload(intent, env, fetchMock as unknown as typeof fetch)).status,
    ).toBe('failed');
  });

  it('corpo non valido (url mancante) → failed', async () => {
    const fetchMock = vi.fn(
      async () => new Response(JSON.stringify({ title: 'x' }), { status: 200 }),
    );
    expect(
      (await resolveVideoDownload(intent, env, fetchMock as unknown as typeof fetch)).status,
    ).toBe('failed');
  });

  it('risposta senza filesize (modalità extract) → filesize null', async () => {
    const fetchMock = vi.fn(
      async () =>
        new Response(JSON.stringify({ url: 'https://cdn.example.com/x.mp4', title: 'X' }), {
          status: 200,
        }),
    );
    const out = await resolveVideoDownload(intent, env, fetchMock as unknown as typeof fetch);
    expect(out.status).toBe('ok');
    if (out.status === 'ok') expect(out.result.filesize).toBeNull();
  });
});

describe('requestBotVideo: il worker gratuito che dorme', () => {
  const env = { YTDLP_SERVICE_URL: 'https://ytdlp.example.com', YTDLP_SERVICE_KEY: 'k' };
  const timeout = () =>
    Promise.reject(Object.assign(new Error('timeout'), { name: 'TimeoutError' }));
  const done = (body: unknown = { url: 'https://cdn.example.com/v.mp4', title: 'V' }) =>
    Promise.resolve(new Response(JSON.stringify(body), { status: 200 }));

  it('sveglia il worker con GET /health (senza chiave) in parallelo alla richiesta', async () => {
    const calls: { url: string; auth?: string; method?: string }[] = [];
    const fetchMock = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      calls.push({
        url: String(url),
        method: init?.method,
        auth: (init?.headers as Record<string, string>)?.authorization,
      });
      return String(url).endsWith('/health') ? new Response('{}') : done();
    });
    const out = await requestBotVideo(
      'https://youtu.be/abc',
      env,
      fetchMock as unknown as typeof fetch,
    );
    expect(out.status).toBe('ok');
    const health = calls.find((c) => c.url === 'https://ytdlp.example.com/health');
    expect(health).toBeDefined();
    expect(health?.auth).toBeUndefined(); // /health è pubblico: la chiave non viaggia
    expect(calls.some((c) => c.url.endsWith('/download') && c.method === 'POST')).toBe(true);
  });

  it('download scaduto mentre il worker si svegliava → messaggio di avvio a freddo', async () => {
    const fetchMock = vi.fn(async (url: RequestInfo | URL) =>
      String(url).endsWith('/health') ? new Promise<Response>(() => {}) : timeout(),
    );
    const out = await requestBotVideo(
      'https://youtu.be/abc',
      env,
      fetchMock as unknown as typeof fetch,
      200, // budget minimo: niente secondo tentativo, il worker non si sveglia mai
    );
    expect(out).toEqual({ status: 'failed', detail: WORKER_COLD_START_DETAIL });
  });

  it('worker addormentato: aspetta il risveglio e riprova da solo il download', async () => {
    vi.useFakeTimers();
    try {
      let downloads = 0;
      const fetchMock = vi.fn(async (url: RequestInfo | URL) => {
        if (String(url).endsWith('/health')) {
          // Il risveglio dura 20 s (avvio a freddo di Render).
          return new Promise<Response>((r) => setTimeout(() => r(new Response('{}')), 20_000));
        }
        downloads += 1;
        return downloads === 1 ? timeout() : done();
      });
      const pending = requestBotVideo(
        'https://youtu.be/abc',
        env,
        fetchMock as unknown as typeof fetch,
      );
      await vi.advanceTimersByTimeAsync(25_000);
      const out = await pending;
      expect(out.status).toBe('ok');
      expect(downloads).toBe(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('il secondo tentativo scade anche lui → messaggio di avvio a freddo', async () => {
    vi.useFakeTimers();
    try {
      const fetchMock = vi.fn(async (url: RequestInfo | URL) =>
        String(url).endsWith('/health')
          ? new Promise<Response>((r) => setTimeout(() => r(new Response('{}')), 20_000))
          : timeout(),
      );
      const pending = requestBotVideo(
        'https://youtu.be/abc',
        env,
        fetchMock as unknown as typeof fetch,
      );
      await vi.advanceTimersByTimeAsync(25_000);
      expect(await pending).toEqual({ status: 'failed', detail: WORKER_COLD_START_DETAIL });
      expect(fetchMock.mock.calls.filter(([u]) => String(u).endsWith('/download'))).toHaveLength(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('worker sveglio (health veloce) ma download scaduto → resta il messaggio di timeout', async () => {
    const fetchMock = vi.fn(async (url: RequestInfo | URL) =>
      String(url).endsWith('/health') ? new Response('{}') : timeout(),
    );
    const out = await requestBotVideo(
      'https://youtu.be/abc',
      env,
      fetchMock as unknown as typeof fetch,
    );
    expect(out).toEqual({
      status: 'failed',
      detail: 'il servizio di download non ha risposto in tempo',
    });
  });

  it('senza worker configurato non sveglia nulla', async () => {
    const fetchMock = vi.fn();
    expect(await wakeVideoWorker({}, fetchMock as unknown as typeof fetch)).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('deleteWorkerFile', () => {
  const env = { YTDLP_SERVICE_URL: 'https://worker.example.com', YTDLP_SERVICE_KEY: 'k' };
  const NAME = `${'f'.repeat(32)}.mp4`;

  it('DELETE /file/<nome> con la chiave, true se il worker conferma', async () => {
    const fetchImpl = vi.fn(async () => Response.json({ deleted: 1 }));
    expect(await deleteWorkerFile(NAME, env, fetchImpl as unknown as typeof fetch)).toBe(true);
    expect(fetchImpl).toHaveBeenCalledWith(
      `https://worker.example.com/file/${NAME}`,
      expect.objectContaining({ method: 'DELETE', headers: { authorization: 'Bearer k' } }),
    );
  });

  it('nomi non generati dal worker, nessun worker o errore di rete → false, mai throw', async () => {
    const fetchImpl = vi.fn(async () => {
      throw new Error('rete');
    });
    const f = fetchImpl as unknown as typeof fetch;
    expect(await deleteWorkerFile('../app.py', env, f)).toBe(false);
    expect(await deleteWorkerFile(null, env, f)).toBe(false);
    expect(await deleteWorkerFile(NAME, {}, f)).toBe(false);
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(await deleteWorkerFile(NAME, env, f)).toBe(false);
  });
});
