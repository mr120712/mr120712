// @polsia:user-owned — Google Cloud Storage con la STESSA forma di API di @vercel/blob.
//
// I moduli di Solco usano head/get/put/del/list di @vercel/blob. Questo adattatore espone le stesse
// funzioni, con gli stessi risultati e le stesse classi d'errore (BlobNotFoundError,
// BlobPreconditionFailedError, BlobError "already exists"), su un bucket GCS PRIVATO:
//   - `access` e `token` sono ignorati: nel bucket nulla è pubblico (public access prevention);
//   - l'etag è la `generation` dell'oggetto: `ifMatch` → ifGenerationMatch, sola creazione →
//     ifGenerationMatch=0;
//   - l'URL di un oggetto è https://storage.googleapis.com/<bucket>/<chiave>: identifica l'oggetto
//     ma NON è leggibile senza credenziali. Al browser e a terzi si danno URL firmati a scadenza
//     (`signedObjectUrl`).
// Le chiavi sono le stesse di Vercel Blob (la migrazione le conserva), quindi un vecchio URL
// *.blob.vercel-storage.com viene ricondotto alla stessa chiave.
import 'server-only';

import { createHash, randomBytes } from 'node:crypto';

import { BlobError, BlobNotFoundError, BlobPreconditionFailedError } from '@vercel/blob';

import {
  type GcpAuthDeps,
  type GcpConfig,
  gcpAccessToken,
  gcpConfig,
  gcpSignBlob,
} from './gcp-auth.server';

export const GCS_HOST = 'storage.googleapis.com';
const API = `https://${GCS_HOST}/storage/v1`;
const UPLOAD_API = `https://${GCS_HOST}/upload/storage/v1`;
const DEFAULT_TIMEOUT_MS = 30_000;
const DELETE_CONCURRENCY = 8;

let depsOverride: GcpAuthDeps = {};
/** Solo per i test: fetch e token OIDC finti. */
export function setGcsTestDeps(deps: GcpAuthDeps): void {
  depsOverride = deps;
}

function config(): GcpConfig {
  const cfg = gcpConfig();
  if (!cfg) throw new BlobError('Google Cloud Storage non è configurato (GCS_BUCKET/GCP_*).');
  return cfg;
}

function doFetch(): typeof fetch {
  return depsOverride.fetchImpl ?? fetch;
}

// --- chiavi e URL ----------------------------------------------------------------------------

/** Codifica RFC 3986 di ogni segmento (anche !'()*), come vuole la firma V4. */
export function encodeObjectKey(key: string): string {
  return key
    .split('/')
    .map((s) =>
      encodeURIComponent(s).replace(
        /[!'()*]/g,
        (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
      ),
    )
    .join('/');
}

/** URL canonico (identità, non pubblico) di una chiave. */
export function gcsObjectUrl(key: string, bucket = config().bucket): string {
  return `https://${GCS_HOST}/${bucket}/${encodeObjectKey(key)}`;
}

function decodeIfEncoded(value: string): string {
  if (!/%[0-9A-Fa-f]{2}/.test(value)) return value;
  try {
    return value.split('/').map(decodeURIComponent).join('/');
  } catch {
    return value;
  }
}

/**
 * true per un URL di un oggetto del NOSTRO bucket (https, host esatto, niente credenziali/porta).
 * Con `bucket` assente usa la configurazione; false se non configurato.
 */
export function isGcsObjectUrl(value: string, bucket?: string): boolean {
  return gcsKeyFromUrl(value, bucket) !== null;
}

/** Chiave dell'oggetto da un URL del nostro bucket, o null. */
export function gcsKeyFromUrl(value: string, bucket?: string): string | null {
  const name = bucket ?? gcpConfig()?.bucket;
  if (!name) return null;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || url.hostname !== GCS_HOST) return null;
  if (url.username || url.password || url.port) return null;
  const prefix = `/${name}/`;
  if (!url.pathname.startsWith(prefix)) return null;
  const key = decodeIfEncoded(url.pathname.slice(prefix.length));
  if (!key || key.split('/').some((s) => s === '' || s === '.' || s === '..')) return null;
  return key;
}

/** Chiave da un URL (nostro bucket o vecchio Vercel Blob) o da un pathname (anche codificato). */
export function toObjectKey(urlOrPathname: string): string {
  if (/^https?:\/\//i.test(urlOrPathname)) {
    const own = gcsKeyFromUrl(urlOrPathname, config().bucket);
    if (own) return own;
    const url = new URL(urlOrPathname);
    if (url.protocol === 'https:' && url.hostname.endsWith('.blob.vercel-storage.com')) {
      return decodeIfEncoded(url.pathname.replace(/^\/+/, ''));
    }
    throw new BlobError(`URL non appartenente allo storage di Solco: ${url.hostname}`);
  }
  return decodeIfEncoded(urlOrPathname.replace(/^\/+/, ''));
}

// --- HTTP ------------------------------------------------------------------------------------

async function authed(
  url: string,
  init: RequestInit & { timeoutMs?: number; abortSignal?: AbortSignal } = {},
): Promise<Response> {
  const cfg = config();
  const token = await gcpAccessToken(cfg, depsOverride);
  const headers = new Headers(init.headers);
  headers.set('authorization', `Bearer ${token}`);
  const timeout = AbortSignal.timeout(init.timeoutMs ?? DEFAULT_TIMEOUT_MS);
  const signal = init.abortSignal ? AbortSignal.any([init.abortSignal, timeout]) : timeout;
  return doFetch()(url, { ...init, headers, signal, cache: 'no-store' });
}

function objectPath(key: string): string {
  return `${API}/b/${encodeURIComponent(config().bucket)}/o/${encodeURIComponent(key)}`;
}

async function failure(res: Response, what: string): Promise<never> {
  // Il corpo d'errore di GCS è utile ma corto; niente header (contengono il token).
  const detail = (await res.text().catch(() => '')).slice(0, 200).replace(/\s+/g, ' ');
  if (res.status === 404) throw new BlobNotFoundError();
  if (res.status === 412) throw new BlobPreconditionFailedError();
  throw new BlobError(`GCS ${what}: HTTP ${res.status} ${detail}`);
}

type GcsObject = {
  name: string;
  size?: string;
  contentType?: string;
  contentDisposition?: string;
  cacheControl?: string;
  generation?: string;
  updated?: string;
  timeCreated?: string;
};

function downloadUrlOf(url: string): string {
  return `${url}?download=1`;
}

function headResultOf(obj: GcsObject) {
  const url = gcsObjectUrl(obj.name);
  return {
    size: Number(obj.size ?? 0),
    uploadedAt: new Date(obj.updated ?? obj.timeCreated ?? 0),
    pathname: obj.name,
    contentType: obj.contentType ?? 'application/octet-stream',
    contentDisposition: obj.contentDisposition ?? '',
    url,
    downloadUrl: downloadUrlOf(url),
    cacheControl: obj.cacheControl ?? '',
    etag: obj.generation ?? '',
  };
}

type CommonOptions = { abortSignal?: AbortSignal; [key: string]: unknown };

// --- API compatibile con @vercel/blob ----------------------------------------------------------

export async function head(urlOrPathname: string, options: CommonOptions = {}) {
  const key = toObjectKey(urlOrPathname);
  const res = await authed(
    `${objectPath(key)}?fields=name,size,contentType,contentDisposition,cacheControl,generation,updated,timeCreated`,
    {
      abortSignal: options.abortSignal,
    },
  );
  if (!res.ok) await failure(res, 'head');
  return headResultOf((await res.json()) as GcsObject);
}

type GetOptions = CommonOptions & { headers?: HeadersInit };

/** Come `get` di @vercel/blob: null se l'oggetto non esiste; statusCode 200 anche per un Range. */
export async function get(urlOrPathname: string, options: GetOptions = { access: 'private' }) {
  const key = toObjectKey(urlOrPathname);
  const headers = new Headers(options.headers);
  const res = await authed(`${objectPath(key)}?alt=media`, {
    headers,
    abortSignal: options.abortSignal,
    timeoutMs: 120_000,
  });
  if (res.status === 404) {
    await res.body?.cancel().catch(() => {});
    return null;
  }
  if (res.status === 416) {
    await res.body?.cancel().catch(() => {});
    throw new BlobError('GCS get: intervallo non soddisfacibile');
  }
  if (!res.ok || !res.body) await failure(res, 'get');
  const range = res.headers.get('content-range');
  const total = range
    ? Number(range.split('/')[1])
    : Number(res.headers.get('content-length') ?? 0);
  const url = gcsObjectUrl(key);
  return {
    statusCode: 200 as const,
    stream: res.body as ReadableStream<Uint8Array>,
    headers: res.headers,
    blob: {
      url,
      downloadUrl: downloadUrlOf(url),
      pathname: key,
      contentDisposition: res.headers.get('content-disposition') ?? '',
      cacheControl: res.headers.get('cache-control') ?? '',
      uploadedAt: new Date(res.headers.get('last-modified') ?? 0),
      etag: res.headers.get('x-goog-generation') ?? '',
      contentType: res.headers.get('content-type') ?? 'application/octet-stream',
      size: Number.isFinite(total) ? total : 0,
    },
  };
}

type PutBody = string | ArrayBuffer | ArrayBufferView | Blob | ReadableStream<Uint8Array> | Buffer;
type PutOptions = CommonOptions & {
  contentType?: string;
  addRandomSuffix?: boolean;
  allowOverwrite?: boolean;
  ifMatch?: string;
  cacheControlMaxAge?: number;
};

async function toBuffer(body: PutBody): Promise<Buffer> {
  if (typeof body === 'string') return Buffer.from(body, 'utf8');
  if (Buffer.isBuffer(body)) return body;
  if (body instanceof ArrayBuffer) return Buffer.from(body);
  if (ArrayBuffer.isView(body)) return Buffer.from(body.buffer, body.byteOffset, body.byteLength);
  if (typeof Blob !== 'undefined' && body instanceof Blob)
    return Buffer.from(await body.arrayBuffer());
  return Buffer.from(await new Response(body as ReadableStream<Uint8Array>).arrayBuffer());
}

/** Inserisce un suffisso casuale prima dell'estensione, come fa Vercel Blob. */
export function withRandomSuffix(
  key: string,
  random = randomBytes(15).toString('base64url'),
): string {
  const slash = key.lastIndexOf('/');
  const dot = key.lastIndexOf('.');
  const suffix = random.replace(/[^A-Za-z0-9]/g, '').slice(0, 20);
  if (dot > slash + 1) return `${key.slice(0, dot)}-${suffix}${key.slice(dot)}`;
  return `${key}-${suffix}`;
}

export async function put(pathname: string, body: PutBody, options: PutOptions = {}) {
  let key = pathname.replace(/^\/+/, '');
  if (options.addRandomSuffix) key = withRandomSuffix(key);
  const contentType = options.contentType ?? 'application/octet-stream';
  const metadata: Record<string, string> = { name: key, contentType };
  if (typeof options.cacheControlMaxAge === 'number') {
    metadata.cacheControl = `private, max-age=${Math.max(0, Math.floor(options.cacheControlMaxAge))}`;
  }
  const params = new URLSearchParams({ uploadType: 'multipart' });
  if (options.ifMatch) params.set('ifGenerationMatch', options.ifMatch);
  else if (!options.allowOverwrite) params.set('ifGenerationMatch', '0');

  const data = await toBuffer(body);
  const boundary = `solco-${randomBytes(12).toString('hex')}`;
  const multipart = Buffer.concat([
    Buffer.from(
      `--${boundary}\r\ncontent-type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n--${boundary}\r\ncontent-type: ${contentType}\r\n\r\n`,
    ),
    data,
    Buffer.from(`\r\n--${boundary}--`),
  ]);
  const res = await authed(`${UPLOAD_API}/b/${encodeURIComponent(config().bucket)}/o?${params}`, {
    method: 'POST',
    headers: { 'content-type': `multipart/related; boundary=${boundary}` },
    body: multipart,
    abortSignal: options.abortSignal,
    timeoutMs: 120_000,
  });
  if (res.status === 412 && !options.ifMatch) {
    await res.body?.cancel().catch(() => {});
    // Stesso messaggio che usa @vercel/blob: i moduli lo riconoscono con /already exists/.
    throw new BlobError(
      'This blob already exists, use `allowOverwrite: true` if you want to overwrite it.',
    );
  }
  if (!res.ok) await failure(res, 'put');
  const obj = (await res.json()) as GcsObject;
  const result = headResultOf(obj);
  return {
    url: result.url,
    downloadUrl: result.downloadUrl,
    pathname: result.pathname,
    contentType: result.contentType,
    contentDisposition: result.contentDisposition,
    etag: result.etag,
  };
}

/** Come `del` di @vercel/blob: uno o più oggetti; un oggetto già assente non è un errore. */
export async function del(urlOrPathname: string | string[], options: CommonOptions = {}) {
  const keys = (Array.isArray(urlOrPathname) ? urlOrPathname : [urlOrPathname]).map(toObjectKey);
  const ifMatch = typeof options.ifMatch === 'string' && keys.length === 1 ? options.ifMatch : null;
  let index = 0;
  const worker = async () => {
    while (index < keys.length) {
      const key = keys[index++];
      if (key === undefined) break;
      const url = `${objectPath(key)}${ifMatch ? `?ifGenerationMatch=${encodeURIComponent(ifMatch)}` : ''}`;
      const res = await authed(url, { method: 'DELETE', abortSignal: options.abortSignal });
      if (res.status === 404) {
        await res.body?.cancel().catch(() => {});
        continue;
      }
      if (!res.ok) await failure(res, 'delete');
      await res.body?.cancel().catch(() => {});
    }
  };
  await Promise.all(Array.from({ length: Math.min(DELETE_CONCURRENCY, keys.length) }, worker));
}

type ListOptions = CommonOptions & { prefix?: string; cursor?: string; limit?: number };

export async function list(options: ListOptions = {}) {
  const params = new URLSearchParams({
    maxResults: String(Math.min(Math.max(options.limit ?? 1000, 1), 1000)),
    fields: 'items(name,size,generation,updated,timeCreated),nextPageToken',
  });
  if (options.prefix) params.set('prefix', options.prefix);
  if (options.cursor) params.set('pageToken', options.cursor);
  const res = await authed(`${API}/b/${encodeURIComponent(config().bucket)}/o?${params}`, {
    abortSignal: options.abortSignal,
  });
  if (!res.ok) await failure(res, 'list');
  const body = (await res.json()) as { items?: GcsObject[]; nextPageToken?: string };
  const blobs = (body.items ?? []).map((obj) => {
    const r = headResultOf(obj);
    return {
      url: r.url,
      downloadUrl: r.downloadUrl,
      pathname: r.pathname,
      size: r.size,
      uploadedAt: r.uploadedAt,
      etag: r.etag,
    };
  });
  return { blobs, cursor: body.nextPageToken, hasMore: Boolean(body.nextPageToken) };
}

// --- URL firmati V4 (letture e upload diretti, senza chiavi: firma con IAM signBlob) ---------

function sha256Hex(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function rfc3986(value: string): string {
  return encodeURIComponent(value).replace(
    /[!'()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

export type SignedUrlOptions = {
  method: 'GET' | 'PUT' | 'HEAD';
  /** Validità in secondi (max 7 giorni). */
  expiresInSeconds: number;
  /** Header che il client DEVE inviare identici (es. content-type per un PUT). */
  headers?: Record<string, string>;
  /** Parametri di risposta firmati (es. response-content-disposition). */
  query?: Record<string, string>;
  now?: Date;
};

/** URL firmato V4 (path-style) per una chiave del bucket. */
export async function signedObjectUrl(key: string, options: SignedUrlOptions): Promise<string> {
  const cfg = config();
  const now = options.now ?? new Date();
  const stamp = now
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d{3}/, '');
  const date = stamp.slice(0, 8);
  const scope = `${date}/auto/storage/goog4_request`;
  const headers: Record<string, string> = { host: GCS_HOST };
  for (const [k, v] of Object.entries(options.headers ?? {})) headers[k.toLowerCase()] = v.trim();
  const headerNames = Object.keys(headers).sort();
  const signedHeaders = headerNames.join(';');
  const query: Record<string, string> = {
    'X-Goog-Algorithm': 'GOOG4-RSA-SHA256',
    'X-Goog-Credential': `${cfg.serviceAccount}/${scope}`,
    'X-Goog-Date': stamp,
    'X-Goog-Expires': String(Math.min(Math.max(Math.floor(options.expiresInSeconds), 1), 604_800)),
    'X-Goog-SignedHeaders': signedHeaders,
    ...(options.query ?? {}),
  };
  const canonicalQuery = Object.entries(query)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([k, v]) => `${rfc3986(k)}=${rfc3986(v)}`)
    .join('&');
  const canonicalUri = `/${cfg.bucket}/${encodeObjectKey(key)}`;
  const canonicalHeaders = headerNames.map((h) => `${h}:${headers[h]}\n`).join('');
  const canonicalRequest = [
    options.method,
    canonicalUri,
    canonicalQuery,
    canonicalHeaders,
    signedHeaders,
    'UNSIGNED-PAYLOAD',
  ].join('\n');
  const stringToSign = ['GOOG4-RSA-SHA256', stamp, scope, sha256Hex(canonicalRequest)].join('\n');
  const signature = (await gcpSignBlob(cfg, stringToSign, depsOverride)).toString('hex');
  return `https://${GCS_HOST}${canonicalUri}?${canonicalQuery}&X-Goog-Signature=${signature}`;
}

/** URL firmato di lettura (GET) per un URL/chiave del nostro storage. */
export async function signedReadUrl(
  urlOrPathname: string,
  options: { expiresInSeconds?: number; download?: string | null } = {},
): Promise<string> {
  const key = toObjectKey(urlOrPathname);
  const query: Record<string, string> = {};
  if (options.download) {
    query['response-content-disposition'] =
      `attachment; filename*=UTF-8''${rfc3986(options.download)}`;
  }
  return signedObjectUrl(key, {
    method: 'GET',
    expiresInSeconds: options.expiresInSeconds ?? 3600,
    query,
  });
}

/** URL firmato per un upload diretto dal browser (PUT), con tipo e dimensione massima vincolati. */
export async function signedUploadUrl(
  key: string,
  options: { contentType: string; maxBytes: number; expiresInSeconds?: number },
): Promise<{ url: string; headers: Record<string, string> }> {
  const headers = {
    'content-type': options.contentType,
    'x-goog-content-length-range': `0,${Math.floor(options.maxBytes)}`,
    // Sola creazione: un upload non può sovrascrivere un oggetto esistente.
    'x-goog-if-generation-match': '0',
  };
  const url = await signedObjectUrl(key, {
    method: 'PUT',
    expiresInSeconds: options.expiresInSeconds ?? 900,
    headers,
  });
  return { url, headers };
}
