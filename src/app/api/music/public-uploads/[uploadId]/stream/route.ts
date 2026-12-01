// @polsia:user-owned — ascolto di un brano della libreria pubblica salvato sul bucket GCS privato.
//
// Con Vercel Blob il player riceveva l'URL pubblico del CDN. Il bucket GCS è privato (public access
// prevention): lo streamUrl diventa questa route, stabile per le code salvate, che controlla chi
// ascolta (stessa regola della classifica: il proprietario, o un account Premium su un brano
// pubblicato) e risponde con un REDIRECT a un URL firmato a scadenza breve. Il Range (seek) lo
// gestisce direttamente Google: nessun byte audio passa dalle funzioni del sito.
import 'server-only';
import { NextResponse } from 'next/server';
import { hasPremiumAccess } from '@/lib/business/premium-access.server';
import { enforceRateLimit } from '@/lib/business/rate-limit.server';
import { getPlayableUploadObject } from '@/lib/music/public-uploads.server';
import { publicUploadsDisabledResponse } from '@/lib/music/public-uploads-gate.server';
import { getSessionUser } from '@/lib/require-auth';
import { isGcsUrl, signedReadUrl } from '@/lib/storage/blob-api.server';

export const dynamic = 'force-dynamic';

const idPattern = /^[a-z0-9]{20,40}$/;
/** Abbastanza per ascoltare e spostarsi in un brano lungo; poi il player richiede la route. */
const SIGNED_URL_SECONDS = 2 * 60 * 60;
const NO_STORE = { 'cache-control': 'private, no-store' };

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ uploadId: string }> },
) {
  const disabled = publicUploadsDisabledResponse();
  if (disabled) return disabled;
  const { uploadId } = await params;
  if (!idPattern.test(uploadId)) return new NextResponse(null, { status: 404, headers: NO_STORE });

  const user = await getSessionUser().catch(() => null);
  if (!user) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401, headers: NO_STORE });
  }
  const limited = await enforceRateLimit('music.featured.stream', `user:${user.id}`);
  if (limited) {
    limited.headers.set('cache-control', 'private, no-store');
    return limited;
  }

  const premium = await hasPremiumAccess(user.id).catch(() => false);
  const upload = await getPlayableUploadObject(user.id, premium, uploadId);
  if (!upload) return new NextResponse(null, { status: 404, headers: NO_STORE });

  // Una riga ancora su Vercel Blob (prima della migrazione) ha già un URL pubblico del CDN.
  let location = upload.blobUrl;
  if (isGcsUrl(upload.blobUrl)) {
    try {
      location = await signedReadUrl(upload.blobUrl, { expiresInSeconds: SIGNED_URL_SECONDS });
    } catch {
      return NextResponse.json({ error: 'stream_unavailable' }, { status: 503, headers: NO_STORE });
    }
  }
  return new NextResponse(null, { status: 302, headers: { location, ...NO_STORE } });
}
