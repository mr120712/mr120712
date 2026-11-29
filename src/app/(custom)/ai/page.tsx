// @polsia:user-owned — «Solco AI»: chat Premium con Claude tramite il Claude bridge. È la pagina
// servita da ai.solcomusic.online (redirect in next.user-config.ts).
import type { Metadata } from 'next';
import { SolcoAiChat } from '@/components/custom/solco-ai-chat';

export const metadata: Metadata = {
  title: 'Solco AI',
  description: 'Chiedi a Claude di musica, artisti e playlist. Incluso negli abbonamenti Premium.',
  alternates: { canonical: '/ai' },
};

export default function SolcoAiPage() {
  return <SolcoAiChat />;
}
