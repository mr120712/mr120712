// @polsia:user-owned — /video del bot Telegram → MP3 sul sito.
// Dopo che il worker yt-dlp (modalità "serve") ha scaricato il video, gli si chiede di convertirlo
// in MP3 (POST /audio: ffmpeg sul worker, nessun nuovo download dalla piattaforma). L'MP3 viene poi
// copiato su Vercel Blob e registrato fra i brani dell'owner (PublicUpload) come NON pubblicato:
// compare nel suo elenco privato «I tuoi brani caricati» su /scarica, dove può ascoltarlo,
// scaricarlo o rimuoverlo. Non entra mai da solo nella libreria pubblica: un file preso dal web non
// porta con sé l'attestazione dei diritti che la pubblicazione richiede.
import 'server-only';
import { z } from 'zod';
import {
  deleteWorkerFile,
  workerFileName,
  ytdlpServiceKey,
  ytdlpServiceUrl,
} from '@/lib/business/bot-video.server';
import { prisma } from '@/lib/db';
import { BOT_MP3_PREFIX } from '@/lib/music/public-uploads.server';
import { del, put } from '@/lib/storage/blob-api.server';

type Env = Record<string, string | undefined>;
type FetchLike = typeof fetch;

export { BOT_MP3_PREFIX };
/** Stesso tetto dei caricamenti dal sito (contratto public-uploads): 40 MB. */
export const BOT_MP3_MAX_BYTES = 40 * 1024 * 1024;
/** Quanti MP3 dal bot può tenere un account (a parte i 3 caricamenti manuali). */
export const BOT_MP3_MAX_PER_USER = 100;
/** Attesa massima della conversione sul worker (il piano gratuito ha poca CPU). */
export const BOT_MP3_CONVERT_TIMEOUT_MS = 60_000;
const FETCH_TIMEOUT_MS = 30_000;

const AudioResponseSchema = z.object({
  url: z.string().url().max(4096),
  file: z.string().max(64).nullish(),
  durationSeconds: z.number().int().nonnegative().max(86_400).nullish(),
  filesize: z.number().int().nonnegative().max(10_000_000_000).nullish(),
  /** Copertina incorporata nell'MP3 (miniatura del video o un suo fotogramma). */
  cover: z.boolean().nullish(),
});

export { workerFileName };

export type BotMp3Outcome =
  | {
      status: 'ok';
      uploadId: string;
      title: string;
      byteLength: number;
      bytes: ArrayBuffer;
      cover: boolean;
    }
  | { status: 'skipped'; detail: string }
  | { status: 'failed'; detail: string };

/** Interruttore: acceso di default; BOT_VIDEO_MP3=0 lo spegne. */
export function botVideoMp3Enabled(env: Env = process.env): boolean {
  const raw = (env.BOT_VIDEO_MP3 ?? '').trim().toLowerCase();
  return !['0', 'false', 'off', 'no'].includes(raw);
}

/** Titolo leggibile e un nome di file sicuro per Blob. */
export function mp3Slug(title: string): string {
  const slug = title
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return slug || 'brano';
}

function convertFailure(status: number): string {
  if (status === 404) return 'il video non è più sul worker (scaduto): rilancia /video';
  if (status === 409) return 'il worker è in modalità "extract": serve WORKER_MODE=serve';
  if (status === 422) return 'il video non ha una traccia audio';
  if (status === 503) return 'il worker è occupato: riprova fra poco';
  if (status === 504) return 'la conversione ci ha messo troppo';
  return `il worker ha risposto HTTP ${status}`;
}

/** Il motivo del rifiuto di Blob in poche parole, senza token né URL firmati (solo nell'owner chat). */
export function blobErrorSummary(error: unknown): string {
  if (!(error instanceof Error)) return 'errore sconosciuto';
  const text = `${error.name}: ${error.message}`
    .replace(/https?:\/\/\S+/g, '<url>')
    .replace(/vercel_blob_rw_\w+/g, '<token>')
    .replace(/^Error: /, '')
    .replace(/Vercel Blob: /g, '');
  return text.slice(0, 160);
}

interface Deps {
  env?: Env;
  fetchImpl?: FetchLike;
  putImpl?: typeof put;
  delImpl?: typeof del;
  db?: Pick<typeof prisma, 'publicUpload'>;
  now?: () => number;
}

const OUT_OF_TIME = 'tempo esaurito: rilancia /video tra poco (il worker è più veloce da sveglio)';
const MIN_STEP_MS = 3_000;

/**
 * Converte in MP3 il video appena scaricato dal worker e lo salva fra i brani (privati) dell'account
 * `userId`. Mai throw: ogni problema torna come `failed` con un dettaglio breve e senza segreti.
 */
export async function importBotVideoAsMp3(
  input: {
    userId: string;
    title: string;
    mediaUrl: string;
    durationSeconds: number | null;
    /** Tempo totale a disposizione (la route ha un maxDuration): ogni passo sta dentro. */
    budgetMs?: number;
  },
  deps: Deps = {},
): Promise<BotMp3Outcome> {
  const env = deps.env ?? process.env;
  const fetchImpl = deps.fetchImpl ?? fetch;
  const putImpl = deps.putImpl ?? put;
  const delImpl = deps.delImpl ?? del;
  const db = deps.db ?? prisma;
  const now = deps.now ?? Date.now;
  const deadline = now() + (input.budgetMs ?? BOT_MP3_CONVERT_TIMEOUT_MS + 2 * FETCH_TIMEOUT_MS);
  /** Timeout di un passo: al più `max`, e mai oltre la scadenza complessiva. */
  const stepTimeout = (max: number) => Math.min(max, deadline - now());

  if (!botVideoMp3Enabled(env)) return { status: 'skipped', detail: 'conversione MP3 spenta' };
  const base = ytdlpServiceUrl(env);
  const file = workerFileName(input.mediaUrl);
  if (!base || !file) {
    return { status: 'skipped', detail: 'serve il worker in modalità "serve" per avere l’MP3' };
  }
  const token = env.BLOB_READ_WRITE_TOKEN;
  if (!token) return { status: 'failed', detail: 'Vercel Blob non è configurato' };

  try {
    const owned = await db.publicUpload.count({
      where: { uploaderUserId: input.userId, blobPathname: { startsWith: BOT_MP3_PREFIX } },
    });
    if (owned >= BOT_MP3_MAX_PER_USER) {
      return {
        status: 'failed',
        detail: `hai già ${owned} MP3 dal bot: rimuovine qualcuno da /scarica`,
      };
    }
  } catch {
    return { status: 'failed', detail: 'database non raggiungibile' };
  }

  // 1-2) Conversione sul worker e prelievo dell'MP3 (poi cancellato dal worker).
  const mp3 = await convertAndFetchBotMp3(input.mediaUrl, {
    env,
    fetchImpl,
    deadline,
    now,
    reserveMs: 15_000,
  });
  if (mp3.status !== 'ok') return mp3;
  const { bytes } = mp3;

  // 3) Copia su Vercel Blob e registrazione privata. Lo store di Solco è PRIVATO (come tutto ciò che il
  // server vi scrive): l'MP3 si legge solo col token, e l'owner lo ascolta/scarica dalla rotta
  // /api/music/public-uploads/<id>/download. Se lo store fosse invece pubblico (che rifiuta gli
  // oggetti privati) si riprova come oggetto pubblico, con URL non indovinabile.
  const title = input.title.trim().slice(0, 200) || 'Brano dal bot';
  const pathname = `${BOT_MP3_PREFIX}${mp3Slug(title)}.mp3`;
  const body = Buffer.from(bytes);
  let blob: { url: string; pathname: string } | null = null;
  let lastError: unknown = null;
  for (const access of ['private', 'public'] as const) {
    const putMs = stepTimeout(FETCH_TIMEOUT_MS);
    if (putMs < MIN_STEP_MS) return { status: 'failed', detail: OUT_OF_TIME };
    try {
      blob = await putImpl(pathname, body, {
        access,
        token,
        addRandomSuffix: true,
        contentType: 'audio/mpeg',
        abortSignal: AbortSignal.timeout(putMs),
      });
      break;
    } catch (error) {
      lastError = error;
    }
  }
  if (!blob) {
    return {
      status: 'failed',
      detail: `salvataggio su Vercel Blob non riuscito (${blobErrorSummary(lastError)})`,
    };
  }

  const duration = mp3.durationSeconds ?? input.durationSeconds ?? 1;
  try {
    const row = await db.publicUpload.create({
      data: {
        uploaderUserId: input.userId,
        title,
        artist: null,
        blobUrl: blob.url,
        blobPathname: blob.pathname,
        mimeType: 'audio/mpeg',
        byteLength: bytes.byteLength,
        durationSeconds: Math.max(1, Math.min(86_400, Math.round(duration))),
        // Privato: solo nell'elenco dell'owner, mai nella libreria pubblica.
        published: false,
      },
      select: { id: true },
    });
    return {
      status: 'ok',
      uploadId: row.id,
      title,
      byteLength: bytes.byteLength,
      bytes,
      cover: mp3.cover,
    };
  } catch {
    // Niente file orfani su Blob se la riga non si scrive.
    await delImpl(blob.url, { token }).catch(() => undefined);
    return { status: 'failed', detail: 'registrazione nel database non riuscita' };
  }
}

/** L'MP3 pronto in memoria, con la durata misurata dal worker (se nota). */
export type BotMp3Bytes =
  | { status: 'ok'; bytes: ArrayBuffer; durationSeconds: number | null; cover: boolean }
  | { status: 'skipped' | 'failed'; detail: string };

/**
 * Chiede al worker l'MP3 del video appena scaricato (POST /audio) e lo preleva in memoria; poi lo
 * cancella dal worker. Ogni passo sta dentro `deadline`, lasciando `reserveMs` a chi chiama (per la
 * copia su Blob). Mai throw. Lo usano /video (MP3 privato) e /evidenza (brani in evidenza).
 */
export async function convertAndFetchBotMp3(
  mediaUrl: string,
  opts: {
    env: Env;
    fetchImpl: FetchLike;
    deadline: number;
    now: () => number;
    reserveMs: number;
    outOfTime?: string;
  },
): Promise<BotMp3Bytes> {
  const { env, fetchImpl, deadline, now } = opts;
  const outOfTime = opts.outOfTime ?? OUT_OF_TIME;
  const stepTimeout = (max: number) => Math.min(max, deadline - now());
  const base = ytdlpServiceUrl(env);
  const file = workerFileName(mediaUrl);
  if (!base || !file) {
    return { status: 'skipped', detail: 'serve il worker in modalità "serve" per avere l’MP3' };
  }

  // 1) Conversione sul worker.
  const convertMs = Math.min(BOT_MP3_CONVERT_TIMEOUT_MS, deadline - now() - opts.reserveMs);
  if (convertMs < MIN_STEP_MS) return { status: 'failed', detail: outOfTime };
  const key = ytdlpServiceKey(env);
  let audio: z.infer<typeof AudioResponseSchema>;
  try {
    const res = await fetchImpl(`${base}/audio`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json',
        ...(key ? { authorization: `Bearer ${key}` } : {}),
      },
      body: JSON.stringify({ file }),
      cache: 'no-store',
      signal: AbortSignal.timeout(convertMs),
    });
    if (!res.ok) return { status: 'failed', detail: convertFailure(res.status) };
    const parsed = AudioResponseSchema.safeParse(await res.json().catch(() => null));
    if (!parsed.success) return { status: 'failed', detail: 'risposta del worker non valida' };
    audio = parsed.data;
  } catch {
    return { status: 'failed', detail: 'la conversione non ha risposto in tempo' };
  }
  if (audio.filesize && audio.filesize > BOT_MP3_MAX_BYTES) {
    await deleteWorkerFile(audio.file ?? workerFileName(audio.url), env, fetchImpl);
    return { status: 'failed', detail: 'l’MP3 supera 40 MB' };
  }

  // 2) Prelievo dell'MP3 dal worker (link firmato, a scadenza).
  const fetchMs = stepTimeout(FETCH_TIMEOUT_MS);
  if (fetchMs < MIN_STEP_MS) return { status: 'failed', detail: outOfTime };
  let bytes: ArrayBuffer;
  try {
    const res = await fetchImpl(audio.url, {
      cache: 'no-store',
      signal: AbortSignal.timeout(fetchMs),
    });
    if (!res.ok) return { status: 'failed', detail: `download dell’MP3: HTTP ${res.status}` };
    bytes = await res.arrayBuffer();
  } catch {
    return { status: 'failed', detail: 'download dell’MP3 non riuscito' };
  } finally {
    // L'MP3 sul worker non serve più (preso, o comunque non recuperabile): via subito dal disco.
    await deleteWorkerFile(audio.file ?? workerFileName(audio.url), env, fetchImpl);
  }
  if (bytes.byteLength === 0) return { status: 'failed', detail: 'MP3 vuoto' };
  if (bytes.byteLength > BOT_MP3_MAX_BYTES)
    return { status: 'failed', detail: 'l’MP3 supera 40 MB' };
  return {
    status: 'ok',
    bytes,
    durationSeconds: audio.durationSeconds ?? null,
    cover: audio.cover === true,
  };
}
