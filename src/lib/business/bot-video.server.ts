// @polsia:user-owned — funzionalità SPERIMENTALE del bot Telegram: /video <url|descrizione>.
// yt-dlp NON può girare nel runtime serverless di Solco (niente Python/binario/ffmpeg, limiti di
// tempo e dimensione): questa funzione è un SOTTILE connettore verso un worker yt-dlp ESTERNO (uno
// che ospiti tu, o un'API compatibile tipo Cobalt). Il comando è triplo-gated:
//   1) BOT_VIDEO_EXPERIMENTAL — interruttore (acceso di default; 0/false/off/no lo spegne);
//   2) la chat è privata ed è dell'OWNER: lo decide il gate di telegram-owner.server (ID esplicito in
//      SKYNET_TELEGRAM_CHAT_IDS, oppure account amministratore collegato col codice monouso);
//   3) YTDLP_SERVICE_URL punta a un worker HTTPS pubblico — altrimenti risponde "non configurato".
// L'AI (la riserva interna) interpreta la richiesta in linguaggio naturale → URL o query + titolo;
// il worker fa il lavoro di yt-dlp e restituisce un URL diretto al media, che il bot rimanda come
// LINK (inviare il file intero sbatte contro i limiti Vercel+Telegram). Non logga né token né chiavi,
// e non elude mai DRM o paywall: si limita a inoltrare al worker ciò che l'utente chiede.
import 'server-only';
import { z } from 'zod';
import { freellmapiJson } from '@/lib/business/ai-freellmapi.server';
import { ownerTelegramChatIds } from '@/lib/business/telegram-owner-chats';

type Env = Record<string, string | undefined>;
const clean = (value: string | undefined): string | undefined =>
  value?.trim() ? value.trim() : undefined;

/** Deadline complessiva della risoluzione del worker (sotto il maxDuration=60 della route). */
export const BOT_VIDEO_WORKER_TIMEOUT_MS = 40_000;
/** Deadline del passo AI (riserva): breve, per non consumare il budget della route. */
export const BOT_VIDEO_AI_TIMEOUT_MS = 12_000;

/**
 * La funzione video è ACCESA di default: diventa usabile per gli owner (SKYNET_TELEGRAM_CHAT_IDS) in
 * chat privata quando il worker yt-dlp è configurato. Resta un interruttore di sicurezza: si spegne
 * solo con BOT_VIDEO_EXPERIMENTAL = 0 / false / off / no.
 */
export function botVideoExperimentalEnabled(env: Env = process.env): boolean {
  const raw = clean(env.BOT_VIDEO_EXPERIMENTAL)?.toLowerCase();
  return raw !== '0' && raw !== 'false' && raw !== 'off' && raw !== 'no';
}

/**
 * Agent/modello FreeLLMAPI scelto per interpretare le richieste video in linguaggio naturale
 * (BOT_VIDEO_AI_MODEL). Vuoto = scelta automatica della riserva (FREELLMAPI_MODEL o 'auto', che gira
 * sul miglior provider disponibile). Imposta un id preciso (dal catalogo in Admin → Monitoraggio) per
 * forzare un agent specifico.
 */
export function botVideoAiModel(env: Env = process.env): string | undefined {
  return clean(env.BOT_VIDEO_AI_MODEL);
}

/**
 * L'URL del worker yt-dlp esterno, SOLO se è un HTTPS pubblico usabile dal server di Vercel: no http,
 * no localhost/loopback, no IP privati, no host "nudi" o suffissi interni (anti-SSRF: anche se è
 * configurato dall'owner, non deve poter puntare a un servizio interno). null se assente o non usabile.
 */
export function ytdlpServiceUrl(env: Env = process.env): string | null {
  const raw = clean(env.YTDLP_SERVICE_URL);
  if (!raw) return null;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:') return null;
  const host = url.hostname.toLowerCase();
  if (!host.includes('.')) return null;
  if (host.endsWith('.local') || host.endsWith('.internal') || host.endsWith('.localhost')) {
    return null;
  }
  if (host === '0.0.0.0' || host === '::1' || host.startsWith('127.')) return null;
  if (host.startsWith('10.') || host.startsWith('192.168.') || host.startsWith('169.254.')) {
    return null;
  }
  if (/^172\.(1[6-9]|2\d|3[01])\./.test(host)) return null;
  return raw.replace(/\/+$/, '');
}

/**
 * Chiave del worker (Bearer). Mai loggata. YTDLP_SERVICE_KEY2, se c'è, ha la precedenza: è la chiave di
 * rotazione (sul worker = WORKER_API_KEY_2), così si cambia chiave senza downtime.
 */
export function ytdlpServiceKey(env: Env = process.env): string | undefined {
  return clean(env.YTDLP_SERVICE_KEY2) ?? clean(env.YTDLP_SERVICE_KEY);
}

/** True se la chat è fra quelle dell'owner (SKYNET_TELEGRAM_CHAT_IDS, vedi ownerTelegramChatIds). */
export function isAdminTelegramChat(chatId: string, env: Env = process.env): boolean {
  return ownerTelegramChatIds(env).includes(chatId);
}

/**
 * Alias "oscuro" opzionale per il comando video (BOT_VIDEO_ALIAS): un trigger NON ovvio, come copertura.
 * Es. BOT_VIDEO_ALIAS="grab" → anche "/grab <url>" avvia il video. Deve essere un comando Telegram valido
 * (lettere/numeri/underscore, 1-32 char); vuoto o non valido = nessun alias.
 */
export function botVideoAlias(env: Env = process.env): string | undefined {
  const raw = clean(env.BOT_VIDEO_ALIAS)?.toLowerCase();
  return raw && /^[a-z0-9_]{1,32}$/.test(raw) ? raw : undefined;
}

/** Regex del comando video: /video, /yt e l'eventuale alias oscuro. Gruppo 1 = argomento (url o testo). */
export function videoCommandRegex(env: Env = process.env): RegExp {
  const alias = botVideoAlias(env);
  const names = alias ? `video|yt|${alias}` : 'video|yt';
  return new RegExp(`^/(?:${names})(?:@\\w+)?(?:\\s+([\\s\\S]+))?$`);
}

const URL_RE = /\bhttps?:\/\/[^\s<>()]+/i;

/** Estrae il primo URL http(s) dal testo (euristica, senza AI). null se non c'è. */
export function extractUrl(text: string): string | null {
  return URL_RE.exec(text)?.[0] ?? null;
}

/** Intento interpretato: un URL diretto OPPURE una query di ricerca, più un titolo leggibile. */
export interface VideoIntent {
  url: string | null;
  query: string | null;
  title: string;
}

function trim(value: string, max: number): string {
  return value.length <= max ? value : value.slice(0, max);
}

/**
 * Interpreta la richiesta dell'utente. Se c'è un URL lo usa direttamente (nessuna spesa AI). Altrimenti
 * l'AI (la riserva interna) trasforma il linguaggio naturale in una query di ricerca pulita + un titolo
 * breve; se la riserva non è disponibile o fallisce, si usa il testo grezzo come query (degrada bene).
 */
export async function interpretVideoRequest(
  input: string,
  env: Env = process.env,
): Promise<VideoIntent> {
  const url = extractUrl(input);
  if (url) return { url, query: null, title: trim(input.replace(url, '').trim() || url, 200) };

  try {
    const parsed = await freellmapiJson<{ query?: unknown; title?: unknown }>({
      messages: [
        {
          role: 'system',
          content:
            'Un utente vuole scaricare un video. Rispondi SOLO con JSON ' +
            '{"query":"<parole chiave per trovare il video>","title":"<titolo breve e leggibile>"}. ' +
            'Nessun altro testo.',
        },
        { role: 'user', content: trim(input, 500) },
      ],
      model: botVideoAiModel(env),
      maxTokens: 200,
      signal: AbortSignal.timeout(BOT_VIDEO_AI_TIMEOUT_MS),
      env,
    });
    const query = clean(typeof parsed.query === 'string' ? parsed.query : undefined) ?? input;
    const title = clean(typeof parsed.title === 'string' ? parsed.title : undefined) ?? query;
    return { url: null, query: trim(query, 200), title: trim(title, 200) };
  } catch {
    return { url: null, query: trim(input, 200), title: trim(input, 200) };
  }
}

/** La risposta attesa dal worker yt-dlp esterno: un URL diretto al media, più metadati opzionali. */
export const BotVideoWorkerResponseSchema = z.object({
  url: z.string().url().max(4096),
  title: z.string().trim().min(1).max(300).nullish(),
  ext: z.string().trim().max(16).nullish(),
  durationSeconds: z.number().int().nonnegative().max(86_400).nullish(),
  // Solo in modalità "serve": la dimensione in byte del file scaricato (per decidere se Telegram può
  // prelevarlo dall'URL e inviarlo in chat). Assente in modalità "extract" (URL diretto).
  filesize: z.number().int().nonnegative().max(10_000_000_000).nullish(),
});
export type BotVideoWorkerResponse = z.infer<typeof BotVideoWorkerResponseSchema>;

export interface VideoResult {
  mediaUrl: string;
  title: string;
  ext: string | null;
  durationSeconds: number | null;
  /** Byte del file (solo modalità "serve"); null in "extract". Decide l'invio del file in Telegram. */
  filesize: number | null;
}

export type BotVideoOutcome =
  | { status: 'not_configured' }
  | { status: 'ok'; result: VideoResult }
  | { status: 'failed'; detail: string };

export type FetchLike = typeof fetch;

/**
 * Codici d'errore del worker (campo `detail` del corpo JSON) → cosa dire all'owner. Il worker distingue
 * il controllo anti-bot di YouTube dagli altri fallimenti, così il messaggio indica il RIMEDIO invece di
 * un generico "HTTP 502". Niente segreti: solo nomi di variabili, e il comando è visibile al solo owner.
 */
const WORKER_FAILURE_HINTS = new Map<string, string>([
  ['rate_limited', 'YouTube sta limitando il worker (troppe richieste): riprova più tardi'],
  [
    'proxy_unreachable',
    'il proxy impostato sul worker (YTDLP_PROXY) non è raggiungibile: controlla host e porta, e che il servizio proxy sia attivo',
  ],
  [
    'proxy_error',
    'il proxy impostato sul worker (YTDLP_PROXY) ha rifiutato la connessione: controlla utente e password, il credito residuo e che il piano consenta YouTube',
  ],
  [
    'login_required',
    'il video richiede un accesso (limite d’età, privato o riservato agli iscritti): servono i cookie di un account, YTDLP_COOKIES sul worker',
  ],
  [
    'unavailable',
    'il video non è disponibile (rimosso, privato o bloccato nella regione del worker)',
  ],
  [
    'media_unavailable',
    'YouTube ha risposto, ma nessuno dei client provati ha dato un file scaricabile: riprova tra qualche minuto',
  ],
  ['file too large or not downloadable', 'il file è troppo grande o non è scaricabile'],
  // Errore di yt-dlp non riconosciuto: quasi sempre yt-dlp è rimasto indietro rispetto a un cambio
  // di YouTube. Si aggiorna ricostruendo l'immagine del worker (yt-dlp non è pinnato).
  [
    'extraction failed',
    'yt-dlp sul worker non è riuscito a leggere il video: riprova; se succede con tutti i video, ridistribuisci il worker (senza cache) per aggiornare yt-dlp',
  ],
  [
    'download failed',
    'yt-dlp sul worker non è riuscito a scaricare il file: riprova; se succede con tutti i video, ridistribuisci il worker (senza cache) per aggiornare yt-dlp',
  ],
]);

/**
 * Il controllo anti-bot di YouTube, detto in base alle leve GIÀ attive sul worker: il codice arriva
 * come `youtube_bot_check`, `youtube_bot_check+proxy`, `youtube_bot_check+cookies+proxy`,
 * `youtube_bot_check+warp` (fermata anche l'uscita da Cloudflare WARP) o `…+warp_down` (WARP acceso ma
 * non pronto). Così l'owner non si sente dire «accendi WARP» o «imposta il proxy» quando ci sono già.
 */
function botCheckHint(levers: ReadonlySet<string>): string {
  const blocked =
    'YouTube ha fermato il worker con il controllo anti-bot («Sign in to confirm you’re not a bot»)';
  const cookies = levers.has('cookies');
  const proxy = levers.has('proxy');
  if (levers.has('warp_down')) {
    return `${blocked} e l’uscita da Cloudflare WARP non era pronta: riprova tra un minuto`;
  }
  if (levers.has('warp')) {
    const next = cookies
      ? 'riesporta cookies.txt sul worker o usa un proxy residenziale (YTDLP_PROXY)'
      : 'servono i cookie (YTDLP_COOKIES) o un proxy residenziale (YTDLP_PROXY)';
    return `${blocked} anche uscendo da Cloudflare WARP: di solito passa riprovando più tardi; se continua, ${next}`;
  }
  if (cookies && proxy) {
    return `${blocked} anche con i cookie e il proxy: riesporta cookies.txt sul worker e usa un proxy residenziale o mobile (non datacenter)`;
  }
  if (proxy) {
    return `${blocked} anche passando dal proxy: il suo IP è bloccato come quello del worker; serve un proxy residenziale o mobile (non datacenter), oppure i cookie (YTDLP_COOKIES)`;
  }
  if (cookies) {
    return `${blocked} anche con i cookie: sono scaduti o l’account è stato segnalato; riesporta cookies.txt sul worker, oppure accendi l’uscita da Cloudflare WARP (YTDLP_WARP=1) o imposta YTDLP_PROXY`;
  }
  return `${blocked}: accendi sul worker l’uscita gratuita da Cloudflare WARP (YTDLP_WARP=1), oppure imposta YTDLP_PROXY o YTDLP_COOKIES`;
}

/** Dettaglio leggibile di una risposta non-2xx del worker: codice noto → rimedio, altrimenti lo stato. */
async function workerFailureDetail(res: Response): Promise<string> {
  const body = (await res.json().catch(() => null)) as { detail?: unknown } | null;
  const code = typeof body?.detail === 'string' ? body.detail : '';
  const [kind, ...levers] = code.split('+');
  if (kind === 'youtube_bot_check') return botCheckHint(new Set(levers));
  const hint = WORKER_FAILURE_HINTS.get(code);
  if (hint) return hint;
  if (res.status === 401) {
    return 'il worker ha rifiutato la chiave: YTDLP_SERVICE_KEY (su Vercel) e WORKER_API_KEY (sul worker) devono avere lo stesso valore';
  }
  if (res.status === 503 && code.startsWith('worker not configured')) {
    return 'il worker non ha ancora una chiave: imposta WORKER_API_KEY sul worker e ridistribuiscilo';
  }
  if (body === null && (res.status === 502 || res.status === 503 || res.status === 504)) {
    // Nessuna risposta JSON del worker: l'errore è della piattaforma che lo ospita (processo
    // interrotto a metà download, di solito per memoria esaurita, o riavvio in corso).
    return `il worker si è interrotto durante il download (HTTP ${res.status}: memoria esaurita o riavvio): riprova tra un minuto; se si ripete, il video è troppo pesante per il piano del worker`;
  }
  return `il servizio ha risposto HTTP ${res.status}`;
}

/**
 * Chiama il worker yt-dlp esterno (POST <base>/download con {url|query}) e normalizza la risposta in un
 * VideoResult. Mai throw: rete/timeout/HTTP non-2xx/corpo non valido → esito `failed` con un dettaglio
 * breve e senza segreti; worker non configurato → `not_configured`.
 */
export async function resolveVideoDownload(
  intent: VideoIntent,
  env: Env = process.env,
  fetchImpl: FetchLike = fetch,
  timeoutMs: number = BOT_VIDEO_WORKER_TIMEOUT_MS,
): Promise<BotVideoOutcome> {
  const base = ytdlpServiceUrl(env);
  if (!base) return { status: 'not_configured' };
  const key = ytdlpServiceKey(env);
  const payload = intent.url ? { url: intent.url } : { query: intent.query };

  let res: Response;
  try {
    res = await fetchImpl(`${base}/download`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json',
        ...(key ? { authorization: `Bearer ${key}` } : {}),
      },
      body: JSON.stringify({ ...payload, format: 'best' }),
      cache: 'no-store',
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch {
    return { status: 'failed', detail: WORKER_TIMEOUT_DETAIL };
  }

  if (!res.ok) return { status: 'failed', detail: await workerFailureDetail(res) };

  const data = (await res.json().catch(() => null)) as unknown;
  const parsed = BotVideoWorkerResponseSchema.safeParse(data);
  if (!parsed.success) return { status: 'failed', detail: 'risposta del servizio non valida' };

  return {
    status: 'ok',
    result: {
      mediaUrl: parsed.data.url,
      title: clean(parsed.data.title ?? undefined) ?? intent.title,
      ext: clean(parsed.data.ext ?? undefined) ?? null,
      durationSeconds: parsed.data.durationSeconds ?? null,
      filesize: parsed.data.filesize ?? null,
    },
  };
}

const WORKER_TIMEOUT_DETAIL = 'il servizio di download non ha risposto in tempo';
/** Il worker gratuito su Render dorme dopo 15 minuti: svegliarlo richiede ~15-20 s (misurato). */
export const WORKER_COLD_START_DETAIL =
  'il servizio di download si stava avviando dopo una pausa (piano gratuito): riprova fra 30 secondi';
/** Un /health più lento di così vuol dire che il worker si stava svegliando. */
export const WORKER_COLD_START_MS = 8_000;

/**
 * Sveglia il worker (GET /health: pubblico, nessuna chiave) senza aspettarlo. Ritorna quanto ci ha
 * messo, o null se non ha risposto entro il timeout del download.
 */
export function wakeVideoWorker(
  env: Env = process.env,
  fetchImpl: FetchLike = fetch,
): Promise<number | null> {
  const base = ytdlpServiceUrl(env);
  if (!base) return Promise.resolve(null);
  const started = Date.now();
  return fetchImpl(`${base}/health`, {
    cache: 'no-store',
    signal: AbortSignal.timeout(BOT_VIDEO_WORKER_TIMEOUT_MS + BOT_VIDEO_AI_TIMEOUT_MS),
  })
    .then(async (res) => {
      await res.body?.cancel().catch(() => undefined);
      return Date.now() - started;
    })
    .catch(() => null);
}

/**
 * Tempo totale entro cui requestBotVideo deve finire, anche riprovando: il webhook ha 120 s e dopo il
 * video servono ancora l'invio su Telegram e l'MP3 per il sito.
 */
export const BOT_VIDEO_TOTAL_BUDGET_MS = 85_000;
/** Sotto questo margine un secondo tentativo non ha senso: un download vero richiede qualche secondo. */
export const BOT_VIDEO_MIN_RETRY_MS = 10_000;

/**
 * Interpreta la richiesta e risolve il download in un solo passo (AI + worker). Mai throw. Mentre l'AI
 * interpreta, il worker viene svegliato in parallelo. Se il download scade mentre il worker si stava
 * ancora avviando (piano gratuito di Render: dorme dopo 15 minuti), si aspetta che finisca di
 * svegliarsi e si RIPROVA da soli una volta, nel tempo che resta; solo se neanche così basta, il
 * messaggio chiede di riprovare.
 */
export async function requestBotVideo(
  input: string,
  env: Env = process.env,
  fetchImpl: FetchLike = fetch,
  budgetMs: number = BOT_VIDEO_TOTAL_BUDGET_MS,
): Promise<BotVideoOutcome> {
  const started = Date.now();
  const left = () => budgetMs - (Date.now() - started);
  const wake = wakeVideoWorker(env, fetchImpl);
  const intent = await interpretVideoRequest(input, env).catch(
    (): VideoIntent => ({ url: extractUrl(input), query: input, title: input }),
  );
  const result = await resolveVideoDownload(
    intent,
    env,
    fetchImpl,
    Math.min(BOT_VIDEO_WORKER_TIMEOUT_MS, Math.max(left(), BOT_VIDEO_MIN_RETRY_MS)),
  );
  if (result.status !== 'failed' || result.detail !== WORKER_TIMEOUT_DETAIL) return result;

  // Il risveglio è finito? Si aspetta al più un attimo: se è ancora in corso, il worker dormiva.
  const pending = Symbol('pending');
  const wakeMs = await Promise.race([
    wake,
    new Promise<typeof pending>((r) => setTimeout(() => r(pending), 50)),
  ]);
  const wasCold = wakeMs === pending || wakeMs === null || wakeMs >= WORKER_COLD_START_MS;
  if (!wasCold) return result; // il worker era sveglio: il timeout è del download stesso

  // Si aspetta la fine del risveglio (senza sforare il budget), poi un secondo tentativo.
  let awake = wakeMs !== pending && wakeMs !== null;
  if (wakeMs === pending && left() > BOT_VIDEO_MIN_RETRY_MS) {
    const timedOut = Symbol('timedOut');
    const woke = await Promise.race([
      wake,
      new Promise<typeof timedOut>((r) =>
        setTimeout(() => r(timedOut), Math.max(0, left() - BOT_VIDEO_MIN_RETRY_MS)),
      ),
    ]);
    awake = woke !== timedOut && woke !== null;
  }
  if (awake && left() >= BOT_VIDEO_MIN_RETRY_MS) {
    const retry = await resolveVideoDownload(
      intent,
      env,
      fetchImpl,
      Math.min(BOT_VIDEO_WORKER_TIMEOUT_MS, left()),
    );
    if (retry.status !== 'failed' || retry.detail !== WORKER_TIMEOUT_DETAIL) return retry;
  }
  return { status: 'failed', detail: WORKER_COLD_START_DETAIL };
}

/** Nome di un file del worker (quello del link …/file/<nome>), o null per ogni altro URL. */
export function workerFileName(mediaUrl: string): string | null {
  try {
    const match = /\/file\/([0-9a-f]{32}\.[A-Za-z0-9]{1,8})$/.exec(new URL(mediaUrl).pathname);
    return match?.[1] ?? null;
  } catch {
    return null;
  }
}

/** Attesa massima della cancellazione: è un'operazione istantanea sul worker. */
export const WORKER_DELETE_TIMEOUT_MS = 5_000;

/**
 * Cancella SUBITO un file dal worker (DELETE /file/<nome>) appena non serve più, invece di lasciarlo
 * lì fino alla pulizia automatica (FILE_TTL_SECONDS): il disco del piano gratuito è piccolo. Mai
 * throw; true se il worker ha risposto 2xx. Senza worker configurato o con un nome non valido: false.
 */
export async function deleteWorkerFile(
  name: string | null,
  env: Env = process.env,
  fetchImpl: FetchLike = fetch,
): Promise<boolean> {
  const base = ytdlpServiceUrl(env);
  if (!base || !name || !/^[0-9a-f]{32}\.[A-Za-z0-9]{1,8}$/.test(name)) return false;
  const key = ytdlpServiceKey(env);
  try {
    const res = await fetchImpl(`${base}/file/${name}`, {
      method: 'DELETE',
      headers: key ? { authorization: `Bearer ${key}` } : {},
      cache: 'no-store',
      signal: AbortSignal.timeout(WORKER_DELETE_TIMEOUT_MS),
    });
    await res.body?.cancel().catch(() => undefined);
    return res.ok;
  } catch {
    return false;
  }
}
