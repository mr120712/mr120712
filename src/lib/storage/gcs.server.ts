// @polsia:user-owned — client minimo di Google Cloud Storage (API JSON), senza dipendenze.
//
// Configurazione (variabili su Vercel, mai nel codice):
//   GCS_BUCKET                nome del bucket (es. solco-media)
//   GCS_SERVICE_ACCOUNT_JSON  la chiave JSON di un account di servizio con il ruolo «Storage Object
//                             Admin» SOLO su quel bucket (intera, o codificata in base64)
//
// Autenticazione: JWT firmato RS256 con la chiave dell'account di servizio → token OAuth (1 ora),
// tenuto in memoria fino a 5 minuti prima della scadenza. Gli oggetti restano PRIVATI: il sito li
// legge col token e li serve dalle sue rotte (stream, copertine, download), come i file privati di
// Vercel Blob. Nessuna chiave o token finisce nei log o negli errori.
import 'server-only';
import { createSign } from 'node:crypto';

type Env = Record<string, string | undefined>;
type FetchLike = typeof fetch;

const SCOPE = 'https://www.googleapis.com/auth/devstorage.read_write';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const API = 'https://storage.googleapis.com/storage/v1';
const UPLOAD_API = 'https://storage.googleapis.com/upload/storage/v1';
/** Host «pubblico» degli URL degli oggetti (solo come identificativo: gli oggetti sono privati). */
export const GCS_URL_PREFIX = 'https://storage.googleapis.com/';

export type GcsConfig = { bucket: string; clientEmail: string; privateKey: string };

/** La configurazione, o null se manca/non è valida (allora il sito resta su Vercel Blob). */
export function gcsConfig(env: Env = process.env): GcsConfig | null {
  const bucket = env.GCS_BUCKET?.trim();
  const raw = env.GCS_SERVICE_ACCOUNT_JSON?.trim();
  if (!bucket || !raw || !/^[a-z0-9][a-z0-9._-]{1,220}[a-z0-9]$/.test(bucket)) return null;
  let text = raw;
  if (!text.startsWith('{')) {
    try {
      text = Buffer.from(text, 'base64').toString('utf8');
    } catch {
      return null;
    }
  }
  try {
    const key = JSON.parse(text) as { client_email?: unknown; private_key?: unknown };
    if (typeof key.client_email !== 'string' || typeof key.private_key !== 'string') return null;
    // Le variabili d'ambiente a volte portano «\n» letterali invece degli a capo.
    const privateKey = key.private_key.replace(/\\n/g, '\n');
    if (!privateKey.includes('PRIVATE KEY')) return null;
    return { bucket, clientEmail: key.client_email, privateKey };
  } catch {
    return null;
  }
}

/** Errore di GCS con lo stato HTTP (404 = non trovato, 412 = precondizione fallita). */
export class GcsError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = 'GcsError';
    this.status = status;
  }
}

function base64url(input: Buffer | string): string {
  return Buffer.from(input).toString('base64url');
}

/** Il JWT dell'account di servizio per il token OAuth (esportato per i test). */
export function serviceAccountJwt(config: GcsConfig, nowSeconds: number): string {
  const header = base64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claims = base64url(
    JSON.stringify({
      iss: config.clientEmail,
      scope: SCOPE,
      aud: TOKEN_URL,
      iat: nowSeconds,
      exp: nowSeconds + 3600,
    }),
  );
  const signer = createSign('RSA-SHA256');
  signer.update(`${header}.${claims}`);
  return `${header}.${claims}.${base64url(signer.sign(config.privateKey))}`;
}

let cachedToken: { email: string; token: string; until: number } | null = null;

/** Svuota il token in memoria (test, o dopo un 401). */
export function resetGcsTokenCache(): void {
  cachedToken = null;
}

async function accessToken(config: GcsConfig, fetchImpl: FetchLike, now: number): Promise<string> {
  if (cachedToken && cachedToken.email === config.clientEmail && cachedToken.until > now) {
    return cachedToken.token;
  }
  const res = await fetchImpl(TOKEN_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: serviceAccountJwt(config, Math.floor(now / 1000)),
    }),
    cache: 'no-store',
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new GcsError(res.status, `token Google rifiutato (HTTP ${res.status})`);
  const data = (await res.json()) as { access_token?: string; expires_in?: number };
  if (!data.access_token) throw new GcsError(500, 'token Google mancante');
  cachedToken = {
    email: config.clientEmail,
    token: data.access_token,
    until: now + Math.max(60, (data.expires_in ?? 3600) - 300) * 1000,
  };
  return data.access_token;
}

/** Metadati di un oggetto come li dà l'API JSON. */
export type GcsObject = {
  name: string;
  size: string;
  contentType?: string;
  updated?: string;
  timeCreated?: string;
  generation: string;
  etag?: string;
  cacheControl?: string;
  contentDisposition?: string;
  metadata?: Record<string, string>;
};

export type GcsClient = ReturnType<typeof createGcsClient>;

const enc = (name: string) => encodeURIComponent(name);

/** Il client sul bucket configurato. `fetchImpl`/`now` iniettabili per i test. */
export function createGcsClient(
  config: GcsConfig,
  deps: { fetchImpl?: FetchLike; now?: () => number } = {},
) {
  const fetchImpl = deps.fetchImpl ?? fetch;
  const now = deps.now ?? Date.now;
  const bucket = enc(config.bucket);

  async function call(
    url: string,
    init: RequestInit,
    allow404 = false,
  ): Promise<Response | null> {
    const token = await accessToken(config, fetchImpl, now());
    const headers = new Headers(init.headers);
    headers.set('authorization', `Bearer ${token}`);
    const res = await fetchImpl(url, { ...init, headers, cache: 'no-store' });
    if (res.status === 404 && allow404) {
      await res.body?.cancel().catch(() => undefined);
      return null;
    }
    if (!res.ok && res.status !== 206) {
      if (res.status === 401) resetGcsTokenCache();
      await res.body?.cancel().catch(() => undefined);
      throw new GcsError(res.status, `Google Cloud Storage: HTTP ${res.status}`);
    }
    return res;
  }

  return {
    bucket: config.bucket,

    /** URL identificativo di un oggetto (privato: non si apre senza token). */
    objectUrl(name: string): string {
      return `${GCS_URL_PREFIX}${config.bucket}/${name.split('/').map(enc).join('/')}`;
    },

    /** Una pagina dell'elenco (al più 1000), con il token della pagina dopo. */
    async list(
      opts: { prefix?: string; pageToken?: string; maxResults?: number; signal?: AbortSignal } = {},
    ) {
      const params = new URLSearchParams({
        maxResults: String(opts.maxResults ?? 1000),
        fields:
          'items(name,size,contentType,updated,timeCreated,generation,etag,metadata),nextPageToken',
      });
      if (opts.prefix) params.set('prefix', opts.prefix);
      if (opts.pageToken) params.set('pageToken', opts.pageToken);
      const res = await call(`${API}/b/${bucket}/o?${params}`, { signal: opts.signal });
      const data = (await res?.json()) as { items?: GcsObject[]; nextPageToken?: string };
      return { items: data.items ?? [], nextPageToken: data.nextPageToken };
    },

    /** Metadati, o null se l'oggetto non c'è. */
    async stat(name: string, signal?: AbortSignal): Promise<GcsObject | null> {
      const res = await call(`${API}/b/${bucket}/o/${enc(name)}`, { signal }, true);
      return res ? ((await res.json()) as GcsObject) : null;
    },

    /** Il contenuto (anche una parte, con Range), o null se l'oggetto non c'è. */
    async read(
      name: string,
      opts: { range?: string | null; signal?: AbortSignal } = {},
    ): Promise<Response | null> {
      return call(
        `${API}/b/${bucket}/o/${enc(name)}?alt=media`,
        { headers: opts.range ? { range: opts.range } : {}, signal: opts.signal },
        true,
      );
    },

    /**
     * Scrive un oggetto. `ifGenerationMatch`: '0' = solo se non esiste; una generazione = solo se
     * è ancora quella (scrittura condizionata, come ifMatch di Vercel Blob). 412 se non vale.
     */
    async write(
      name: string,
      body: BodyInit,
      opts: {
        contentType?: string;
        ifGenerationMatch?: string;
        metadata?: Record<string, string>;
        cacheControl?: string;
        contentLength?: number;
        signal?: AbortSignal;
      } = {},
    ): Promise<GcsObject> {
      const params = new URLSearchParams({ uploadType: 'multipart' });
      if (opts.ifGenerationMatch !== undefined) {
        params.set('ifGenerationMatch', opts.ifGenerationMatch);
      }
      const meta: Record<string, unknown> = {
        name,
        contentType: opts.contentType ?? 'application/octet-stream',
      };
      if (opts.metadata) meta.metadata = opts.metadata;
      if (opts.cacheControl) meta.cacheControl = opts.cacheControl;
      // multipart/related: metadati JSON + contenuto, in UNA richiesta.
      const boundary = `solco-${now().toString(36)}-${Math.random().toString(36).slice(2)}`;
      const content = new Uint8Array(await new Response(body).arrayBuffer());
      const head = Buffer.from(
        `--${boundary}\r\ncontent-type: application/json; charset=utf-8\r\n\r\n${JSON.stringify(meta)}\r\n--${boundary}\r\ncontent-type: ${String(meta.contentType)}\r\n\r\n`,
      );
      const tail = Buffer.from(`\r\n--${boundary}--\r\n`);
      const payload = Buffer.concat([head, content, tail]);
      const res = await call(`${UPLOAD_API}/b/${bucket}/o?${params}`, {
        method: 'POST',
        headers: { 'content-type': `multipart/related; boundary=${boundary}` },
        body: payload,
        signal: opts.signal,
      });
      return (await res?.json()) as GcsObject;
    },

    /**
     * Scrive un oggetto IN STREAMING (file grandi: niente copia intera in memoria). I metadati
     * personalizzati si aggiungono dopo con `patch`.
     */
    async writeStream(
      name: string,
      body: ReadableStream<Uint8Array>,
      opts: {
        contentType?: string;
        contentLength?: number;
        ifGenerationMatch?: string;
        signal?: AbortSignal;
      } = {},
    ): Promise<GcsObject> {
      const params = new URLSearchParams({ uploadType: 'media', name });
      if (opts.ifGenerationMatch !== undefined) {
        params.set('ifGenerationMatch', opts.ifGenerationMatch);
      }
      const headers: Record<string, string> = {
        'content-type': opts.contentType ?? 'application/octet-stream',
      };
      if (opts.contentLength !== undefined) headers['content-length'] = String(opts.contentLength);
      const res = await call(`${UPLOAD_API}/b/${bucket}/o?${params}`, {
        method: 'POST',
        headers,
        body,
        // Corpo in streaming (Node fetch): obbligatorio con un ReadableStream.
        duplex: 'half',
        signal: opts.signal,
      } as RequestInit);
      return (await res?.json()) as GcsObject;
    },

    /** Aggiorna i metadati di un oggetto (es. l'etag originale di Vercel Blob dopo la copia). */
    async patch(
      name: string,
      fields: { metadata?: Record<string, string>; cacheControl?: string },
      signal?: AbortSignal,
    ): Promise<GcsObject> {
      const res = await call(`${API}/b/${bucket}/o/${enc(name)}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(fields),
        signal,
      });
      return (await res?.json()) as GcsObject;
    },

    /** Cancella; false se non c'era. */
    async remove(name: string, signal?: AbortSignal): Promise<boolean> {
      const res = await call(
        `${API}/b/${bucket}/o/${enc(name)}`,
        { method: 'DELETE', signal },
        true,
      );
      await res?.body?.cancel().catch(() => undefined);
      return res !== null;
    },
  };
}
