// @polsia:user-owned — ascolto e download di un brano creato con l'AI: solo il suo autore, con la
// sua sessione. Il file è privato su Vercel Blob: il server lo legge con il token e lo ritrasmette
// (inoltrando Range, così funzionano seek e riproduzione a blocchi). Mai in cache condivisa.
import 'server-only';
import { NextResponse } from 'next/server';
import { openAiMusicAudio } from '@/lib/music/ai-music-library.server';
import { getSessionUser } from '@/lib/require-auth';

export const dynamic = 'force-dynamic';

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser().catch(() => null);
  if (!user) return new NextResponse(null, { status: 401 });
  const { id } = await params;
  const range = request.headers.get('range') ?? undefined;
  const audio = await openAiMusicAudio(id, user.id, range).catch(() => null);
  if (!audio) return new NextResponse(null, { status: 404 });

  const download = new URL(request.url).searchParams.get('download') === '1';
  const headers = new Headers({
    'content-type': audio.mimeType,
    'accept-ranges': 'bytes',
    'cache-control': 'private, max-age=0, must-revalidate',
    'x-content-type-options': 'nosniff',
  });
  if (download) headers.set('content-disposition', `attachment; filename="solco-ai-${id}.mp3"`);
  const length = audio.headers.get('content-length');
  if (length) headers.set('content-length', length);
  const contentRange = audio.headers.get('content-range');
  if (contentRange) headers.set('content-range', contentRange);
  return new Response(audio.stream, { status: contentRange ? 206 : 200, headers });
}
