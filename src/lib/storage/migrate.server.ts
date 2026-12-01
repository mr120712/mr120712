// @polsia:user-owned — copia dei file da Vercel Blob a Google Cloud Storage (comando segreto /archivio).
//
// Legge SEMPRE direttamente da Vercel Blob e scrive su Google (qualunque sia STORAGE_BACKEND): copia
// a lotti, entro il tempo concesso alla richiesta, i file che su Google mancano o hanno un'altra
// dimensione; dopo ogni file ne controlla la dimensione su Google e salva come metadato l'etag che
// aveva su Vercel (così la cache delle trascrizioni dei testi resta valida). Non cancella mai niente
// da Vercel Blob: quello lo fa l'owner a mano, alla fine, dopo aver controllato il sito.
import 'server-only';
import * as vercel from '@vercel/blob';
import { VERCEL_ETAG_METADATA } from '@/lib/storage/blob.server';
import { createGcsClient, type GcsClient, gcsConfig } from '@/lib/storage/gcs.server';

type Env = Record<string, string | undefined>;

export type VercelFile = { pathname: string; url: string; size: number; etag: string };

export type MigrationStatus = {
  bucket: string;
  vercelFiles: number;
  vercelBytes: number;
  copied: number;
  copiedBytes: number;
  /** Da copiare: mancano su Google o hanno un'altra dimensione. */
  pending: VercelFile[];
  pendingBytes: number;
};

export type MigrationDeps = {
  gcs?: GcsClient;
  vercelList?: typeof vercel.list;
  vercelGet?: typeof vercel.get;
  now?: () => number;
};

function setup(env: Env, deps: MigrationDeps) {
  const token = env.BLOB_READ_WRITE_TOKEN;
  if (!token) return { error: 'Vercel Blob non è configurato (BLOB_READ_WRITE_TOKEN)' } as const;
  let gcs = deps.gcs;
  if (!gcs) {
    const config = gcsConfig(env);
    if (!config) {
      return {
        error:
          'Google Cloud Storage non è configurato: servono GCS_BUCKET e GCS_SERVICE_ACCOUNT_JSON su Vercel',
      } as const;
    }
    gcs = createGcsClient(config);
  }
  return {
    token,
    gcs,
    list: deps.vercelList ?? vercel.list,
    get: deps.vercelGet ?? vercel.get,
  } as const;
}

async function allVercel(token: string, list: typeof vercel.list): Promise<VercelFile[]> {
  const out: VercelFile[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < 100; page++) {
    const res = (await list({ token, limit: 1000, cursor })) as vercel.ListBlobResult;
    for (const b of res.blobs) {
      out.push({ pathname: b.pathname, url: b.url, size: b.size, etag: b.etag });
    }
    if (!res.hasMore || !res.cursor) break;
    cursor = res.cursor;
  }
  return out;
}

async function allGcs(gcs: GcsClient): Promise<Map<string, number>> {
  const sizes = new Map<string, number>();
  let pageToken: string | undefined;
  for (let page = 0; page < 100; page++) {
    const res = await gcs.list({ pageToken });
    for (const item of res.items) sizes.set(item.name, Number(item.size));
    pageToken = res.nextPageToken;
    if (!pageToken) break;
  }
  return sizes;
}

/** Quanto è già su Google e quanto manca. Mai throw. */
export async function migrationStatus(
  env: Env = process.env,
  deps: MigrationDeps = {},
): Promise<MigrationStatus | { error: string }> {
  const s = setup(env, deps);
  if ('error' in s) return { error: s.error ?? 'configurazione mancante' };
  try {
    const [files, onGcs] = await Promise.all([allVercel(s.token, s.list), allGcs(s.gcs)]);
    const pending = files.filter((f) => onGcs.get(f.pathname) !== f.size);
    const sum = (list: VercelFile[]) => list.reduce((n, f) => n + f.size, 0);
    return {
      bucket: s.gcs.bucket,
      vercelFiles: files.length,
      vercelBytes: sum(files),
      copied: files.length - pending.length,
      copiedBytes: sum(files) - sum(pending),
      pending,
      pendingBytes: sum(pending),
    };
  } catch (error) {
    return {
      error: `elenco non riuscito (${error instanceof Error ? error.message.slice(0, 120) : 'errore'})`,
    };
  }
}

export type CopyResult = {
  copied: VercelFile[];
  failed: { pathname: string; reason: string }[];
  remaining: number;
  remainingBytes: number;
};

function isPublicUrl(url: string): boolean {
  try {
    return new URL(url).hostname.endsWith('.public.blob.vercel-storage.com');
  } catch {
    return false;
  }
}

/**
 * Copia un lotto entro `budgetMs` (il resto alla prossima volta). Un file grande parte solo se resta
 * abbastanza tempo; un errore su un file non ferma gli altri. Mai throw.
 */
export async function copyBatch(
  budgetMs: number,
  env: Env = process.env,
  deps: MigrationDeps = {},
): Promise<CopyResult | { error: string }> {
  const now = deps.now ?? Date.now;
  const deadline = now() + budgetMs;
  const status = await migrationStatus(env, deps);
  if ('error' in status) return status;
  const s = setup(env, deps);
  if ('error' in s) return { error: s.error ?? 'configurazione mancante' };

  const copied: VercelFile[] = [];
  const failed: { pathname: string; reason: string }[] = [];
  // Prima i file piccoli: più file copiati per volta, e i grandi quando c'è tempo.
  const queue = [...status.pending].sort((a, b) => a.size - b.size);
  for (const file of queue) {
    const left = deadline - now();
    // ~3 MB/s di stima prudente + 5 s di margine; almeno 10 s per iniziare.
    const needed = 5_000 + file.size / 3_000;
    if (left < Math.max(10_000, needed)) break;
    try {
      const src = await s.get(file.url, {
        access: isPublicUrl(file.url) ? 'public' : 'private',
        token: s.token,
        useCache: false,
        abortSignal: AbortSignal.timeout(Math.max(5_000, left - 3_000)),
      });
      if (!src || src.statusCode !== 200 || !src.stream) {
        failed.push({ pathname: file.pathname, reason: 'non leggibile da Vercel' });
        continue;
      }
      const written = await s.gcs.writeStream(file.pathname, src.stream, {
        contentType: src.blob.contentType || 'application/octet-stream',
        contentLength: file.size,
        signal: AbortSignal.timeout(Math.max(5_000, deadline - now())),
      });
      if (Number(written.size) !== file.size) {
        await s.gcs.remove(file.pathname).catch(() => false);
        failed.push({
          pathname: file.pathname,
          reason: `dimensione diversa (${written.size} invece di ${file.size})`,
        });
        continue;
      }
      await s.gcs.patch(file.pathname, { metadata: { [VERCEL_ETAG_METADATA]: file.etag } });
      copied.push(file);
    } catch (error) {
      failed.push({
        pathname: file.pathname,
        reason: error instanceof Error ? error.message.slice(0, 120) : 'errore',
      });
    }
  }
  const done = new Set(copied.map((f) => f.pathname));
  const remaining = status.pending.filter((f) => !done.has(f.pathname));
  return {
    copied,
    failed,
    remaining: remaining.length,
    remainingBytes: remaining.reduce((n, f) => n + f.size, 0),
  };
}
