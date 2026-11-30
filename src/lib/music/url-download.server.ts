// @polsia:user-owned — "Scarica da URL": da un link incollato, scarica il file SOLO se la sorgente è
// consentita. Allowlist stretta: un TUO brano caricato su Solco (match esatto del blobUrl su
// Vercel Blob verificato per proprietario a DB — nessun IDOR). Qualsiasi altro host (YouTube,
// Spotify, link arbitrari) è rifiutato: niente ripping di terzi e niente proxy SSRF aperto.
//
// Il fetch è sempre SSRF-safe (riusa fetchBoundedAudio, con DNS pinning, solo HTTPS pubblico,
// corpo limitato a 50 MB). Ritorna dati, non una Response: la rotta costruisce
// l'allegato o l'errore JSON. Testabile a sé.
import 'server-only';
import { MAX_DOWNLOAD_URL_LENGTH } from '@/lib/contracts/url-download';
import { prisma } from '@/lib/db';
import { type BoundedAudio, fetchBoundedAudio } from '@/lib/music/offline-download.server';

/** Suffisso degli host pubblici di Vercel Blob (CDN). Il match vero resta la riga di proprietà a DB. */
const BLOB_HOST_SUFFIX = '.blob.vercel-storage.com';

export type UrlDownloadResult =
  | { ok: true; bytes: Uint8Array; mimeType: string; filename: string }
  | { ok: false; status: number; error: string; message: string; retryAfterSeconds?: number };

const REJECTED: UrlDownloadResult = {
  ok: false,
  status: 403,
  error: 'source_not_allowed',
  message:
    'Posso scaricare solo i TUOI brani caricati su Solco. I link esterni (YouTube, Spotify, siti vari) non sono consentiti.',
};

/** URL https valido, senza credenziali e non troppo lungo; altrimenti null. */
function normalizeHttpsUrl(raw: string): URL | null {
  if (typeof raw !== 'string' || raw.length === 0 || raw.length > MAX_DOWNLOAD_URL_LENGTH) {
    return null;
  }
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return null;
  }
  if (url.protocol !== 'https:') return null;
  if (url.username || url.password) return null;
  return url;
}

/** Forma canonica usata per il confronto col blobUrl salvato: origine + percorso, senza query/hash. */
function canonicalUrl(url: URL): string {
  return `${url.origin}${url.pathname}`;
}

/** Nome file sicuro dal titolo: lettere/numeri/poca punteggiatura, lunghezza limitata. */
function safeBaseName(title: string): string {
  const cleaned = title
    .replace(/[^\p{L}\p{N} .,_()-]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
  return cleaned || 'brano';
}

/** Estensione dedotta dal percorso dell'oggetto (costruito dal server con l'estensione giusta). */
function extensionFromPath(pathname: string): string {
  const base = pathname.slice(pathname.lastIndexOf('/') + 1);
  const dot = base.lastIndexOf('.');
  const ext = dot > 0 ? base.slice(dot + 1).toLowerCase() : '';
  return /^[a-z0-9]{1,5}$/.test(ext) ? ext : 'mp3';
}

function buildFilename(title: string, ext: string): string {
  return `${safeBaseName(title)}.${ext}`;
}

function mapBoundedError(reason: Exclude<BoundedAudio, { ok: true }>['reason']): UrlDownloadResult {
  if (reason === 'too_large') {
    return {
      ok: false,
      status: 413,
      error: 'too_large',
      message: 'Il file supera il limite di 50 MB per il download.',
    };
  }
  if (reason === 'not_audio') {
    return {
      ok: false,
      status: 415,
      error: 'not_audio',
      message: 'La sorgente non è un file audio.',
    };
  }
  if (reason === 'blocked_host') {
    return {
      ok: false,
      status: 400,
      error: 'blocked_host',
      message: 'Sorgente non raggiungibile in sicurezza.',
    };
  }
  return {
    ok: false,
    status: 502,
    error: 'download_unavailable',
    message: 'Non è stato possibile scaricare il file. Riprova più tardi.',
  };
}

/** Scarica un TUO upload (proprietario verificato a DB) in modo SSRF-safe e limitato. */
async function downloadOwnUpload(url: URL, userId: string): Promise<UrlDownloadResult> {
  const canonical = canonicalUrl(url);
  // blobUrl è @unique: il match su (blobUrl, uploaderUserId) ritorna la riga SOLO se è la tua.
  // L'URL di un altro utente qui ritorna null → rifiutato, nessun IDOR.
  const upload = await prisma.publicUpload.findFirst({
    where: { blobUrl: canonical, uploaderUserId: userId },
    select: { blobUrl: true, blobPathname: true, title: true, mimeType: true },
  });
  if (!upload) return REJECTED;
  const audio = await fetchBoundedAudio(upload.blobUrl);
  if (!audio.ok) return mapBoundedError(audio.reason);
  return {
    ok: true,
    bytes: audio.bytes,
    mimeType: upload.mimeType || audio.contentType || 'audio/mpeg',
    filename: buildFilename(upload.title, extensionFromPath(upload.blobPathname)),
  };
}

/**
 * Punto d'ingresso: classifica l'URL e scarica se la sorgente è consentita. Il chiamante (la rotta)
 * ha GIÀ fatto autenticazione, same-origin e prenotazione del limite di download.
 */
export async function downloadFromUrl(rawUrl: string, userId: string): Promise<UrlDownloadResult> {
  const url = normalizeHttpsUrl(rawUrl);
  if (!url) {
    return {
      ok: false,
      status: 400,
      error: 'invalid_url',
      message: 'Link non valido: incolla un indirizzo https.',
    };
  }
  const host = url.hostname.toLowerCase();
  if (host.endsWith(BLOB_HOST_SUFFIX)) return downloadOwnUpload(url, userId);
  return REJECTED;
}
