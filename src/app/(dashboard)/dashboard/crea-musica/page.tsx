// @polsia:user-owned
import type { Metadata } from 'next';
import { SongCreator } from '@/components/custom/music/song-creator';

export const metadata: Metadata = {
  title: 'Crea musica con l’AI',
  description:
    'Canzoni con voce, strumentali, beat, jingle, colonne sonore, loop ed effetti sonori in tutti i generi, inclusi nei piani Premium.',
};

export default function CreateMusicPage() {
  return <SongCreator />;
}
