// @polsia:user-owned
// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

// after() fuori da una richiesta Next lancia: qui raccogliamo i lavori e li aspettiamo in post().
const backgroundTasks = vi.hoisted(() => [] as Promise<unknown>[]);
vi.mock('next/server', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/server')>()),
  after: (task: () => Promise<unknown>) => {
    backgroundTasks.push(task());
  },
}));

const mocks = vi.hoisted(() => ({
  env: { TELEGRAM_WEBHOOK_SECRET: 'sec' as string | undefined, TELEGRAM_BOT_TOKEN: 'tok' },
  configured: true,
  /** Interruttore della libreria pubblica (src/lib/features.ts): spenta come in produzione. */
  publicUploads: false,
  send: vi.fn(async (_chatId?: string, _text?: string, _options?: unknown) => true),
  ensureCode: vi.fn(async (_userId?: string) => 'ABC123'),
  consume: vi.fn(),
  readJson: vi.fn(),
  deleteMany: vi.fn(async () => ({})),
  upsert: vi.fn(async () => ({})),
  findUnique: vi.fn(),
  findUser: vi.fn(),
  enforceRateLimit: vi.fn(),
  botSearch: vi.fn(async (_query?: string) => [] as unknown[]),
  sendAudio: vi.fn(async (_chatId?: string, _audio?: string | File, _opts?: unknown) => true),
  listUploads: vi.fn(async (_userId?: string) => [] as Array<{ id: string; title: string }>),
  getUpload: vi.fn(
    async (_userId?: string, _id?: string) =>
      null as { blobUrl: string; title: string; mimeType: string } | null,
  ),
  answerCallback: vi.fn(async (_id?: string) => undefined),
  askSkynet: vi.fn(),
  findCreators: vi.fn(),
  suggestCreators: vi.fn(),
  igConfig: vi.fn(),
  /** Se impostato, sostituisce requestBotVideo (altrimenti resta quello vero). */
  requestBotVideo: null as null | ((input: string) => Promise<unknown>),
  importMp3: vi.fn(),
  sendVideo: vi.fn(async (_chatId?: string, _url?: string, _opts?: unknown) => true),
  copyAttachment: vi.fn(async (_chatId?: string, _messageId?: number) => true),
  deleteWorkerFile: vi.fn(async (_name: string | null) => true),
  publishFeatured: vi.fn(),
  checkManifests: vi.fn(async () => null as string | null),
  previewRepair: vi.fn(),
  applyRepair: vi.fn(),
  answerSupport: vi.fn(async (_input: unknown) => 'Risposta dell’assistenza.'),
}));

vi.mock('@/lib/env', () => ({ env: mocks.env }));
vi.mock('@/lib/features', () => ({ publicUploadsEnabled: () => mocks.publicUploads }));
vi.mock('@/lib/business/rate-limit.server', () => ({ enforceRateLimit: mocks.enforceRateLimit }));
vi.mock('@/lib/music/bot-search.server', () => ({ botSearch: mocks.botSearch }));
vi.mock('@/lib/music/public-uploads.server', () => ({
  listMyPublicUploads: mocks.listUploads,
  getOwnUploadForDownload: mocks.getUpload,
}));
vi.mock('@/lib/business/bot-video.server', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/business/bot-video.server')>();
  return {
    ...actual,
    requestBotVideo: (input: string) =>
      mocks.requestBotVideo ? mocks.requestBotVideo(input) : actual.requestBotVideo(input),
    deleteWorkerFile: mocks.deleteWorkerFile,
  };
});
vi.mock('@/lib/business/bot-video-mp3.server', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/business/bot-video-mp3.server')>()),
  importBotVideoAsMp3: mocks.importMp3,
}));
vi.mock('@/lib/business/bot-featured.server', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/business/bot-featured.server')>();
  return {
    ...actual,
    checkFeaturedManifests: mocks.checkManifests,
    publishBotVideoAsFeatured: mocks.publishFeatured,
  };
});
vi.mock('@/lib/business/featured-repair.server', () => ({
  previewFeaturedRepair: mocks.previewRepair,
  applyFeaturedRepair: mocks.applyRepair,
}));
vi.mock('@/lib/business/telegram-support.server', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/business/telegram-support.server')>();
  return { ...actual, answerTelegramSupport: mocks.answerSupport };
});
vi.mock('@/lib/business/solco-support-agent.server', () => ({ runSupportAgent: vi.fn() }));
vi.mock('@/lib/admin/featured-catalog-refresh.server', () => ({
  refreshFeaturedCatalogNow: vi.fn(),
}));
vi.mock('@/lib/business/telegram-bot.server', () => ({
  telegramMenuUrl: () => 'https://solco.test',
  sendTelegramVideo: mocks.sendVideo,
  copyTelegramAttachment: mocks.copyAttachment,
  sendTelegramMessage: mocks.send,
  sendTelegramAudio: mocks.sendAudio,
  isTelegramBotConfigured: () => mocks.configured,
  inviteLinkForCode: (code: string) => `https://solco.test/invito/${code}`,
  escapeTelegramHtml: (s: string) => s,
  inviteKeyboard: () => ({ kind: 'invite' }),
  miniAppKeyboard: () => ({ kind: 'mini' }),
  searchKeyboard: () => ({ kind: 'search' }),
  menuKeyboard: () => ({ kind: 'menu' }),
  answerTelegramCallback: mocks.answerCallback,
  TELEGRAM_EFFECT_PARTY: 'effect-party',
  TELEGRAM_EFFECT_THUMBS_UP: 'effect-thumbs-up',
  TELEGRAM_MENU_CALLBACKS: {
    'menu:cerca': '/cerca',
    'menu:scarica': '/scarica',
  },
}));
vi.mock('@/lib/business/rewards.server', () => ({ ensureReferralCode: mocks.ensureCode }));
vi.mock('@/lib/skynet/chat.server', () => ({ askSkynet: mocks.askSkynet }));
vi.mock('@/lib/business/instagram-finder.server', () => ({
  findInstagramCreators: mocks.findCreators,
  suggestInstagramCreatorsWithoutApi: mocks.suggestCreators,
}));
vi.mock('@/lib/business/instagram-graph.server', () => ({ instagramGraphConfig: mocks.igConfig }));
vi.mock('@/lib/business/telegram-link', () => ({ consumeTelegramLinkChallenge: mocks.consume }));
vi.mock('@/lib/business/request-body.server', () => ({ readJsonLimited: mocks.readJson }));
vi.mock('@/lib/db', () => ({
  prisma: {
    telegramAccountLink: {
      deleteMany: mocks.deleteMany,
      upsert: mocks.upsert,
      findUnique: mocks.findUnique,
    },
    user: { findUnique: mocks.findUser },
  },
}));

import { POST } from '@/app/api/telegram/webhook/route';

/** Come Telegram: la risposta arriva subito; poi aspettiamo il lavoro fatto in after(). */
async function post(request: Request) {
  const response = await POST(request);
  await Promise.all(backgroundTasks.splice(0));
  return response;
}

function req(update: unknown, secretHeader: string | null = 'sec') {
  mocks.readJson.mockResolvedValue({ ok: true, value: update });
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (secretHeader !== null) headers['x-telegram-bot-api-secret-token'] = secretHeader;
  return new Request('https://solco.test/api/telegram/webhook', {
    method: 'POST',
    headers,
    body: '{}',
  });
}
const msg = (text: string) => ({
  message: { text, chat: { id: 123, type: 'private' }, from: { username: 'u' } },
});
const groupMsg = (text: string) => ({
  message: { text, chat: { id: 123, type: 'supergroup' }, from: { username: 'u' } },
});
const callbackUpdate = (data: string, type: 'private' | 'supergroup' = 'private') => ({
  callback_query: {
    id: 'cb-1',
    data,
    from: { username: 'u' },
    message: { chat: { id: 123, type } },
  },
});

function lastSend() {
  const call = mocks.send.mock.calls[0];
  return {
    text: String(call?.[1] ?? ''),
    options: (call?.[2] ?? {}) as { parseMode?: string; replyMarkup?: unknown },
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.env.TELEGRAM_WEBHOOK_SECRET = 'sec';
  mocks.configured = true;
  mocks.publicUploads = false;
  mocks.send.mockResolvedValue(true);
  mocks.copyAttachment.mockResolvedValue(true);
  mocks.ensureCode.mockResolvedValue('ABC123');
  mocks.findUnique.mockResolvedValue(null);
  mocks.findUser.mockResolvedValue(null);
  mocks.consume.mockResolvedValue(null);
  mocks.enforceRateLimit.mockResolvedValue(null);
  mocks.botSearch.mockResolvedValue([]);
  mocks.sendAudio.mockResolvedValue(true);
  mocks.listUploads.mockResolvedValue([]);
  mocks.getUpload.mockResolvedValue(null);
  mocks.answerCallback.mockResolvedValue(undefined);
});

describe('POST /api/telegram/webhook (bot)', () => {
  it('404 se il bot non è configurato', async () => {
    mocks.configured = false;
    expect((await post(req(msg('/codice')))).status).toBe(404);
    expect(mocks.send).not.toHaveBeenCalled();
  });

  it('404 se manca il webhook secret', async () => {
    mocks.env.TELEGRAM_WEBHOOK_SECRET = undefined;
    expect((await post(req(msg('/codice')))).status).toBe(404);
  });

  it('401 con secret header errato', async () => {
    expect((await post(req(msg('/codice'), 'altro'))).status).toBe(401);
    expect(mocks.send).not.toHaveBeenCalled();
  });

  it('401 con secret di lunghezza diversa (confronto a tempo costante non lancia)', async () => {
    expect((await post(req(msg('/codice'), 'x'))).status).toBe(401);
    expect(mocks.send).not.toHaveBeenCalled();
  });

  it('oltre il rate-limit per chat: scarta (200, nessuna elaborazione)', async () => {
    mocks.enforceRateLimit.mockResolvedValue(new Response('slow down', { status: 429 }));
    mocks.findUnique.mockResolvedValue({ userId: 'user-1' });
    const res = await post(req(msg('/codice')));
    expect(res.status).toBe(200);
    expect(mocks.send).not.toHaveBeenCalled();
    expect(mocks.ensureCode).not.toHaveBeenCalled();
    expect(mocks.enforceRateLimit).toHaveBeenCalledWith('telegram.webhook', 'tg:123');
  });

  it('/start da utente collegato: il menu con i pulsanti (niente più codice di invito)', async () => {
    mocks.findUnique.mockResolvedValue({ userId: 'user-1' });
    const res = await post(req(msg('/start')));
    expect(res.status).toBe(200);
    expect(mocks.ensureCode).not.toHaveBeenCalled();
    const { text, options } = lastSend();
    expect(text).toContain('Menu Solco');
    expect(text).not.toMatch(/invit/i);
    expect(options.replyMarkup).toEqual({ kind: 'menu' });
  });

  it('/codice e /invita non esistono più: risposta generica, senza codice', async () => {
    mocks.findUnique.mockResolvedValue({ userId: 'user-1' });
    for (const command of ['/codice', '/invita', '/invito']) {
      mocks.send.mockClear();
      const res = await post(req(msg(command)));
      expect(res.status).toBe(200);
      const { text } = lastSend();
      expect(text).toContain('/cerca lofi');
      expect(text).not.toContain('codice');
    }
    expect(mocks.ensureCode).not.toHaveBeenCalled();
  });

  it('/start da utente NON collegato: invito a collegarsi + tastiera Apri Solco', async () => {
    const res = await post(req(msg('/start')));
    expect(res.status).toBe(200);
    const { text, options } = lastSend();
    expect(text).toContain('collegare il tuo account');
    expect(options.replyMarkup).toEqual({ kind: 'mini' });
  });

  it('/help: messaggio di aiuto in HTML', async () => {
    await post(req(msg('/help')));
    const { text, options } = lastSend();
    expect(text).toContain('Ecco cosa posso fare');
    expect(options.parseMode).toBe('HTML');
  });

  it('/start <token> valido: collega l’account e mostra il menu', async () => {
    mocks.consume.mockResolvedValue('user-9');
    await post(req(msg('/start tok123')));
    expect(mocks.deleteMany).toHaveBeenCalled();
    expect(mocks.upsert).toHaveBeenCalled();
    expect(mocks.ensureCode).not.toHaveBeenCalled();
    const { text, options } = lastSend();
    expect(text).toContain('Account collegato');
    expect(options.replyMarkup).toEqual({ kind: 'menu' });
  });

  it('/cerca <parole>: cerca CC e risponde con i risultati + tastiera di ascolto', async () => {
    mocks.botSearch.mockResolvedValue([
      {
        kind: 'audius',
        key: 'audius:1',
        score: 100,
        track: { title: 'Alba', artistName: 'Artista' },
        youtubeAlternative: null,
      },
      { kind: 'radio', key: 'radio:1', score: 80, station: { name: 'Indie FM' } },
    ]);
    await post(req(msg('/cerca lofi')));
    expect(mocks.botSearch).toHaveBeenCalledWith('lofi');
    const { text, options } = lastSend();
    expect(text).toContain('Alba');
    expect(text).toContain('Indie FM');
    expect(options.parseMode).toBe('HTML');
    expect(options.replyMarkup).toEqual({ kind: 'search' });
  });

  it('/cerca: tronca titoli lunghi (resta sotto il limite di 4096 di Telegram)', async () => {
    const longTitle = 'A'.repeat(400);
    mocks.botSearch.mockResolvedValue([
      {
        kind: 'audius',
        key: 'audius:1',
        score: 100,
        track: { title: longTitle, artistName: 'X' },
        youtubeAlternative: null,
      },
    ]);
    await post(req(msg('/cerca test')));
    const { text } = lastSend();
    expect(text).not.toContain(longTitle);
    expect(text).toContain('…');
    expect(text.length).toBeLessThan(4096);
  });

  it('/cerca senza parole: mostra l’uso, non cerca', async () => {
    await post(req(msg('/cerca')));
    expect(mocks.botSearch).not.toHaveBeenCalled();
    expect(lastSend().text).toContain('/cerca parole');
  });

  it('/cerca senza risultati: lo dice, non cerca a vuoto', async () => {
    mocks.botSearch.mockResolvedValue([]);
    await post(req(msg('/cerca xyzqwkk')));
    expect(mocks.botSearch).toHaveBeenCalledWith('xyzqwkk');
    expect(lastSend().text).toContain('Nessun brano');
  });

  it('/menu: mostra il menu con la tastiera dei pulsanti', async () => {
    await post(req(msg('/menu')));
    const { text, options } = lastSend();
    expect(text).toContain('Menu');
    expect(options.parseMode).toBe('HTML');
    expect(options.replyMarkup).toEqual({ kind: 'menu' });
  });

  it('callback menu:codice (vecchi menu già inviati): chiude lo spinner e non invia codici', async () => {
    mocks.findUnique.mockResolvedValue({ userId: 'user-1' });
    const res = await post(req(callbackUpdate('menu:codice')));
    expect(res.status).toBe(200);
    expect(mocks.answerCallback).toHaveBeenCalledWith('cb-1');
    expect(mocks.ensureCode).not.toHaveBeenCalled();
    expect(mocks.send).not.toHaveBeenCalled();
  });

  it('callback menu:scarica in un gruppo: la guardia chat-privata rifiuta (niente brani)', async () => {
    mocks.findUnique.mockResolvedValue({ userId: 'user-1' });
    mocks.listUploads.mockResolvedValue([{ id: 'a', title: 'Primo' }]);
    await post(req(callbackUpdate('menu:scarica', 'supergroup')));
    expect(mocks.answerCallback).toHaveBeenCalledWith('cb-1');
    expect(mocks.listUploads).not.toHaveBeenCalled();
    expect(mocks.sendAudio).not.toHaveBeenCalled();
    expect(lastSend().text).toContain('in privato');
  });

  it('callback con data sconosciuta: chiude lo spinner e non fa altro', async () => {
    const res = await post(req(callbackUpdate('menu:boh')));
    expect(res.status).toBe(200);
    expect(mocks.answerCallback).toHaveBeenCalledWith('cb-1');
    expect(mocks.send).not.toHaveBeenCalled();
  });

  it('callback oltre il rate-limit: scartato, nessun answerCallback né elaborazione', async () => {
    mocks.enforceRateLimit.mockResolvedValue(new Response('slow', { status: 429 }));
    const res = await post(req(callbackUpdate('menu:codice')));
    expect(res.status).toBe(200);
    expect(mocks.answerCallback).not.toHaveBeenCalled();
    expect(mocks.send).not.toHaveBeenCalled();
  });

  it('/app: invita ad aprire la Mini App', async () => {
    await post(req(msg('/app')));
    const { text, options } = lastSend();
    expect(text).toContain('Mini App');
    expect(options.replyMarkup).toEqual({ kind: 'mini' });
    expect(mocks.botSearch).not.toHaveBeenCalled();
  });

  it('/scarica da chat NON collegata: invita a collegarsi, non tocca gli upload', async () => {
    mocks.findUnique.mockResolvedValue(null);
    await post(req(msg('/scarica')));
    expect(mocks.listUploads).not.toHaveBeenCalled();
    const { text, options } = lastSend();
    expect(text).toContain('collegare il tuo account');
    expect(options.replyMarkup).toEqual({ kind: 'mini' });
  });

  it('/scarica collegato senza upload (libreria pubblica attiva): invita a caricare da Pubblica', async () => {
    mocks.publicUploads = true;
    mocks.findUnique.mockResolvedValue({ userId: 'user-1' });
    mocks.listUploads.mockResolvedValue([]);
    await post(req(msg('/scarica')));
    expect(mocks.listUploads).toHaveBeenCalledWith('user-1');
    expect(lastSend().text).toContain('Non hai ancora caricato');
    expect(lastSend().text).toContain('Pubblica');
    expect(mocks.sendAudio).not.toHaveBeenCalled();
  });

  it('/scarica collegato senza upload (libreria pubblica spenta): lo dice, senza invitare a caricare', async () => {
    mocks.findUnique.mockResolvedValue({ userId: 'user-1' });
    mocks.listUploads.mockResolvedValue([]);
    await post(req(msg('/scarica')));
    expect(mocks.listUploads).toHaveBeenCalledWith('user-1');
    const { text } = lastSend();
    expect(text).toContain('Non hai brani caricati su Solco');
    expect(text).not.toContain('Pubblica');
    expect(text).not.toMatch(/carical/i);
    expect(mocks.sendAudio).not.toHaveBeenCalled();
  });

  it('/scarica collegato con upload: elenca i brani numerati, non invia audio', async () => {
    mocks.findUnique.mockResolvedValue({ userId: 'user-1' });
    mocks.listUploads.mockResolvedValue([
      { id: 'a', title: 'Primo' },
      { id: 'b', title: 'Secondo' },
    ]);
    await post(req(msg('/scarica')));
    const { text } = lastSend();
    expect(text).toContain('1. Primo');
    expect(text).toContain('2. Secondo');
    expect(mocks.sendAudio).not.toHaveBeenCalled();
    expect(mocks.getUpload).not.toHaveBeenCalled();
  });

  it('/scarica <n>: invia il brano scelto come audio (proprietario verificato lato server)', async () => {
    mocks.findUnique.mockResolvedValue({ userId: 'user-1' });
    mocks.listUploads.mockResolvedValue([
      { id: 'a', title: 'Primo' },
      { id: 'b', title: 'Secondo' },
    ]);
    mocks.getUpload.mockResolvedValue({
      blobUrl: 'https://blob.example/secondo.mp3',
      title: 'Secondo',
      mimeType: 'audio/mpeg',
    });
    await post(req(msg('/scarica 2')));
    expect(mocks.getUpload).toHaveBeenCalledWith('user-1', 'b');
    expect(mocks.sendAudio).toHaveBeenCalled();
    const audioCall = mocks.sendAudio.mock.calls[0];
    expect(audioCall?.[0]).toBe('123');
    expect(audioCall?.[1]).toBe('https://blob.example/secondo.mp3');
  });

  it('/scarica <n> fuori elenco: avvisa, non cerca il file', async () => {
    mocks.findUnique.mockResolvedValue({ userId: 'user-1' });
    mocks.listUploads.mockResolvedValue([{ id: 'a', title: 'Primo' }]);
    await post(req(msg('/scarica 9')));
    expect(mocks.getUpload).not.toHaveBeenCalled();
    expect(lastSend().text).toContain('fuori elenco');
    expect(mocks.sendAudio).not.toHaveBeenCalled();
  });

  it('/scarica in un gruppo: rifiuta e NON mostra né invia nulla di privato', async () => {
    mocks.findUnique.mockResolvedValue({ userId: 'user-1' });
    mocks.listUploads.mockResolvedValue([{ id: 'a', title: 'Primo' }]);
    await post(req(groupMsg('/scarica')));
    expect(mocks.listUploads).not.toHaveBeenCalled();
    expect(mocks.getUpload).not.toHaveBeenCalled();
    expect(mocks.sendAudio).not.toHaveBeenCalled();
    expect(lastSend().text).toContain('in privato');
  });

  it('/start <token> in un gruppo: NON collega l’account (niente upsert)', async () => {
    mocks.consume.mockResolvedValue('user-9');
    await post(req(groupMsg('/start tok123')));
    expect(mocks.upsert).not.toHaveBeenCalled();
    expect(mocks.deleteMany).not.toHaveBeenCalled();
    expect(mocks.consume).not.toHaveBeenCalled();
    expect(lastSend().text).toContain('in privato');
  });

  it('/scarica <n> quando l’invio audio fallisce: ripiega sul link diretto', async () => {
    mocks.findUnique.mockResolvedValue({ userId: 'user-1' });
    mocks.listUploads.mockResolvedValue([{ id: 'a', title: 'Primo' }]);
    mocks.getUpload.mockResolvedValue({
      blobUrl: 'https://blob.example/primo.mp3',
      title: 'Primo',
      mimeType: 'audio/mpeg',
    });
    mocks.sendAudio.mockResolvedValue(false);
    await post(req(msg('/scarica 1')));
    expect(mocks.sendAudio).toHaveBeenCalled();
    const lastText = String(mocks.send.mock.calls.at(-1)?.[1] ?? '');
    expect(lastText).toContain('https://blob.example/primo.mp3');
  });
});

describe('POST /api/telegram/webhook — risposta immediata a Telegram', () => {
  it('risponde 200 prima che il lavoro finisca, poi lo esegue in after()', async () => {
    let release: () => void = () => {};
    mocks.enforceRateLimit.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          release = () => resolve(null);
        }),
    );
    const response = await POST(req(msg('/help')));
    expect(response.status).toBe(200);
    expect(mocks.send).not.toHaveBeenCalled();
    release();
    await Promise.all(backgroundTasks.splice(0));
    expect(mocks.send).toHaveBeenCalledTimes(1);
  });

  it('un errore nel lavoro in background non arriva a Telegram', async () => {
    mocks.enforceRateLimit.mockRejectedValueOnce(new Error('db giù'));
    const response = await post(req(msg('/help')));
    expect(response.status).toBe(200);
  });
});

describe('POST /api/telegram/webhook — /id e comando riservato /video', () => {
  afterEach(() => {
    delete process.env.SKYNET_TELEGRAM_CHAT_IDS;
    delete process.env.SKYNET_TELEGRAM_OWNER_USERNAMES;
    delete process.env.YTDLP_SERVICE_URL;
  });

  /** La chat 123 (username «u») è collegata, col codice monouso, a un amministratore verificato. */
  function linkedToAdmin() {
    mocks.findUnique.mockResolvedValue({ userId: 'admin-1' });
    mocks.findUser.mockResolvedValue({
      role: 'admin',
      email: 'bestmr12@icloud.com',
      emailVerified: true,
    });
  }

  it('gate sicuro: la chat collegata a un account amministratore è owner (/id lo conferma, /video parte)', async () => {
    linkedToAdmin();
    await post(req(msg('/id')));
    expect(lastSend().text).toContain('riconosciuta come owner');

    mocks.send.mockClear();
    await post(req(msg('/video https://youtu.be/abc')));
    const texts = mocks.send.mock.calls.map((call) => String(call[1]));
    expect(texts.some((text) => text.includes('YTDLP_SERVICE_URL'))).toBe(true);
  });

  it('gate sicuro: collegata a un utente NON amministratore → /video resta muto, /id non conferma', async () => {
    mocks.findUnique.mockResolvedValue({ userId: 'user-1' });
    mocks.findUser.mockResolvedValue({ role: 'user', emailVerified: true });
    await post(req(msg('/video https://youtu.be/abc')));
    expect(mocks.send).not.toHaveBeenCalled();
    await post(req(msg('/id')));
    expect(lastSend().text).not.toContain('owner');
    expect(lastSend().text).not.toContain('username');
  });

  it('secondo fattore username: admin collegato ma da un altro Telegram → muto, e /id spiega il motivo', async () => {
    linkedToAdmin();
    process.env.SKYNET_TELEGRAM_OWNER_USERNAMES = 'Solco_music';
    await post(req(msg('/video https://youtu.be/abc')));
    expect(mocks.send).not.toHaveBeenCalled();
    await post(req(msg('/id')));
    expect(lastSend().text).toContain('username Telegram non è fra quelli autorizzati');

    // Lo stesso admin, scrivendo dallo username autorizzato (maiuscole/minuscole non contano), passa.
    mocks.send.mockClear();
    await post(
      req({
        message: {
          text: '/id',
          chat: { id: 123, type: 'private' },
          from: { username: 'solco_MUSIC' },
        },
      }),
    );
    expect(lastSend().text).toContain('riconosciuta come owner');
  });

  it('/id dice l’ID della chat a chiunque, senza accennare ai comandi riservati', async () => {
    await post(req(msg('/id')));
    expect(lastSend().text).toContain('<code>123</code>');
    expect(lastSend().text).not.toContain('owner');
  });

  it('/id conferma l’owner solo nella sua chat privata (ID incollato con virgolette e spazi)', async () => {
    process.env.SKYNET_TELEGRAM_CHAT_IDS = ' "123" ; 456';
    await post(req(msg('/id')));
    expect(lastSend().text).toContain('riconosciuta come owner');

    mocks.send.mockClear();
    await post(req(groupMsg('/id')));
    expect(lastSend().text).toContain('<code>123</code>');
    expect(lastSend().text).not.toContain('owner');
  });

  it('/video: silenzio totale per chi non è owner, anche in un gruppo dell’owner', async () => {
    const res = await post(req(msg('/video https://youtu.be/abc')));
    expect(res.status).toBe(200);
    expect(mocks.send).not.toHaveBeenCalled();

    process.env.SKYNET_TELEGRAM_CHAT_IDS = '123';
    await post(req(groupMsg('/video https://youtu.be/abc')));
    expect(mocks.send).not.toHaveBeenCalled();
  });

  it.each([
    { caption: '/video', message_id: 42, video: { file_id: 'telegram-video' } },
    {
      text: '/video',
      reply_to_message: {
        message_id: 42,
        document: { file_id: 'telegram-video', mime_type: 'video/mp4' },
      },
    },
  ])('/video reinvia l’allegato nella chat privata dell’owner (%j)', async (attachment) => {
    await post(req({ message: { ...msg('/video').message, text: undefined, ...attachment } }));
    expect(mocks.copyAttachment).not.toHaveBeenCalled();
    expect(mocks.send).not.toHaveBeenCalled();

    linkedToAdmin();
    await post(req({ message: { ...msg('/video').message, text: undefined, ...attachment } }));
    expect(mocks.copyAttachment).toHaveBeenCalledExactlyOnceWith('123', 42);
    expect(mocks.send).not.toHaveBeenCalled();
    expect(mocks.importMp3).not.toHaveBeenCalled();
  });

  it('/video comunica il fallimento di Telegram per un allegato', async () => {
    linkedToAdmin();
    mocks.copyAttachment.mockResolvedValue(false);
    await post(
      req({
        message: {
          ...msg('/video').message,
          reply_to_message: { message_id: 42, video: { file_id: 'telegram-video' } },
        },
      }),
    );
    expect(lastSend().text).toBe('Telegram non ha potuto inviare il file video.');
  });

  describe('/video → MP3 sul sito', () => {
    const video = {
      status: 'ok',
      result: {
        mediaUrl: 'https://worker.test/file/abc.mp4?exp=1&sig=x',
        title: 'Canzone',
        ext: 'mp4',
        durationSeconds: 180,
        filesize: null,
      },
    };
    const savedMp3 = {
      status: 'ok',
      uploadId: 'up-1',
      title: 'Canzone',
      byteLength: 4,
      bytes: new Uint8Array([0x49, 0x44, 0x33, 0x04]).buffer,
    };
    const texts = () => mocks.send.mock.calls.map((call) => String(call[1]));
    beforeEach(() => {
      process.env.BOT_VIDEO_EXPERIMENTAL = '1';
      mocks.requestBotVideo = async () => video;
      mocks.importMp3.mockReset();
    });
    afterEach(() => {
      delete process.env.BOT_VIDEO_EXPERIMENTAL;
      mocks.requestBotVideo = null;
    });

    it('quando YouTube chiede una verifica offre il link ufficiale e termina il comando', async () => {
      linkedToAdmin();
      mocks.requestBotVideo = async () => ({
        status: 'failed',
        detail: 'YouTube richiede una verifica per riprodurre questo video',
        youtubeLink: {
          url: 'https://www.youtube.com/watch?v=AbCdEf12345',
          label: 'Apri su YouTube',
        },
      });
      await post(req(msg('/video https://youtu.be/AbCdEf12345')));
      const failure = texts().find((text) => text.includes('YouTube richiede una verifica'));
      expect(failure).toContain(
        '<a href="https://www.youtube.com/watch?v=AbCdEf12345">Apri su YouTube</a>',
      );
      expect(mocks.sendVideo).not.toHaveBeenCalled();
      expect(mocks.sendAudio).not.toHaveBeenCalled();
      expect(mocks.importMp3).not.toHaveBeenCalled();
    });

    it('converte il video, salva l’MP3 e consegna lo stesso file come audio Telegram', async () => {
      linkedToAdmin();
      mocks.importMp3.mockResolvedValue(savedMp3);
      await post(req(msg('/video https://youtu.be/abc')));
      expect(mocks.importMp3).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: 'admin-1',
          title: 'Canzone',
          mediaUrl: video.result.mediaUrl,
          durationSeconds: 180,
          budgetMs: expect.any(Number),
        }),
      );
      const audio = mocks.sendAudio.mock.calls[0]?.[1];
      expect(audio).toBeInstanceOf(File);
      if (!(audio instanceof File)) throw new Error('MP3 non inviato come file');
      expect(audio.name).toBe('canzone.mp3');
      expect(audio.type).toBe('audio/mpeg');
      expect(await audio.arrayBuffer()).toEqual(savedMp3.bytes);
      expect(mocks.sendVideo).not.toHaveBeenCalled();
      const done = texts().find((text) => text.includes('è su Solco in MP3'));
      expect(done).toContain('MP3 inviato in chat.');
      expect(done).toContain('https://solco.test/scarica');
    });

    it('video consegnato in chat: dopo l’MP3 il worker lo cancella subito', async () => {
      linkedToAdmin();
      mocks.deleteWorkerFile.mockClear();
      mocks.importMp3.mockResolvedValue(savedMp3);
      mocks.sendAudio.mockResolvedValue(false);
      const small = {
        ...video,
        result: {
          ...video.result,
          mediaUrl: `https://worker.test/file/${'a'.repeat(32)}.mp4?exp=1&sig=x`,
          filesize: 1024,
        },
      };
      mocks.requestBotVideo = async () => small;
      await post(req(msg('/video https://youtu.be/abc')));
      expect(mocks.sendVideo).toHaveBeenCalled();
      expect(mocks.deleteWorkerFile).toHaveBeenCalledWith(`${'a'.repeat(32)}.mp4`);
    });

    it('video arrivato solo come link: resta sul worker (il link deve funzionare)', async () => {
      linkedToAdmin();
      mocks.deleteWorkerFile.mockClear();
      mocks.importMp3.mockResolvedValue(savedMp3);
      mocks.sendAudio.mockResolvedValue(false);
      await post(req(msg('/video https://youtu.be/abc')));
      expect(mocks.deleteWorkerFile).not.toHaveBeenCalled();
    });

    it('owner per ID senza account collegato: niente MP3, spiega come collegarlo', async () => {
      process.env.SKYNET_TELEGRAM_CHAT_IDS = '123';
      mocks.findUnique.mockResolvedValue(null);
      await post(req(msg('/video https://youtu.be/abc')));
      expect(mocks.importMp3).not.toHaveBeenCalled();
      expect(texts().some((text) => text.includes('collega il tuo account'))).toBe(true);
    });

    it('se la conversione fallisce lo dice, il video resta inviato', async () => {
      linkedToAdmin();
      mocks.importMp3.mockResolvedValue({
        status: 'failed',
        detail: 'il video non ha una traccia audio',
      });
      await post(req(msg('/video https://youtu.be/abc')));
      expect(texts().some((text) => text.includes('worker.test/file/abc.mp4'))).toBe(true);
      expect(
        texts().some((text) => text.includes('MP3 non salvato') && text.includes('traccia audio')),
      ).toBe(true);
    });
  });

  describe('/evidenza (segreto) → brano in evidenza con diritti.json e titoli.json', () => {
    const texts = () => mocks.send.mock.calls.map((call) => String(call[1]));
    const CMD = '/evidenza https://youtu.be/abc licenza=propria titolare="Mario Rossi"';
    beforeEach(() => {
      process.env.BOT_VIDEO_EXPERIMENTAL = '1';
      mocks.publishFeatured.mockReset();
      mocks.checkManifests.mockResolvedValue(null);
      mocks.deleteWorkerFile.mockClear();
      mocks.requestBotVideo = async () => ({
        status: 'ok',
        result: {
          mediaUrl: `https://worker.test/file/${'b'.repeat(32)}.mp4?exp=1&sig=x`,
          title: 'Queen - Bohemian Rhapsody',
          ext: 'mp4',
          durationSeconds: 300,
          filesize: null,
        },
      });
    });
    afterEach(() => {
      delete process.env.BOT_VIDEO_EXPERIMENTAL;
      mocks.requestBotVideo = null;
    });

    it('silenzio totale per chi non è owner e nei gruppi', async () => {
      await post(req(msg(CMD)));
      process.env.SKYNET_TELEGRAM_CHAT_IDS = '123';
      await post(req(groupMsg(CMD)));
      expect(mocks.send).not.toHaveBeenCalled();
      expect(mocks.publishFeatured).not.toHaveBeenCalled();
    });

    it('senza licenza o titolare: spiega l’uso e non scarica niente', async () => {
      process.env.SKYNET_TELEGRAM_CHAT_IDS = '123';
      await post(req(msg('/evidenza https://youtu.be/abc')));
      expect(texts()[0]).toContain('manca licenza');
      expect(texts()[0]).toContain('/evidenza');
      expect(mocks.publishFeatured).not.toHaveBeenCalled();
    });

    it('owner: scarica, mette in evidenza e conferma; il video sparisce dal worker', async () => {
      process.env.SKYNET_TELEGRAM_CHAT_IDS = '123';
      mocks.publishFeatured.mockResolvedValue({
        status: 'ok',
        pathname: 'Queen - Bohemian Rhapsody.mp3',
        title: 'Bohemian Rhapsody',
        artist: 'Queen',
        byteLength: 5 * 1024 * 1024,
        cover: true,
        warnings: [],
      });
      await post(req(msg(CMD)));
      expect(mocks.publishFeatured).toHaveBeenCalledWith(
        expect.objectContaining({
          request: expect.objectContaining({ licenza: 'propria', titolare: 'Mario Rossi' }),
          videoTitle: 'Queen - Bohemian Rhapsody',
        }),
      );
      const done = texts().find((t) => t.includes('nei brani in evidenza ('));
      expect(done).toContain('Queen – Bohemian Rhapsody');
      expect(done).toContain('diritti.json ✅ (propria · Mario Rossi · testo) · titoli.json ✅');
      expect(done).toContain('Copertina ✅');
      expect(mocks.deleteWorkerFile).toHaveBeenCalledWith(`${'b'.repeat(32)}.mp4`);
    });

    it('diritti.json non aggiornabile: si ferma prima di scaricare', async () => {
      process.env.SKYNET_TELEGRAM_CHAT_IDS = '123';
      mocks.checkManifests.mockResolvedValue('diritti.json non è un JSON valido: correggilo prima');
      await post(req(msg(CMD)));
      expect(texts().some((t) => t.includes('diritti.json non è un JSON valido'))).toBe(true);
      expect(mocks.publishFeatured).not.toHaveBeenCalled();
    });
  });

  it('/video: per l’owner in privato parte (senza worker configurato lo dice)', async () => {
    process.env.SKYNET_TELEGRAM_CHAT_IDS = '123';
    await post(req(msg('/video https://youtu.be/abc')));
    const texts = mocks.send.mock.calls.map((call) => String(call[1]));
    expect(texts.some((text) => text.includes('YTDLP_SERVICE_URL'))).toBe(true);
  });
});

describe('POST /api/telegram/webhook — /skynet, la chat della sentinella', () => {
  afterEach(() => {
    delete process.env.SKYNET_TELEGRAM_CHAT_IDS;
  });

  const texts = () => mocks.send.mock.calls.map((call) => String(call[1]));
  const answer = (extra: Record<string, unknown> = {}) => ({
    reply: 'Oggi tutto tranquillo.',
    engine: 'claude',
    sources: ['stato e segnali', 'diario', 'firewall di Vercel'],
    missing: [],
    ...extra,
  });

  beforeEach(() => {
    mocks.askSkynet.mockReset();
    mocks.askSkynet.mockResolvedValue(answer());
  });

  it('silenzio totale per chi non è owner, e anche per l’owner in un gruppo', async () => {
    const res = await post(req(msg('/skynet cosa è successo oggi?')));
    expect(res.status).toBe(200);
    expect(mocks.send).not.toHaveBeenCalled();
    expect(mocks.askSkynet).not.toHaveBeenCalled();

    process.env.SKYNET_TELEGRAM_CHAT_IDS = '123';
    await post(req(groupMsg('/skynet cosa è successo oggi?')));
    expect(mocks.send).not.toHaveBeenCalled();
    expect(mocks.askSkynet).not.toHaveBeenCalled();
    // Il limite della chat di Skynet non viene nemmeno toccato da un estraneo.
    expect(mocks.enforceRateLimit).not.toHaveBeenCalledWith('skynet.chat', expect.anything());
  });

  it('owner in privato: cerca, poi risponde con chi ha scritto e quante fonti ha letto', async () => {
    process.env.SKYNET_TELEGRAM_CHAT_IDS = '123';
    await post(req(msg('/skynet Cosa è successo oggi?')));
    expect(mocks.enforceRateLimit).toHaveBeenCalledWith('skynet.chat', 'tg:123');
    expect(mocks.askSkynet).toHaveBeenCalledWith({
      messages: [{ role: 'user', content: 'Cosa è successo oggi?' }],
      source: 'telegram',
      owner: true,
    });
    expect(texts()).toEqual([
      '🛰️ Cerco in tutte le fonti…',
      '<b>🛰️ Skynet</b>\nOggi tutto tranquillo.\n\n<i>Claude · 3 fonti lette</i>',
    ]);
    expect(mocks.send.mock.calls[1]?.[2]).toEqual({
      parseMode: 'HTML',
      disableWebPagePreview: true,
    });
  });

  it('la risposta arriva senza HTML attivo e dice le fonti che non ha potuto leggere', async () => {
    process.env.SKYNET_TELEGRAM_CHAT_IDS = '123';
    mocks.askSkynet.mockResolvedValue(
      answer({
        reply: 'Regola <b>spenta</b> & riaccesa',
        engine: 'reserve',
        sources: ['diario'],
        missing: ['firewall di Vercel', 'deploy'],
      }),
    );
    await post(req(msg('/skynet@SolcoBot il firewall?')));
    expect(texts().at(-1)).toBe(
      '<b>🛰️ Skynet</b>\nRegola &lt;b&gt;spenta&lt;/b&gt; &amp; riaccesa\n\n<i>Riserva AI · 1 fonte letta · non lette: firewall di Vercel, deploy</i>',
    );
  });

  it('una risposta lunghissima resta sotto il limite di Telegram', async () => {
    process.env.SKYNET_TELEGRAM_CHAT_IDS = '123';
    mocks.askSkynet.mockResolvedValue(answer({ reply: 'x'.repeat(6000) }));
    await post(req(msg('/skynet raccontami tutto')));
    const sent = texts().at(-1) ?? '';
    expect(sent.length).toBeLessThanOrEqual(3900);
    expect(sent.endsWith('…\n\n<i>Claude · 3 fonti lette</i>')).toBe(true);
  });

  it('/skynet senza domanda: spiega l’uso con gli esempi, non interpella il motore', async () => {
    process.env.SKYNET_TELEGRAM_CHAT_IDS = '123';
    await post(req(msg('/skynet')));
    expect(mocks.askSkynet).not.toHaveBeenCalled();
    expect(lastSend().options.parseMode).toBe('HTML');
    expect(lastSend().text).toContain('<code>/skynet Cosa è successo oggi?</code>');
    expect(lastSend().text).toContain('<code>/skynet pausa autodifesa 2 ore</code>');
  });

  it('un comando parte subito, senza il messaggio di ricerca', async () => {
    process.env.SKYNET_TELEGRAM_CHAT_IDS = '123';
    mocks.askSkynet.mockResolvedValue(
      answer({ reply: 'Fatto: autodifesa in pausa.', engine: 'command', sources: [] }),
    );
    await post(req(msg('/skynet pausa autodifesa 2 ore')));
    expect(mocks.askSkynet).toHaveBeenCalledWith({
      messages: [{ role: 'user', content: 'pausa autodifesa 2 ore' }],
      source: 'telegram',
      owner: true,
    });
    expect(texts()).toEqual([
      '<b>🛰️ Skynet</b>\nFatto: autodifesa in pausa.\n\n<i>Comando eseguito senza AI</i>',
    ]);
    // Il comando eseguito arriva con l'effetto 👍.
    expect(mocks.send.mock.calls[0]?.[2]).toMatchObject({ effectId: 'effect-thumbs-up' });
  });

  it('domanda troppo lunga: tagliata prima di arrivare al motore', async () => {
    process.env.SKYNET_TELEGRAM_CHAT_IDS = '123';
    await post(req(msg(`/skynet ${'a'.repeat(5000)}`)));
    const sentQuestion = mocks.askSkynet.mock.calls[0]?.[0].messages[0].content as string;
    expect(sentQuestion).toHaveLength(1000);
  });

  it('troppe domande: lo dice e non interpella il motore', async () => {
    process.env.SKYNET_TELEGRAM_CHAT_IDS = '123';
    mocks.enforceRateLimit.mockImplementation(async (action: string) =>
      action === 'skynet.chat' ? new Response(null, { status: 429 }) : null,
    );
    await post(req(msg('/skynet ci sei?')));
    expect(texts()).toEqual(['Troppe domande di fila: riprovi tra poco.']);
    expect(mocks.askSkynet).not.toHaveBeenCalled();
  });

  it('se il motore fallisce lo dice, e Telegram riceve comunque 200', async () => {
    process.env.SKYNET_TELEGRAM_CHAT_IDS = '123';
    mocks.askSkynet.mockRejectedValue(new Error('database'));
    const res = await post(req(msg('/skynet riprendi autodifesa')));
    expect(res.status).toBe(200);
    expect(texts()).toEqual([
      'Skynet non è riuscito a rispondere. Non è stato cambiato nulla: riprovi fra poco.',
    ]);
  });

  it('admin collegato col codice monouso: vale come owner anche per /skynet', async () => {
    mocks.findUnique.mockResolvedValue({ userId: 'admin-1' });
    mocks.findUser.mockResolvedValue({
      role: 'admin',
      email: 'bestmr12@icloud.com',
      emailVerified: true,
    });
    await post(req(msg('/skynet tutto bene?')));
    expect(mocks.askSkynet).toHaveBeenCalledTimes(1);

    mocks.askSkynet.mockClear();
    mocks.send.mockClear();
    mocks.findUser.mockResolvedValue({ role: 'user', emailVerified: true });
    await post(req(msg('/skynet tutto bene?')));
    expect(mocks.askSkynet).not.toHaveBeenCalled();
    expect(mocks.send).not.toHaveBeenCalled();
  });
});

describe('POST /api/telegram/webhook — /ig, trova creator Instagram', () => {
  afterEach(() => {
    delete process.env.SKYNET_TELEGRAM_CHAT_IDS;
  });
  const texts = () => mocks.send.mock.calls.map((call) => String(call[1]));
  const config = { token: 't', igUserId: '17841400000000000', version: 'v23.0' };

  beforeEach(() => {
    mocks.findCreators.mockReset();
    mocks.igConfig.mockReset().mockReturnValue(config);
    mocks.findCreators.mockResolvedValue({
      ok: true,
      result: {
        mode: 'verified',
        summary: 'Producer lofi',
        hashtags: ['lofibeats'],
        creators: [
          {
            username: 'lofi.anna',
            verified: true,
            name: 'Anna',
            biography: 'Lofi producer',
            website: null,
            profilePictureUrl: null,
            followers: 20_000,
            mediaCount: 10,
            avgLikes: 800,
            avgComments: 10,
            engagementRate: 0.0405,
            lastPostAt: null,
            foundVia: ['#lofibeats'],
            score: 91,
            reason: 'Producer lofi molto attiva',
          },
        ],
        posts: [],
        checked: 3,
        skipped: 2,
        aiRanked: true,
        warnings: [],
      },
    });
  });

  it('silenzio totale per chi non è owner, e per l’owner in un gruppo', async () => {
    await post(req(msg('/ig producer lofi')));
    process.env.SKYNET_TELEGRAM_CHAT_IDS = '123';
    await post(req(groupMsg('/ig producer lofi')));
    expect(mocks.send).not.toHaveBeenCalled();
    expect(mocks.findCreators).not.toHaveBeenCalled();
    expect(mocks.enforceRateLimit).not.toHaveBeenCalledWith(
      'admin.instagram-finder',
      expect.anything(),
    );
  });

  it('owner in privato: legge #hashtag, @username e follower, poi manda i creator', async () => {
    process.env.SKYNET_TELEGRAM_CHAT_IDS = '123';
    await post(req(msg('/ig producer lofi italiani 5k-100k #lofibeats @mario.beats')));
    expect(mocks.enforceRateLimit).toHaveBeenCalledWith('admin.instagram-finder', 'tg:123');
    const [request, usedConfig, env] = mocks.findCreators.mock.calls[0] ?? [];
    expect(request).toMatchObject({
      brief: 'producer lofi italiani',
      hashtags: ['lofibeats'],
      usernames: ['mario.beats'],
      minFollowers: 5_000,
      maxFollowers: 100_000,
    });
    expect(usedConfig).toBe(config);
    expect(env).toMatchObject({ INSTAGRAM_FINDER_BUDGET_MS: '45000' });
    const last = texts().at(-1) ?? '';
    expect(last).toContain('1 creator trovati');
    expect(last).toContain('<a href="https://www.instagram.com/lofi.anna/">@lofi.anna</a>');
    expect(last).toContain('20K follower');
  });

  it('senza descrizione mostra l’uso; senza token usa i suggerimenti dell’AI, senza chiamare Meta', async () => {
    process.env.SKYNET_TELEGRAM_CHAT_IDS = '123';
    await post(req(msg('/ig')));
    expect(texts()[0]).toContain('Uso: <b>/ig descrizione</b>');
    mocks.igConfig.mockReturnValue(null);
    mocks.suggestCreators.mockResolvedValue({
      ok: true,
      result: {
        mode: 'ai_only',
        summary: 'Producer lofi',
        hashtags: [],
        creators: [
          {
            username: 'lofi.girl',
            verified: false,
            name: 'Lofi Girl',
            biography: null,
            website: null,
            profilePictureUrl: null,
            followers: 0,
            mediaCount: 0,
            avgLikes: 0,
            avgComments: 0,
            engagementRate: 0,
            lastPostAt: null,
            foundVia: ['suggerito AI'],
            score: 90,
            reason: 'Il canale lofi più noto',
          },
        ],
        posts: [],
        checked: 0,
        skipped: 0,
        aiRanked: true,
        warnings: ['Instagram non collegato'],
      },
    });
    await post(req(msg('/ig producer lofi')));
    expect(mocks.findCreators).not.toHaveBeenCalled();
    expect(mocks.suggestCreators).toHaveBeenCalledTimes(1);
    const last = texts().at(-1) ?? '';
    expect(last).toContain('creator suggeriti dall’AI</b> (non verificati)');
    expect(last).toContain('@lofi.girl');
    expect(last).not.toContain('follower ·');
  });
});

describe('POST /api/telegram/webhook — /evidenza ripara', () => {
  const texts = () => mocks.send.mock.calls.map((call) => String(call[1]));
  const plan = {
    tracks: 24,
    rightsStatus: 'invalid',
    rightsReasons: ['campo in più: aggiornato'],
    declaredBefore: 0,
    declaredAfter: 18,
    rights: {
      status: 'ok',
      json: '{}',
      changes: ['tolti i campi in cima: aggiornato'],
      incomplete: [],
    },
    duplicates: [{ pathname: 'A (2).mp3', url: 'u', size: 1, uploadedAt: new Date() }],
    titles: [{ file: 'B.mp3', from: 'B (Official Video)', to: 'B' }],
    undeclared: ['C.mp3'],
  };
  beforeEach(() => {
    process.env.BOT_VIDEO_EXPERIMENTAL = '1';
    process.env.SKYNET_TELEGRAM_CHAT_IDS = '123';
    mocks.previewRepair.mockReset().mockResolvedValue(plan);
    mocks.applyRepair.mockReset().mockResolvedValue({
      plan,
      done: ['diritti.json riparato', '1 doppioni cancellati'],
      failed: [],
    });
  });
  afterEach(() => {
    delete process.env.BOT_VIDEO_EXPERIMENTAL;
    delete process.env.SKYNET_TELEGRAM_CHAT_IDS;
  });

  it('anteprima: elenca cosa cambierebbe e non applica niente', async () => {
    await post(req(msg('/evidenza ripara')));
    expect(mocks.applyRepair).not.toHaveBeenCalled();
    const text = texts()[0] ?? '';
    expect(text).toContain('Anteprima della pulizia');
    expect(text).toContain('dichiarati 0 → 18');
    expect(text).toContain('A (2).mp3');
    expect(text).toContain('B (Official Video) → B');
    expect(text).toContain('/evidenza ripara conferma');
  });

  it('conferma: applica e riepiloga', async () => {
    await post(req(msg('/evidenza ripara conferma')));
    expect(mocks.applyRepair).toHaveBeenCalled();
    expect(texts()[0]).toContain('✅ diritti.json riparato');
    expect(texts()[0]).toContain('1 brani restano senza diritti');
  });

  it('silenzio per chi non è owner', async () => {
    delete process.env.SKYNET_TELEGRAM_CHAT_IDS;
    mocks.findUnique.mockResolvedValue(null);
    await post(req(msg('/evidenza ripara conferma')));
    expect(mocks.applyRepair).not.toHaveBeenCalled();
    expect(mocks.send).not.toHaveBeenCalled();
  });
});

describe('POST /api/telegram/webhook — assistenza AI', () => {
  const texts = () => mocks.send.mock.calls.map((call) => String(call[1]));
  beforeEach(() => {
    mocks.answerSupport.mockClear();
    mocks.enforceRateLimit.mockResolvedValue(null);
  });

  it('testo libero in privato → risposta dell’assistenza (testo semplice)', async () => {
    await post(req(msg('Come disdico Premium?')));
    expect(mocks.answerSupport).toHaveBeenCalledWith({
      chatId: '123',
      question: 'Come disdico Premium?',
      replyToText: null,
    });
    expect(texts()).toContain('Risposta dell’assistenza.');
    const final = mocks.send.mock.calls.find((c) => c[1] === 'Risposta dell’assistenza.');
    expect(final?.[2]).not.toHaveProperty('parseMode');
  });

  it('/assistenza domanda in privato → stessa risposta', async () => {
    await post(req(msg('/assistenza come scarico un brano?')));
    expect(mocks.answerSupport).toHaveBeenCalledWith(
      expect.objectContaining({ question: 'come scarico un brano?' }),
    );
  });

  it('nei gruppi niente assistenza (i dati dell’account li vedrebbero tutti)', async () => {
    await post(req(groupMsg('/assistenza quanti ascolti ho?')));
    expect(mocks.answerSupport).not.toHaveBeenCalled();
    expect(texts()[0]).toContain('scrivimi in privato');
    mocks.send.mockClear();
    await post(req(groupMsg('ciao a tutti')));
    expect(mocks.answerSupport).not.toHaveBeenCalled();
  });

  it('oltre il limite di domande: lo dice e non chiama l’AI', async () => {
    mocks.enforceRateLimit.mockImplementation(async (bucket: string) =>
      bucket === 'solco.support' ? new Response(null, { status: 429 }) : null,
    );
    await post(req(msg('Come accedo?')));
    expect(mocks.answerSupport).not.toHaveBeenCalled();
    expect(texts().some((t) => t.includes('molte domande'))).toBe(true);
  });
});
