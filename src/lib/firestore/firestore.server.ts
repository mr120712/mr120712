// @polsia:user-owned — Firestore (Firebase) ACCANTO a Postgres, per dati nuovi o in tempo reale.
//
// Postgres (Prisma) resta il database principale. Questo client parla con il database Firestore di
// Solco via REST, con la STESSA identità senza chiavi dello storage (gcp-auth.server.ts):
// token OIDC di Vercel → Workload Identity → service account, che ha roles/datastore.user SOLO
// su questo database (condizione IAM). Le regole di sicurezza Firestore negano tutto ai browser:
// si passa sempre dal server (/api/*).
//
// Variabili: FIRESTORE_PROJECT_ID, FIRESTORE_DATABASE (default "(default)") + le GCP_* dello
// storage (GCP_PROJECT_NUMBER, GCP_WIF_POOL, GCP_WIF_PROVIDER, GCP_SERVICE_ACCOUNT).
import 'server-only';

import { type GcpAuthDeps, type GcpConfig, gcpAccessToken } from '@/lib/storage/gcp-auth.server';

const HOST = 'https://firestore.googleapis.com/v1';
const TIMEOUT_MS = 10_000;
const HEALTH_DOC = '_solco/health';

type Env = Record<string, string | undefined>;

export type FirestoreConfig = {
  projectId: string;
  database: string;
  auth: GcpConfig;
};

export const FIRESTORE_ENV_NAMES = [
  'FIRESTORE_PROJECT_ID',
  'FIRESTORE_DATABASE',
  'GCP_PROJECT_NUMBER',
  'GCP_WIF_POOL',
  'GCP_WIF_PROVIDER',
  'GCP_SERVICE_ACCOUNT',
] as const;

/** Quali variabili il server vede (solo i NOMI, mai i valori). */
export function firestoreEnvPresence(env: Env = process.env): Record<string, boolean> {
  return Object.fromEntries(FIRESTORE_ENV_NAMES.map((n) => [n, Boolean(env[n]?.trim())]));
}

/** Configurazione da variabili d'ambiente, o null se incompleta. */
export function firestoreConfig(env: Env = process.env): FirestoreConfig | null {
  const projectId = env.FIRESTORE_PROJECT_ID?.trim();
  const projectNumber = env.GCP_PROJECT_NUMBER?.trim();
  const pool = env.GCP_WIF_POOL?.trim();
  const provider = env.GCP_WIF_PROVIDER?.trim();
  const serviceAccount = env.GCP_SERVICE_ACCOUNT?.trim();
  if (!projectId || !projectNumber || !pool || !provider || !serviceAccount) return null;
  return {
    projectId,
    database: env.FIRESTORE_DATABASE?.trim() || '(default)',
    // `bucket` non serve all'autenticazione: il token è dello stesso service account.
    auth: { bucket: env.GCS_BUCKET?.trim() ?? '', projectNumber, pool, provider, serviceAccount },
  };
}

export class FirestoreNotConfigured extends Error {}

export class FirestoreError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

let depsOverride: GcpAuthDeps = {};
/** Solo per i test: fetch e token OIDC finti. */
export function setFirestoreTestDeps(deps: GcpAuthDeps): void {
  depsOverride = deps;
}

function config(): FirestoreConfig {
  const cfg = firestoreConfig();
  if (!cfg) throw new FirestoreNotConfigured('Variabili FIRESTORE_PROJECT_ID/GCP_* mancanti.');
  return cfg;
}

// --- valori ----------------------------------------------------------------------------------

export type FirestoreData = { [key: string]: FirestoreValue };
export type FirestoreValue =
  | null
  | boolean
  | number
  | string
  | Date
  | FirestoreValue[]
  | { [key: string]: FirestoreValue };

type Wire = Record<string, unknown>;

export function encodeValue(value: FirestoreValue): Wire {
  if (value === null) return { nullValue: null };
  if (typeof value === 'boolean') return { booleanValue: value };
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new TypeError('Firestore: numero non finito');
    return Number.isInteger(value) ? { integerValue: String(value) } : { doubleValue: value };
  }
  if (typeof value === 'string') return { stringValue: value };
  if (value instanceof Date) return { timestampValue: value.toISOString() };
  if (Array.isArray(value)) return { arrayValue: { values: value.map(encodeValue) } };
  return { mapValue: { fields: encodeFields(value) } };
}

export function encodeFields(data: FirestoreData): Record<string, Wire> {
  const out: Record<string, Wire> = {};
  for (const [k, v] of Object.entries(data)) {
    if (v !== undefined) out[k] = encodeValue(v);
  }
  return out;
}

export function decodeValue(wire: Wire): FirestoreValue {
  if ('nullValue' in wire) return null;
  if ('booleanValue' in wire) return Boolean(wire.booleanValue);
  if ('integerValue' in wire) return Number(wire.integerValue);
  if ('doubleValue' in wire) return Number(wire.doubleValue);
  if ('stringValue' in wire) return String(wire.stringValue);
  if ('timestampValue' in wire) return new Date(String(wire.timestampValue));
  if ('referenceValue' in wire) return String(wire.referenceValue);
  if ('arrayValue' in wire) {
    const values = (wire.arrayValue as { values?: Wire[] }).values ?? [];
    return values.map(decodeValue);
  }
  if ('mapValue' in wire) {
    return decodeFields((wire.mapValue as { fields?: Record<string, Wire> }).fields ?? {});
  }
  return null;
}

export function decodeFields(fields: Record<string, Wire>): FirestoreData {
  const out: FirestoreData = {};
  for (const [k, v] of Object.entries(fields)) out[k] = decodeValue(v);
  return out;
}

// --- percorsi --------------------------------------------------------------------------------

const SEGMENT = /^[A-Za-z0-9_\-.~]{1,200}$/;

/** "raccolta/doc[/sottoraccolta/doc…]": segmenti sicuri, mai "." o "..". */
export function checkPath(path: string, kind: 'document' | 'collection'): string {
  const parts = path.split('/');
  const even = parts.length % 2 === 0;
  if (kind === 'document' ? !even : even)
    throw new TypeError(`Firestore: percorso ${kind} non valido`);
  for (const p of parts) {
    if (!SEGMENT.test(p) || p === '.' || p === '..' || /^__.*__$/.test(p)) {
      throw new TypeError('Firestore: segmento di percorso non valido');
    }
  }
  return parts.map(encodeURIComponent).join('/');
}

function root(cfg: FirestoreConfig): string {
  return `projects/${encodeURIComponent(cfg.projectId)}/databases/${encodeURIComponent(cfg.database)}`;
}

// --- richieste -------------------------------------------------------------------------------

async function call(method: string, url: string, body?: unknown): Promise<Wire | null> {
  const cfg = config();
  const token = await gcpAccessToken(cfg.auth, depsOverride);
  const res = await (depsOverride.fetchImpl ?? fetch)(url, {
    method,
    headers: {
      authorization: `Bearer ${token}`,
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: 'no-store',
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (res.status === 404 && method === 'GET') return null;
  const text = await res.text();
  if (!res.ok) {
    let status = '';
    try {
      status = String((JSON.parse(text) as { error?: { status?: string } }).error?.status ?? '');
    } catch {}
    // Solo codice e stato Google: mai il corpo (può contenere dati).
    throw new FirestoreError(
      `Firestore HTTP ${res.status}${status ? ` ${status}` : ''}`,
      res.status,
    );
  }
  return text ? (JSON.parse(text) as Wire) : {};
}

export type FirestoreDoc = { id: string; data: FirestoreData; updateTime: string };

function toDoc(wire: Wire): FirestoreDoc {
  const name = String(wire.name ?? '');
  return {
    id: name.slice(name.lastIndexOf('/') + 1),
    data: decodeFields((wire.fields as Record<string, Wire>) ?? {}),
    updateTime: String(wire.updateTime ?? ''),
  };
}

/** Documento o null se non esiste. */
export async function getDocument(path: string): Promise<FirestoreDoc | null> {
  const cfg = config();
  const wire = await call('GET', `${HOST}/${root(cfg)}/documents/${checkPath(path, 'document')}`);
  return wire ? toDoc(wire) : null;
}

/**
 * Scrive (sostituisce) un documento. `onlyIfMissing`: fallisce con 409 se esiste già;
 * `ifUpdateTime`: scrive solo se il documento non è cambiato da allora (concorrenza ottimistica).
 */
export async function setDocument(
  path: string,
  data: FirestoreData,
  options: { onlyIfMissing?: boolean; ifUpdateTime?: string } = {},
): Promise<FirestoreDoc> {
  const cfg = config();
  const params = new URLSearchParams();
  if (options.onlyIfMissing) params.set('currentDocument.exists', 'false');
  if (options.ifUpdateTime) params.set('currentDocument.updateTime', options.ifUpdateTime);
  const qs = params.size ? `?${params}` : '';
  const wire = await call(
    'PATCH',
    `${HOST}/${root(cfg)}/documents/${checkPath(path, 'document')}${qs}`,
    { fields: encodeFields(data) },
  );
  return toDoc(wire ?? {});
}

/** Cancella un documento (nessun errore se non esiste). */
export async function deleteDocument(path: string): Promise<void> {
  const cfg = config();
  await call('DELETE', `${HOST}/${root(cfg)}/documents/${checkPath(path, 'document')}`);
}

/** Una pagina di documenti di una raccolta. */
export async function listDocuments(
  collection: string,
  options: { pageSize?: number; pageToken?: string } = {},
): Promise<{ docs: FirestoreDoc[]; nextPageToken: string | null }> {
  const cfg = config();
  const params = new URLSearchParams({
    pageSize: String(Math.min(Math.max(options.pageSize ?? 50, 1), 300)),
  });
  if (options.pageToken) params.set('pageToken', options.pageToken);
  const wire = await call(
    'GET',
    `${HOST}/${root(cfg)}/documents/${checkPath(collection, 'collection')}?${params}`,
  );
  const docs = ((wire?.documents as Wire[] | undefined) ?? []).map(toDoc);
  const next = wire?.nextPageToken;
  return { docs, nextPageToken: typeof next === 'string' && next ? next : null };
}

/** Incremento atomico di campi numerici (crea il documento se manca). */
export async function incrementFields(path: string, by: Record<string, number>): Promise<void> {
  const cfg = config();
  const name = `${root(cfg)}/documents/${checkPath(path, 'document')}`;
  await call('POST', `${HOST}/${root(cfg)}/documents:commit`, {
    writes: [
      {
        transform: {
          document: name,
          fieldTransforms: Object.entries(by).map(([fieldPath, n]) => {
            if (!/^[A-Za-z_][A-Za-z0-9_]{0,100}$/.test(fieldPath) || !Number.isFinite(n)) {
              throw new TypeError('Firestore: incremento non valido');
            }
            return { fieldPath, increment: encodeValue(n) };
          }),
        },
      },
    ],
  });
}

/** Verifica di collegamento: scrive e rilegge `_solco/health`. */
export async function pingFirestore(now: () => number = Date.now): Promise<{ latencyMs: number }> {
  const start = now();
  const checkedAt = new Date(start);
  await setDocument(HEALTH_DOC, { checkedAt });
  const doc = await getDocument(HEALTH_DOC);
  const read = doc?.data.checkedAt;
  if (!(read instanceof Date) || read.getTime() !== checkedAt.getTime()) {
    throw new FirestoreError('Firestore: rilettura diversa da quanto scritto', 500);
  }
  return { latencyMs: now() - start };
}
