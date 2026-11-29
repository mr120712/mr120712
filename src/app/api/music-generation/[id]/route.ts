// @polsia:user-owned — elimina un brano creato con l'AI (solo il suo autore). Il file sparisce
// subito; la creazione resta contata nella quota del mese.
import 'server-only';
import { NextResponse } from 'next/server';
import { deleteAiMusicCreation } from '@/lib/music/ai-music-library.server';
import { requireAuth } from '@/lib/require-auth';
import { sameOrigin } from '@/lib/same-origin';

export const dynamic = 'force-dynamic';

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!sameOrigin(request)) {
    return NextResponse.json({ error: 'forbidden' }, { status: 403 });
  }
  // Deleting your own file needs only a session: an expired plan must not trap the files.
  let userId: string;
  try {
    userId = (await requireAuth(request)).id;
  } catch (response) {
    return response as Response;
  }
  const { id } = await params;
  const deleted = await deleteAiMusicCreation(id, userId).catch(() => null);
  if (deleted === null) {
    return NextResponse.json({ error: 'failed' }, { status: 503 });
  }
  if (!deleted) return NextResponse.json({ error: 'not_found' }, { status: 404 });
  return new NextResponse(null, { status: 204 });
}
