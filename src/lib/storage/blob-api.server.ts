// @polsia:user-owned — punto unico per lo storage dei file di Solco.
//
// Esporta head/get/put/del/list con la firma di @vercel/blob. A ogni chiamata sceglie il driver:
//   - STORAGE_DRIVER=gcs (e GCS_BUCKET/GCP_* configurate) → Google Cloud Storage (gcs.server.ts)
//   - altrimenti → Vercel Blob, esattamente come prima.
// Così il passaggio (e l'eventuale ritorno) è una variabile d'ambiente, non un deploy di codice.
// Le classi d'errore restano quelle di @vercel/blob: l'adattatore GCS lancia le stesse.
import 'server-only';

import * as vercelBlob from '@vercel/blob';

import { gcpConfig } from './gcp-auth.server';
import * as gcs from './gcs.server';

export type StorageDriver = 'blob' | 'gcs';

/** Driver attivo. GCS solo se richiesto E configurato (altrimenti resta Vercel Blob). */
export function storageDriver(
  env: Record<string, string | undefined> = process.env,
): StorageDriver {
  return env.STORAGE_DRIVER?.trim().toLowerCase() === 'gcs' && gcpConfig(env) ? 'gcs' : 'blob';
}

export function usingGcs(): boolean {
  return storageDriver() === 'gcs';
}

type BlobFns = Pick<typeof vercelBlob, 'head' | 'get' | 'put' | 'del' | 'list'>;

function impl(target?: unknown): BlobFns {
  // Un URL del bucket GCS si legge sempre da GCS (anche col driver Blob): così le righe già
  // riscritte dalla migrazione funzionano in qualunque ordine si faccia il passaggio.
  if (typeof target === 'string' && gcs.isGcsObjectUrl(target)) return gcs as unknown as BlobFns;
  return usingGcs() ? (gcs as unknown as BlobFns) : vercelBlob;
}

export const head: typeof vercelBlob.head = (...args) => impl(args[0]).head(...args);
export const get: typeof vercelBlob.get = (...args) => impl(args[0]).get(...args);
export const put: typeof vercelBlob.put = (...args) => impl().put(...args);
export const del: typeof vercelBlob.del = (...args) =>
  impl(Array.isArray(args[0]) ? args[0][0] : args[0]).del(...args);
export const list = ((...args: Parameters<typeof vercelBlob.list>) =>
  impl().list(...args)) as typeof vercelBlob.list;

/**
 * true per un URL di un oggetto dello storage di Solco: Vercel Blob (*.blob.vercel-storage.com)
 * o il nostro bucket GCS (host e bucket esatti). Sostituisce i controlli sul solo suffisso host.
 */
export function isOwnStorageUrl(value: string): boolean {
  if (gcs.isGcsObjectUrl(value)) return true;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && url.hostname.endsWith('.blob.vercel-storage.com');
  } catch {
    return false;
  }
}

/** true per un URL del bucket GCS (privato: leggibile dal browser solo con un URL firmato). */
export function isGcsUrl(value: string): boolean {
  return gcs.isGcsObjectUrl(value);
}

export const signedReadUrl = gcs.signedReadUrl;
export const signedUploadUrl = gcs.signedUploadUrl;
export const gcsObjectUrl = gcs.gcsObjectUrl;
export const gcsKeyFromUrl = gcs.gcsKeyFromUrl;
export const withRandomSuffix = gcs.withRandomSuffix;
