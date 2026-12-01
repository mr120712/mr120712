// @polsia:user-owned — caricamento diretto dal browser allo storage di Solco.
//
// Chiede alla route token del sito un upload firmato GCS. Se il server usa ancora Vercel Blob
// (risposta {driver:'blob'}) ripiega sul caricamento di @vercel/blob/client come prima.
// Il PUT su GCS usa XMLHttpRequest per avere l'avanzamento.
'use client';

export type DirectUploadResult = { url: string; pathname: string };

export type DirectUploadOptions = {
  /** Route token del sito (la stessa usata da Vercel Blob). */
  tokenUrl: string;
  pathname: string;
  file: Blob;
  contentType: string;
  onProgress?: (percent: number) => void;
  abortSignal?: AbortSignal;
  /** Caricamento Vercel Blob da usare se il server non è su GCS. */
  blobFallback: () => Promise<DirectUploadResult>;
};

type SignResponse =
  | { driver: 'blob' }
  | {
      driver: 'gcs';
      url: string;
      pathname: string;
      uploadUrl: string;
      headers: Record<string, string>;
    };

function putWithProgress(
  url: string,
  file: Blob,
  headers: Record<string, string>,
  onProgress?: (percent: number) => void,
  abortSignal?: AbortSignal,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', url);
    for (const [name, value] of Object.entries(headers)) xhr.setRequestHeader(name, value);
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && onProgress) {
        onProgress(Math.min(100, Math.round((event.loaded / event.total) * 100)));
      }
    };
    xhr.onload = () =>
      xhr.status >= 200 && xhr.status < 300
        ? resolve()
        : reject(new Error(`Caricamento non riuscito (HTTP ${xhr.status}).`));
    xhr.onerror = () => reject(new Error('Caricamento non riuscito (rete).'));
    xhr.onabort = () => reject(new Error('Caricamento annullato o scaduto.'));
    if (abortSignal) {
      if (abortSignal.aborted) {
        reject(new Error('Caricamento annullato o scaduto.'));
        return;
      }
      abortSignal.addEventListener('abort', () => xhr.abort(), { once: true });
    }
    xhr.send(file);
  });
}

export async function directUpload(options: DirectUploadOptions): Promise<DirectUploadResult> {
  const res = await fetch(options.tokenUrl, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    credentials: 'same-origin',
    body: JSON.stringify({
      type: 'gcs.signed-upload',
      pathname: options.pathname,
      contentType: options.contentType,
      size: options.file.size,
    }),
    signal: options.abortSignal,
  });
  const data = (await res.json().catch(() => null)) as
    | (SignResponse & { message?: string })
    | { error?: string; message?: string }
    | null;
  if (!res.ok || !data || !('driver' in data)) {
    const message = data && 'message' in data && data.message ? data.message : null;
    throw new Error(message ?? `not configured (HTTP ${res.status})`);
  }
  if (data.driver === 'blob') return options.blobFallback();
  await putWithProgress(
    data.uploadUrl,
    options.file,
    data.headers,
    options.onProgress,
    options.abortSignal,
  );
  options.onProgress?.(100);
  return { url: data.url, pathname: data.pathname };
}
