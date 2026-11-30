// @polsia:user-owned — riga «L'AI ti trova…» della Home: scrive e cancella esempi di richieste come
// farebbe una persona. Senza JavaScript o con «riduci movimento» mostra il primo esempio fermo.
'use client';

import { Sparkles } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';

const PROMPTS = [
  'rock anni ’80 per guidare di notte',
  'musica per studiare senza parole',
  'jazz caldo per una cena tra amici',
  'radio dal vivo da Tokyo',
  'podcast di storia sotto i 30 minuti',
  'una playlist come il mio brano preferito',
] as const;

export function AiTypewriter({ className }: { className?: string }) {
  const [text, setText] = useState<string>(PROMPTS[0]);
  const [typing, setTyping] = useState(false);

  useEffect(() => {
    if (
      typeof window.matchMedia !== 'function' ||
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    )
      return;
    let prompt = 0;
    let chars = PROMPTS[0].length;
    let deleting = true;
    let timer: ReturnType<typeof setTimeout>;
    setTyping(true);
    const tick = () => {
      if (deleting) {
        chars -= 1;
        if (chars <= 0) {
          deleting = false;
          prompt = (prompt + 1) % PROMPTS.length;
        }
      } else {
        chars += 1;
      }
      const current = PROMPTS[prompt] as string;
      setText(current.slice(0, Math.max(0, chars)));
      let delay = deleting ? 28 : 55 + Math.random() * 45;
      if (!deleting && chars >= current.length) {
        deleting = true;
        delay = 2200;
      }
      if (deleting && chars <= 0) delay = 350;
      timer = setTimeout(tick, delay);
    };
    timer = setTimeout(tick, 2600);
    return () => clearTimeout(timer);
  }, []);

  return (
    <Link
      href="/search?ai=1"
      className={className}
      aria-label="Cerca con l’AI: descrivi cosa vuoi ascoltare"
    >
      <Sparkles aria-hidden="true" />
      <span aria-hidden="true">
        L’AI ti trova: <q>{text}</q>
        <i data-typing={typing ? '' : undefined} />
      </span>
    </Link>
  );
}
