// @polsia:user-owned — accesso a Google Cloud SENZA chiavi, dalle funzioni Vercel.
//
// Catena (Workload Identity Federation):
//   1. token OIDC di Vercel (firmato da https://oidc.vercel.com/<team>, iniettato nella funzione)
//   2. Google STS lo scambia con un token "federato" del pool `GCP_WIF_POOL`/`GCP_WIF_PROVIDER`
//      (il provider accetta solo owner=solcomusic e project=mr120712)
//   3. il token federato impersona il service account `GCP_SERVICE_ACCOUNT`, che ha
//      roles/storage.objectAdmin SOLO su `GCS_BUCKET`.
// Nessuna chiave privata esiste da nessuna parte: niente da rubare né da ruotare.
// La firma degli URL (signBlob) usa la stessa identità (TokenCreator su sé stesso).
import 'server-only';

import { getVercelOidcToken } from '@vercel/oidc';

const SCOPE = 'https://www.googleapis.com/auth/cloud-platform';
/** Rinnova il token con 5 minuti di margine (durata 1 h). */
const REFRESH_MARGIN_MS = 5 * 60_000;
const HTTP_TIMEOUT_MS = 10_000;

export type GcpConfig = {
  bucket: string;
  projectNumber: string;
  pool: string;
  provider: string;
  serviceAccount: string;
};

type Env = Record<string, string | undefined>;

/** Configurazione GCS dalle variabili d'ambiente, o null se incompleta. */
export function gcpConfig(env: Env = process.env): GcpConfig | null {
  const bucket = env.GCS_BUCKET?.trim();
  const projectNumber = env.GCP_PROJECT_NUMBER?.trim();
  const pool = env.GCP_WIF_POOL?.trim();
  const provider = env.GCP_WIF_PROVIDER?.trim();
  const serviceAccount = env.GCP_SERVICE_ACCOUNT?.trim();
  if (!bucket || !projectNumber || !pool || !provider || !serviceAccount) return null;
  return { bucket, projectNumber, pool, provider, serviceAccount };
}

export type GcpAuthDeps = {
  fetchImpl?: typeof fetch;
  oidcToken?: () => Promise<string>;
  now?: () => number;
};

let cached: { token: string; expiresAt: number; key: string } | null = null;
let inflight: Promise<string> | null = null;

/** Solo per i test. */
export function resetGcpTokenCache(): void {
  cached = null;
  inflight = null;
}

async function postJson(
  fetchImpl: typeof fetch,
  url: string,
  body: unknown,
  bearer?: string,
): Promise<Record<string, unknown>> {
  const res = await fetchImpl(url, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(bearer ? { authorization: `Bearer ${bearer}` } : {}),
    },
    body: JSON.stringify(body),
    cache: 'no-store',
    signal: AbortSignal.timeout(HTTP_TIMEOUT_MS),
  });
  const text = await res.text();
  if (!res.ok) {
    // Mai il corpo intero nei log: può contenere dettagli del token.
    throw new Error(`GCP auth ${new URL(url).hostname}: HTTP ${res.status}`);
  }
  return JSON.parse(text) as Record<string, unknown>;
}

async function mintAccessToken(cfg: GcpConfig, deps: Required<GcpAuthDeps>): Promise<string> {
  const subjectToken = await deps.oidcToken();
  const audience = `//iam.googleapis.com/projects/${cfg.projectNumber}/locations/global/workloadIdentityPools/${cfg.pool}/providers/${cfg.provider}`;
  const sts = await postJson(deps.fetchImpl, 'https://sts.googleapis.com/v1/token', {
    grantType: 'urn:ietf:params:oauth:grant-type:token-exchange',
    audience,
    scope: SCOPE,
    requestedTokenType: 'urn:ietf:params:oauth:token-type:access_token',
    subjectToken,
    subjectTokenType: 'urn:ietf:params:oauth:token-type:jwt',
  });
  const federated = typeof sts.access_token === 'string' ? sts.access_token : null;
  if (!federated) throw new Error('GCP auth: STS senza access_token');
  const sa = encodeURIComponent(cfg.serviceAccount);
  const impersonated = await postJson(
    deps.fetchImpl,
    `https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/${sa}:generateAccessToken`,
    { scope: [SCOPE], lifetime: '3600s' },
    federated,
  );
  const token = typeof impersonated.accessToken === 'string' ? impersonated.accessToken : null;
  const expire =
    typeof impersonated.expireTime === 'string' ? Date.parse(impersonated.expireTime) : Number.NaN;
  if (!token) throw new Error('GCP auth: impersonazione senza accessToken');
  cached = {
    token,
    expiresAt: Number.isFinite(expire) ? expire : deps.now() + 3_600_000,
    key: `${cfg.serviceAccount}|${audience}`,
  };
  return token;
}

/** Token OAuth del service account (in cache, una sola richiesta alla volta). */
export async function gcpAccessToken(cfg: GcpConfig, deps: GcpAuthDeps = {}): Promise<string> {
  const full: Required<GcpAuthDeps> = {
    fetchImpl: deps.fetchImpl ?? fetch,
    oidcToken: deps.oidcToken ?? (() => getVercelOidcToken()),
    now: deps.now ?? Date.now,
  };
  const key = `${cfg.serviceAccount}|//iam.googleapis.com/projects/${cfg.projectNumber}/locations/global/workloadIdentityPools/${cfg.pool}/providers/${cfg.provider}`;
  if (cached && cached.key === key && cached.expiresAt - REFRESH_MARGIN_MS > full.now()) {
    return cached.token;
  }
  if (!inflight) {
    inflight = mintAccessToken(cfg, full).finally(() => {
      inflight = null;
    });
  }
  return inflight;
}

/** Firma `payload` con la chiave gestita da Google del service account (IAM signBlob). */
export async function gcpSignBlob(
  cfg: GcpConfig,
  payload: string,
  deps: GcpAuthDeps = {},
): Promise<Buffer> {
  const token = await gcpAccessToken(cfg, deps);
  const sa = encodeURIComponent(cfg.serviceAccount);
  const res = await postJson(
    deps.fetchImpl ?? fetch,
    `https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/${sa}:signBlob`,
    { payload: Buffer.from(payload, 'utf8').toString('base64') },
    token,
  );
  if (typeof res.signedBlob !== 'string') throw new Error('GCP signBlob senza firma');
  return Buffer.from(res.signedBlob, 'base64');
}
