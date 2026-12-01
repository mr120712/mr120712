// @polsia:user-owned — upload diretto dal browser al bucket GCS con URL firmato (PUT).
//
// Sostituisce `handleUpload` di @vercel/blob/client quando STORAGE_DRIVER=gcs. Le route token
// fanno PRIMA gli stessi controlli di sempre (stessa origine, login/admin, rate limit, tetti) e
// poi chiamano `signDirectUpload`, che:
//   - valida chiave, tipo e dimensione dichiarati;
//   - aggiunge il suffisso casuale lato SERVER (il client non sceglie il nome finale);
//   - firma un PUT valido 15 minuti che vincola content-type, dimensione massima
//     (x-goog-content-length-range) e sola creazione (x-goog-if-generation-match: 0).
// La registrazione successiva ricontrolla l'oggetto reale con head() prima di usarlo.
import 'server-only';

import { z } from 'zod';

import { gcsObjectUrl, signedUploadUrl, usingGcs, withRandomSuffix } from './blob-api.server';

export const GCS_SIGNED_UPLOAD = 'gcs.signed-upload';

export const DirectUploadRequestSchema = z.object({
  type: z.literal(GCS_SIGNED_UPLOAD),
  pathname: z.string().min(1).max(512),
  contentType: z.string().min(1).max(120),
  size: z.number().int().positive(),
});
export type DirectUploadRequest = z.infer<typeof DirectUploadRequestSchema>;

export type DirectUploadResponse =
  | { driver: 'blob' }
  | {
      driver: 'gcs';
      /** URL dell'oggetto (identità, non pubblico) da mandare alla registrazione. */
      url: string;
      pathname: string;
      uploadUrl: string;
      /** Header da inviare IDENTICI con il PUT (sono firmati). */
      headers: Record<string, string>;
    };

/** true se il corpo è una richiesta di upload firmato GCS (le route lo controllano per prime). */
export function isDirectUploadRequest(body: unknown): boolean {
  return (
    typeof body === 'object' &&
    body !== null &&
    (body as { type?: unknown }).type === GCS_SIGNED_UPLOAD
  );
}

export class DirectUploadRejected extends Error {}

/**
 * Firma un upload diretto. `allowed` = tipi MIME ammessi, `maxBytes` = tetto, `validPathname` =
 * regola della route sul percorso (prefisso/forma). Senza GCS attivo risponde `{driver:'blob'}`:
 * il client usa allora il caricamento di Vercel Blob come prima.
 */
export async function signDirectUpload(
  body: unknown,
  rules: {
    allowed: readonly string[];
    maxBytes: number;
    validPathname: (pathname: string) => boolean;
    randomSuffix?: boolean;
  },
): Promise<DirectUploadResponse> {
  if (!usingGcs()) return { driver: 'blob' };
  const parsed = DirectUploadRequestSchema.safeParse(body);
  if (!parsed.success) throw new DirectUploadRejected('Richiesta di caricamento non valida.');
  const { pathname, size } = parsed.data;
  const contentType = parsed.data.contentType.split(';', 1)[0]?.trim().toLowerCase() ?? '';
  if (!rules.validPathname(pathname)) throw new DirectUploadRejected('Percorso non consentito.');
  if (!rules.allowed.includes(contentType))
    throw new DirectUploadRejected('Tipo di file non consentito.');
  if (size > rules.maxBytes) throw new DirectUploadRejected('File troppo grande.');
  // Il suffisso cambia solo il nome del file, mai la cartella (come su Vercel Blob la regola vale
  // sul percorso chiesto, prima del suffisso).
  const key = rules.randomSuffix === false ? pathname : withRandomSuffix(pathname);
  const signed = await signedUploadUrl(key, { contentType, maxBytes: rules.maxBytes });
  return {
    driver: 'gcs',
    url: gcsObjectUrl(key),
    pathname: key,
    uploadUrl: signed.url,
    headers: signed.headers,
  };
}
