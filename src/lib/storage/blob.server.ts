// @polsia:user-owned — lo STORAGE dei file di Solco, dietro la stessa interfaccia di @vercel/blob
// (list, head, get, put, del e gli errori), così il resto del sito non cambia quando i file passano
// da Vercel Blob a Google Cloud Storage.
//
// Modalità (variabile STORAGE_BACKEND su Vercel):
//   vercel  (predefinita) → solo Vercel Blob, come prima.
//   hybrid  → PASSAGGIO: le scritture vanno su Google; le letture provano Google e, se il file non è
//             ancora stato copiato, Vercel Blob. L'elenco unisce i due (vince Google).
//   gcs     → solo Google Cloud Storage.
// Senza GCS_BUCKET/GCS_SERVICE_ACCOUNT_JSON validi si resta su Vercel Blob qualunque sia la modalità.
//
// Su Google gli oggetti sono PRIVATI: il sito li legge col token e li serve dalle sue rotte. L'URL
// restituito (https://storage.googleapis.com/<bucket>/<percorso>) è solo un identificativo.
// L'etag di un file copiato da Vercel Blob resta quello di prima (metadato vercelEtag): la cache delle
// trascrizioni dei testi, che usa l'etag come versione dell'audio, non si svuota con la copia.
import 'server-only';
import * as vercel from '@vercel/blob';
import {
  createGcsClient,
  GCS_URL_PREFIX,
  type GcsClient,
  GcsError,
  type GcsObject,
  gcsConfig,
} from '@/lib/storage/gcs.server';

export {
  BlobAccessError,
  BlobError,
  BlobNotFoundError,
  BlobPreconditionFailedError,
  type GetBlobResult,
  type HeadBlobResult,
  type ListBlobResult,
  type ListBlobResultBlob,
  type PutBlobResult,
} from '@vercel/blob';

type Env = Record<string, string | undefined>;
export type StorageMode = 'vercel' | 'hybrid' | 'gcs';

/** Metadato con l'etag che il file aveva su Vercel Blob (scritto dalla copia). */
export const VERCEL_ETAG_METADATA = 'vercelEtag';

/** La modalità effettiva: hybrid/gcs solo se Google è configurato davvero. */
export function storageMode(env: Env = process.env): StorageMode {
  const wanted = (env.STORAGE_BACKEND ?? '').trim().toLowerCase();
  if ((wanted === 'hybrid' || wanted === 'gcs') && gcsConfig(env)) return wanted;
  return 'vercel';
}

let cachedClient: { key: string; client: GcsClient } | null = null;

/** Il client Google (null in modalità vercel). Iniettabile per i test con setStorageForTests. */
function gcs(env: Env = process.env): GcsClient | null {
  if (testOverride) return testOverride.gcs;
  const config = gcsConfig(env);
  if (!config) return null;
  const key = `${config.bucket}|${config.clientEmail}`;
  if (!cachedClient || cachedClient.key !== key) {
    cachedClient = { key, client: createGcsClient(config) };
  }
  return cachedClient.client;
}

let testOverride: {
  mode: StorageMode;
  gcs: GcsClient | null;
  vercel?: Partial<typeof vercel>;
} | null = null;

/** Solo per i test: forza modalità, client Google finto e (facoltativo) funzioni di Vercel finte. */
export function setStorageForTests(
  value: { mode: StorageMode; gcs: GcsClient | null; vercel?: Partial<typeof vercel> } | null,
): void {
  testOverride = value;
}

function mode(): StorageMode {
  return testOverride ? testOverride.mode : storageMode();
}

function v(): typeof vercel {
  return testOverride?.vercel ? ({ ...vercel, ...testOverride.vercel } as typeof vercel) : vercel;
}

// ── Percorsi ─────────────────────────────────────────────────────────────────────────────────────

function isVercelUrl(value: string): boolean {
  try {
    return new URL(value).hostname.endsWith('.blob.vercel-storage.com');
  } catch {
    return false;
  }
}

function decodeSegments(value: string): string {
  try {
    return value.split('/').map(decodeURIComponent).join('/');
  } catch {
    return value;
  }
}

/**
 * I percorsi da provare per un URL (Google o Vercel) o un pathname. I chiamanti passano a volte il
 * pathname codificato (encodeBlobPathname) e a volte com'è: si prova la forma indicata da
 * `prefer` e poi l'altra, se diversa.
 */
export function candidatePathnames(urlOrPathname: string, prefer: 'decoded' | 'raw'): string[] {
  if (urlOrPathname.startsWith(GCS_URL_PREFIX)) {
    const rest = urlOrPathname.slice(GCS_URL_PREFIX.length);
    return [decodeSegments(rest.slice(rest.indexOf('/') + 1))];
  }
  if (isVercelUrl(urlOrPathname)) {
    return [decodeSegments(new URL(urlOrPathname).pathname.slice(1))];
  }
  const raw = urlOrPathname.replace(/^\/+/, '');
  const decoded = decodeSegments(raw);
  if (decoded === raw) return [raw];
  return prefer === 'decoded' ? [decoded, raw] : [raw, decoded];
}

function etagOf(object: Pick<GcsObject, 'generation' | 'metadata'>): string {
  return object.metadata?.[VERCEL_ETAG_METADATA] ?? `"gcs-${object.generation}"`;
}

function uploadedAtOf(object: Pick<GcsObject, 'updated' | 'timeCreated'>): Date {
  return new Date(object.updated ?? object.timeCreated ?? 0);
}

// ── list ─────────────────────────────────────────────────────────────────────────────────────────

/**
 * Come list() di Vercel Blob. Con Google tutto l'elenco arriva in UNA pagina (hasMore false): i
 * chiamanti già paginano finché c'è altro. In hybrid unisce Google e Vercel (vince Google).
 */
async function listStore(options: vercel.ListCommandOptions = {}): Promise<vercel.ListBlobResult> {
  const m = mode();
  if (m === 'vercel') return v().list(options) as Promise<vercel.ListBlobResult>;
  const client = gcs();
  if (!client) return v().list(options) as Promise<vercel.ListBlobResult>;
  // Pagine successive alla prima: Google ha già dato tutto.
  if (options.cursor) return { blobs: [], hasMore: false };

  const byPath = new Map<string, vercel.ListBlobResultBlob>();
  let pageToken: string | undefined;
  for (let page = 0; page < 50; page++) {
    const res = await client.list({
      prefix: options.prefix,
      pageToken,
      signal: options.abortSignal,
    });
    for (const item of res.items) {
      if (item.name.endsWith('/')) continue; // «cartelle» vuote della console
      const url = client.objectUrl(item.name);
      byPath.set(item.name, {
        url,
        downloadUrl: url,
        pathname: item.name,
        size: Number(item.size),
        uploadedAt: uploadedAtOf(item),
        etag: etagOf(item),
      });
    }
    pageToken = res.nextPageToken;
    if (!pageToken) break;
  }

  if (m === 'hybrid') {
    let cursor: string | undefined;
    for (let page = 0; page < 50; page++) {
      const res = (await v().list({ ...options, cursor, limit: 1000 })) as vercel.ListBlobResult;
      for (const blob of res.blobs) if (!byPath.has(blob.pathname)) byPath.set(blob.pathname, blob);
      if (!res.hasMore || !res.cursor) break;
      cursor = res.cursor;
    }
  }
  return { blobs: [...byPath.values()], hasMore: false };
}

// ── head ─────────────────────────────────────────────────────────────────────────────────────────

function headFromGcs(client: GcsClient, object: GcsObject): vercel.HeadBlobResult {
  const url = client.objectUrl(object.name);
  return {
    size: Number(object.size),
    uploadedAt: uploadedAtOf(object),
    pathname: object.name,
    contentType: object.contentType ?? 'application/octet-stream',
    contentDisposition: object.contentDisposition ?? '',
    url,
    downloadUrl: url,
    cacheControl: object.cacheControl ?? '',
    etag: etagOf(object),
  };
}

/** Come head() di Vercel Blob: BlobNotFoundError se il file non c'è (in nessuno dei due). */
async function headStore(
  urlOrPathname: string,
  options?: Parameters<typeof vercel.head>[1],
): Promise<vercel.HeadBlobResult> {
  const m = mode();
  const client = m === 'vercel' ? null : gcs();
  if (!client) return v().head(urlOrPathname, options);
  if (!(m === 'hybrid' && isVercelUrl(urlOrPathname))) {
    for (const name of candidatePathnames(urlOrPathname, 'raw')) {
      const object = await client.stat(name, options?.abortSignal);
      if (object) return headFromGcs(client, object);
    }
  } else {
    // URL di Vercel: prima la copia su Google (stesso percorso), poi l'originale.
    const [name] = candidatePathnames(urlOrPathname, 'raw');
    const object = name ? await client.stat(name, options?.abortSignal) : null;
    if (object) return headFromGcs(client, object);
  }
  if (m === 'hybrid') return v().head(urlOrPathname, options);
  throw new vercel.BlobNotFoundError();
}

// ── get ──────────────────────────────────────────────────────────────────────────────────────────

/** Come get() di Vercel Blob (anche con Range negli header): null se il file non c'è. */
async function getStore(
  urlOrPathname: string,
  options: vercel.GetCommandOptions,
): Promise<vercel.GetBlobResult | null> {
  const m = mode();
  const client = m === 'vercel' ? null : gcs();
  if (!client) return v().get(urlOrPathname, options);
  const range = options.headers ? new Headers(options.headers).get('range') : null;
  for (const name of candidatePathnames(urlOrPathname, 'decoded')) {
    const res = await client.read(name, { range, signal: options.abortSignal });
    if (!res?.body) continue;
    const headers = res.headers;
    const total = headers.get('content-range')?.split('/')[1];
    const size = Number(total && total !== '*' ? total : (headers.get('content-length') ?? 0));
    const generation = headers.get('x-goog-generation') ?? '0';
    const vercelEtag = headers.get(`x-goog-meta-${VERCEL_ETAG_METADATA.toLowerCase()}`);
    const url = client.objectUrl(name);
    return {
      statusCode: 200,
      stream: res.body,
      headers,
      blob: {
        url,
        downloadUrl: url,
        pathname: name,
        contentDisposition: headers.get('content-disposition') ?? '',
        cacheControl: headers.get('cache-control') ?? '',
        uploadedAt: new Date(headers.get('last-modified') ?? 0),
        etag: vercelEtag ?? `"gcs-${generation}"`,
        contentType: headers.get('content-type') ?? 'application/octet-stream',
        size,
      },
    };
  }
  if (m === 'hybrid') return v().get(urlOrPathname, options);
  return null;
}

// ── put ──────────────────────────────────────────────────────────────────────────────────────────

const SUFFIX_ALPHABET = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';

/** Come addRandomSuffix di Vercel Blob: «nome-<30 caratteri>.ext». */
export function withRandomSuffix(pathname: string): string {
  let suffix = '';
  for (let i = 0; i < 30; i++) {
    suffix += SUFFIX_ALPHABET[Math.floor(Math.random() * SUFFIX_ALPHABET.length)];
  }
  const slash = pathname.lastIndexOf('/');
  const dot = pathname.lastIndexOf('.');
  return dot > slash + 1
    ? `${pathname.slice(0, dot)}-${suffix}${pathname.slice(dot)}`
    : `${pathname}-${suffix}`;
}

/** Come put() di Vercel Blob. In hybrid/gcs scrive su Google. */
async function putStore(
  pathname: string,
  body: Parameters<typeof vercel.put>[1],
  options: vercel.PutCommandOptions,
): Promise<vercel.PutBlobResult> {
  const m = mode();
  const client = m === 'vercel' ? null : gcs();
  if (!client) return v().put(pathname, body, options);
  const name = options.addRandomSuffix ? withRandomSuffix(pathname) : pathname;
  const contentType = options.contentType ?? 'application/octet-stream';

  let ifGenerationMatch: string | undefined;
  if (options.ifMatch) {
    // ifMatch di Vercel = etag; su Google = generazione: vale solo se il file è ancora quello.
    const current = await client.stat(name, options.abortSignal);
    if (!current || etagOf(current) !== options.ifMatch) {
      throw new vercel.BlobPreconditionFailedError();
    }
    ifGenerationMatch = current.generation;
  } else if (!options.allowOverwrite && !options.addRandomSuffix) {
    ifGenerationMatch = '0';
    // In hybrid un file con lo stesso nome può essere ancora solo su Vercel.
    if (m === 'hybrid') {
      const onVercel = await v()
        .head(pathname, { token: options.token })
        .then(() => true)
        .catch(() => false);
      if (onVercel) throw new vercel.BlobError('This blob already exists');
    }
  }

  try {
    const cacheControl =
      typeof options.cacheControlMaxAge === 'number'
        ? `private, max-age=${options.cacheControlMaxAge}`
        : undefined;
    const object =
      body instanceof ReadableStream
        ? await client.writeStream(name, body as ReadableStream<Uint8Array>, {
            contentType,
            ifGenerationMatch,
            signal: options.abortSignal,
          })
        : await client.write(name, body as BodyInit, {
            contentType,
            ifGenerationMatch,
            cacheControl,
            signal: options.abortSignal,
          });
    const url = client.objectUrl(object.name ?? name);
    return {
      url,
      downloadUrl: url,
      pathname: object.name ?? name,
      contentType,
      contentDisposition: '',
      etag: etagOf(object),
    } as vercel.PutBlobResult;
  } catch (error) {
    if (error instanceof GcsError && error.status === 412) {
      if (ifGenerationMatch === '0') throw new vercel.BlobError('This blob already exists');
      throw new vercel.BlobPreconditionFailedError();
    }
    throw error;
  }
}

// ── del ──────────────────────────────────────────────────────────────────────────────────────────

/** Come del() di Vercel Blob: cancella da Google e (in hybrid) anche l'originale su Vercel. */
async function delStore(
  urlOrPathname: string[] | string,
  options?: vercel.DeleteCommandOptions,
): Promise<void> {
  const m = mode();
  const client = m === 'vercel' ? null : gcs();
  if (!client) return v().del(urlOrPathname, options);
  const items = Array.isArray(urlOrPathname) ? urlOrPathname : [urlOrPathname];
  for (const item of items) {
    const [name] = candidatePathnames(item, 'raw');
    if (name) await client.remove(name, options?.abortSignal);
  }
  if (m === 'hybrid') {
    const onVercel = items.filter((item) => !item.startsWith(GCS_URL_PREFIX));
    if (onVercel.length > 0) {
      await v()
        .del(onVercel, options)
        .catch(() => undefined);
    }
  }
}

// ── Interfaccia pubblica ─────────────────────────────────────────────────────────────────────────
// In modalità vercel si chiama DIRETTAMENTE @vercel/blob (nessun passaggio in più, stessi tempi di
// prima); altrimenti le versioni qui sopra.

/** Come list() di Vercel Blob (vedi listStore). */
export function list(options: vercel.ListCommandOptions = {}): Promise<vercel.ListBlobResult> {
  return mode() === 'vercel'
    ? (v().list(options) as Promise<vercel.ListBlobResult>)
    : listStore(options);
}

/** Come head() di Vercel Blob (vedi headStore). */
export function head(
  urlOrPathname: string,
  options?: Parameters<typeof vercel.head>[1],
): Promise<vercel.HeadBlobResult> {
  return mode() === 'vercel' ? v().head(urlOrPathname, options) : headStore(urlOrPathname, options);
}

/** Come get() di Vercel Blob (vedi getStore). */
export function get(
  urlOrPathname: string,
  options: vercel.GetCommandOptions,
): Promise<vercel.GetBlobResult | null> {
  return mode() === 'vercel' ? v().get(urlOrPathname, options) : getStore(urlOrPathname, options);
}

/** Come put() di Vercel Blob (vedi putStore). */
export function put(
  pathname: string,
  body: Parameters<typeof vercel.put>[1],
  options: vercel.PutCommandOptions,
): Promise<vercel.PutBlobResult> {
  return mode() === 'vercel' ? v().put(pathname, body, options) : putStore(pathname, body, options);
}

/** Come del() di Vercel Blob (vedi delStore). */
export function del(
  urlOrPathname: string[] | string,
  options?: vercel.DeleteCommandOptions,
): Promise<void> {
  return mode() === 'vercel' ? v().del(urlOrPathname, options) : delStore(urlOrPathname, options);
}
