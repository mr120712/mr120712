// @polsia:user-owned — scarica un TUO brano caricato (SOLO il proprietario) come file con nome
// leggibile. Streamma l'oggetto da Vercel Blob e lo ri-serve come allegato. È contenuto dell'utente:
// qui si scarica solo ciò che hai caricato tu, nessuna estrazione da fonti di terzi (YouTube ecc.).
// Resta attivo anche con la libreria pubblica spenta (src/lib/features.ts): i tuoi file restano tuoi.
import 'server-only';
import { NextResponse } from 'next/server';
import { env } from '@/lib/env';
import { getOwnUploadForDownload } from '@/lib/music/public-uploads.server';
import { requireAuth } from '@/lib/require-auth';
import { get, isGcsUrl } from '@/lib/storage/blob-api.server';

export const dynamic = 'force-dynamic';
/** Un brano pubblico è al massimo 40 MB: lo streaming sta ben sotto il limite della funzione. */
export const maxDuration = 60;

const idPattern = /^[a-z0-9]{20,40}$/;

/** Nome file sicuro dal titolo: solo lettere/numeri/spazi e poca punteggiatura, lunghezza limitata. */
function safeBaseName(title: string): string {
  const cleaned = title
    .replace(/[^\p{L}\p{N} .,_()-]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
  return cleaned || 'brano';
}

/** Estensione dedotta dalla chiave dell'oggetto (costruita dal server con l'estensione giusta). */
function extensionFromPath(pathname: string): string {
  const base = pathname.slice(pathname.lastIndexOf('/') + 1);
  const dot = base.lastIndexOf('.');
  const ext = dot > 0 ? base.slice(dot + 1).toLowerCase() : '';
  return /^[a-z0-9]{1,5}$/.test(ext) ? ext : 'mp3';
}

export async function GET(request: Request, { params }: { params: Promise<{ uploadId: string }> }) {
  let userId: string;
  try {
    const user = await requireAuth(request);
    userId = user.id;
  } catch (response) {
    return response as Response;
  }

  const { uploadId } = await params;
  if (!idPattern.test(uploadId)) return new NextResponse(null, { status: 404 });

  const upload = await getOwnUploadForDownload(userId, uploadId);
  if (!upload) return new NextResponse(null, { status: 404 });

  // `?inline=1`: per il player della pagina (riproduzione, con Range per spostarsi nel brano)
  // invece del download come allegato.
  const inline = new URL(request.url).searchParams.get('inline') === '1';
  const range = request.headers.get('range');
  const signal = () =>
    typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
      ? AbortSignal.timeout(45_000)
      : undefined;

  // Oggetto PRIVATO (es. gli MP3 del bot /video): si legge con il token dello store. Oggetto
  // pubblico: dall'URL salvato dal server alla registrazione (host Blob affidabile, nessun input
  // dell'utente nell'URL → nessun rischio SSRF).
  let body: ReadableStream<Uint8Array>;
  let upstreamHeaders: Headers;
  let status = 200;
  // Il bucket GCS è tutto privato: stessa via degli oggetti privati di Vercel Blob.
  if (isPrivateBlobUrl(upload.blobUrl) || isGcsUrl(upload.blobUrl)) {
    const token = env.BLOB_READ_WRITE_TOKEN;
    if (!token) return new NextResponse(null, { status: 502 });
    let result: Awaited<ReturnType<typeof get>>;
    try {
      result = await get(isGcsUrl(upload.blobUrl) ? upload.blobUrl : upload.blobPathname, {
        access: 'private',
        token,
        abortSignal: signal(),
        ...(range ? { headers: { range } } : {}),
      });
    } catch {
      return new NextResponse(null, { status: 502 });
    }
    if (!result?.stream) return new NextResponse(null, { status: 502 });
    body = result.stream;
    upstreamHeaders = result.headers;
    // Con Range lo store risponde con la parte chiesta e content-range (come la rotta del player).
    status = result.headers.get('content-range') ? 206 : 200;
  } else {
    let upstream: Response;
    try {
      upstream = await fetch(upload.blobUrl, {
        headers: range ? { range } : {},
        signal: signal(),
      });
    } catch {
      return new NextResponse(null, { status: 502 });
    }
    if (!upstream.ok || !upstream.body) return new NextResponse(null, { status: 502 });
    body = upstream.body;
    upstreamHeaders = upstream.headers;
    status = upstream.status === 206 ? 206 : 200;
  }

  const ext = extensionFromPath(upload.blobPathname);
  const base = safeBaseName(upload.title);
  // filename= (solo ASCII, fallback) + filename*= (UTF-8, nome reale) per i browser moderni.
  const asciiName = `${base.replace(/[^\x20-\x7e]/g, '_')}.${ext}`;
  const utf8Name = encodeURIComponent(`${base}.${ext}`);

  const headers = new Headers();
  headers.set(
    'content-type',
    upload.mimeType || upstreamHeaders.get('content-type') || 'application/octet-stream',
  );
  for (const name of ['content-length', 'content-range', 'accept-ranges']) {
    const value = upstreamHeaders.get(name);
    if (value) headers.set(name, value);
  }
  headers.set(
    'content-disposition',
    `${inline ? 'inline' : 'attachment'}; filename="${asciiName}"; filename*=UTF-8''${utf8Name}`,
  );
  headers.set('cache-control', 'private, no-store');

  return new Response(body, { status, headers });
}

/** true per un oggetto di uno store privato (host <store>.private.blob.vercel-storage.com). */
function isPrivateBlobUrl(blobUrl: string): boolean {
  try {
    return new URL(blobUrl).hostname.endsWith('.private.blob.vercel-storage.com');
  } catch {
    return false;
  }
}
