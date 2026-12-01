// @polsia:user-owned — migrazione dei file da Vercel Blob al bucket GCS di Solco.
//
// Due passi, entrambi idempotenti e riprendibili, lanciati dall'admin (/admin/storage):
//   1. `copyBlobBatch`: elenca Vercel Blob a pagine e copia ogni oggetto su GCS con la STESSA
//      chiave e lo stesso tipo. Salta ciò che su GCS esiste già con la stessa dimensione. Si ferma
//      prima della scadenza della funzione e restituisce il cursore da cui ripartire.
//      Con `dryRun` non scrive nulla: conta oggetti e byte da copiare.
//   2. `rewriteReferences`: SOLO dopo la copia completa, punta le righe PublicUpload e il record
//      dell'IPA iOS (ios-app/current.json) agli URL GCS. Ogni riga è riscritta solo se l'oggetto
//      esiste su GCS con la stessa dimensione.
// Nulla viene cancellato da Vercel Blob: il ritorno indietro (STORAGE_DRIVER=blob) resta possibile.
import 'server-only';

import * as vercelBlob from '@vercel/blob';

import { prisma } from '@/lib/db';
import { IOS_IPA_META_PATHNAME } from '@/lib/ios-app';

import { gcpConfig } from './gcp-auth.server';
import * as gcs from './gcs.server';

const PAGE_SIZE = 25;
/** Oltre questa dimensione un oggetto non si copia in un colpo solo (segnalato, non copiato). */
const MAX_OBJECT_BYTES = 250 * 1024 * 1024;

export type CopyBatchResult = {
  dryRun: boolean;
  /** Cursore da passare alla chiamata successiva; null = elenco finito. */
  cursor: string | null;
  done: boolean;
  scanned: number;
  copied: number;
  skipped: number;
  bytes: number;
  failures: { pathname: string; reason: string }[];
};

export class MigrationNotConfigured extends Error {}

function blobToken(): string {
  const token = process.env.BLOB_READ_WRITE_TOKEN;
  if (!token) throw new MigrationNotConfigured('BLOB_READ_WRITE_TOKEN mancante.');
  if (!gcpConfig()) throw new MigrationNotConfigured('Variabili GCS_BUCKET/GCP_* mancanti.');
  return token;
}

function isPublicBlobUrl(url: string): boolean {
  try {
    return new URL(url).hostname.endsWith('.public.blob.vercel-storage.com');
  } catch {
    return false;
  }
}

async function existingSize(key: string): Promise<number | null> {
  try {
    return (await gcs.head(key)).size;
  } catch (error) {
    if (error instanceof vercelBlob.BlobNotFoundError) return null;
    throw error;
  }
}

function reasonOf(error: unknown): string {
  const text = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
  // Mai token o URL firmati nei messaggi restituiti all'admin.
  return text
    .replace(/vercel_blob_rw_\w+/g, '[token]')
    .replace(/X-Goog-Signature=\w+/g, '[firma]')
    .slice(0, 200);
}

async function copyOne(
  token: string,
  item: { url: string; pathname: string; size: number },
): Promise<void> {
  const result = await vercelBlob.get(item.url, {
    access: isPublicBlobUrl(item.url) ? 'public' : 'private',
    token,
    useCache: false,
  });
  if (!result || result.statusCode !== 200 || !result.stream) {
    throw new Error('lettura da Vercel Blob non riuscita');
  }
  const bytes = Buffer.from(await new Response(result.stream).arrayBuffer());
  if (bytes.length !== item.size)
    throw new Error(`dimensione letta ${bytes.length} ≠ ${item.size}`);
  const saved = await gcs.put(item.pathname, bytes, {
    contentType: result.blob.contentType || 'application/octet-stream',
    allowOverwrite: true,
  });
  const size = await existingSize(saved.pathname);
  if (size !== item.size) throw new Error('verifica della copia non riuscita');
}

/** Un lotto di copia. `deadlineMs` = tempo massimo di questa chiamata. */
export async function copyBlobBatch(options: {
  cursor?: string | null;
  dryRun?: boolean;
  deadlineMs?: number;
  now?: () => number;
}): Promise<CopyBatchResult> {
  const token = blobToken();
  const now = options.now ?? Date.now;
  const stopAt = now() + (options.deadlineMs ?? 45_000);
  const dryRun = options.dryRun !== false;
  const result: CopyBatchResult = {
    dryRun,
    cursor: options.cursor ?? null,
    done: false,
    scanned: 0,
    copied: 0,
    skipped: 0,
    bytes: 0,
    failures: [],
  };

  let cursor = options.cursor ?? undefined;
  while (now() < stopAt) {
    const page = await vercelBlob.list({ token, cursor, limit: PAGE_SIZE });
    let finishedPage = true;
    for (const item of page.blobs) {
      if (now() >= stopAt) {
        finishedPage = false;
        break;
      }
      result.scanned += 1;
      try {
        const size = await existingSize(item.pathname);
        if (size === item.size) {
          result.skipped += 1;
          continue;
        }
        if (item.size > MAX_OBJECT_BYTES) {
          result.failures.push({ pathname: item.pathname, reason: 'oggetto troppo grande' });
          continue;
        }
        if (!dryRun) await copyOne(token, item);
        result.copied += 1;
        result.bytes += item.size;
      } catch (error) {
        result.failures.push({ pathname: item.pathname, reason: reasonOf(error) });
      }
    }
    // Pagina interrotta dalla scadenza: si riparte dallo STESSO cursore (i già copiati si saltano).
    if (!finishedPage) break;
    cursor = page.cursor;
    result.cursor = page.cursor ?? null;
    if (!page.hasMore || !page.cursor) {
      result.done = true;
      result.cursor = null;
      break;
    }
  }
  return result;
}

export type RewriteResult = {
  dryRun: boolean;
  uploads: { total: number; rewritten: number; missing: string[] };
  iosRecord: 'rewritten' | 'already' | 'absent' | 'missing_object';
};

/** Punta le righe e il record iOS agli oggetti GCS (solo quelli già copiati e verificati). */
export async function rewriteReferences(options: { dryRun?: boolean }): Promise<RewriteResult> {
  blobToken();
  const dryRun = options.dryRun !== false;
  const out: RewriteResult = {
    dryRun,
    uploads: { total: 0, rewritten: 0, missing: [] },
    iosRecord: 'absent',
  };

  const rows = await prisma.publicUpload.findMany({
    where: { NOT: { blobUrl: { startsWith: `https://${gcs.GCS_HOST}/` } } },
    select: { id: true, blobUrl: true, blobPathname: true, byteLength: true },
    take: 5000,
  });
  out.uploads.total = rows.length;
  for (const row of rows) {
    const size = await existingSize(row.blobPathname).catch(() => null);
    if (size === null || (row.byteLength > 0 && size !== row.byteLength)) {
      out.uploads.missing.push(row.id);
      continue;
    }
    if (!dryRun) {
      await prisma.publicUpload.update({
        where: { id: row.id },
        data: { blobUrl: gcs.gcsObjectUrl(row.blobPathname) },
      });
    }
    out.uploads.rewritten += 1;
  }

  // Record dell'IPA attivo: copiato su GCS dal passo 1, ma con dentro l'URL di Vercel Blob.
  const meta = await gcs.get(IOS_IPA_META_PATHNAME, { access: 'private' }).catch(() => null);
  if (meta?.stream) {
    const record = JSON.parse(await new Response(meta.stream).text()) as {
      url?: string;
      pathname?: string;
    };
    if (record.url && gcs.isGcsObjectUrl(record.url)) {
      out.iosRecord = 'already';
    } else if (
      record.pathname &&
      (await existingSize(record.pathname).catch(() => null)) !== null
    ) {
      if (!dryRun) {
        await gcs.put(
          IOS_IPA_META_PATHNAME,
          JSON.stringify({ ...record, url: gcs.gcsObjectUrl(record.pathname) }),
          { contentType: 'application/json', allowOverwrite: true },
        );
      }
      out.iosRecord = 'rewritten';
    } else {
      out.iosRecord = 'missing_object';
    }
  }
  return out;
}

/** Stato per il pannello: driver attivo e quante righe puntano ancora a Vercel Blob. */
export async function migrationStatus(): Promise<{
  configured: boolean;
  driver: 'blob' | 'gcs';
  uploadsOnBlob: number;
  uploadsOnGcs: number;
}> {
  const configured = Boolean(gcpConfig() && process.env.BLOB_READ_WRITE_TOKEN);
  const prefix = `https://${gcs.GCS_HOST}/`;
  const [onGcs, total] = await Promise.all([
    prisma.publicUpload.count({ where: { blobUrl: { startsWith: prefix } } }),
    prisma.publicUpload.count(),
  ]);
  const driver =
    process.env.STORAGE_DRIVER?.trim().toLowerCase() === 'gcs' && gcpConfig() ? 'gcs' : 'blob';
  return { configured, driver, uploadsOnBlob: total - onGcs, uploadsOnGcs: onGcs };
}
