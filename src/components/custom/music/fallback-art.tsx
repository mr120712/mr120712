// @polsia:user-owned — copertina remota con ripiego su una copertina GENERATA (gradiente + iniziali)
// se l'immagine manca o non si carica. Il ripiego è deterministico dal testo (stesso brano → stessa
// copertina), senza rete: è l'ultimo anello della catena delle copertine in evidenza.
'use client';

import Image from 'next/image';
import { useState } from 'react';
import { coverGradient, coverInitials } from '@/lib/music/generated-cover';

/**
 * La copertina GENERATA (gradiente + iniziali) da sola, senza immagine remota: deterministica dal
 * testo, nessuna rete, nessun mismatch di diritti. La usano FallbackArt (come ultimo ripiego) e il
 * player (quando un brano in evidenza non ha copertina, al posto dell'icona nuda).
 */
export function GeneratedCover({ label, size }: { label: string; size: number }) {
  return (
    <span
      aria-hidden="true"
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        // Riempie il contenitore (che lo dimensiona: .fullArt, .queueArtwork, .rowArt…) e resta
        // quadrata; `size` è solo un minimo per i contenitori senza dimensione e la base del
        // carattere. `maxWidth/maxHeight: 100%` impedisce che un `size` più grande del contenitore
        // (es. 480 nel player a schermo intero, contenitore ≤420) faccia sbordare e DECENTRARE la
        // copertina.
        width: '100%',
        height: '100%',
        aspectRatio: '1',
        minWidth: size,
        minHeight: size,
        maxWidth: '100%',
        maxHeight: '100%',
        background: coverGradient(label),
        color: 'rgba(255, 255, 255, 0.96)',
        fontWeight: 700,
        fontSize: Math.max(12, Math.round(size * 0.36)),
        lineHeight: 1,
        letterSpacing: '0.03em',
        textShadow: '0 1px 3px rgba(0, 0, 0, 0.3)',
        userSelect: 'none',
      }}
    >
      {coverInitials(label)}
    </span>
  );
}

export function FallbackArt({
  src,
  label,
  size,
}: {
  src: string | null | undefined;
  label: string;
  size: number;
}) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  if (!src || failedSrc === src) {
    return <GeneratedCover label={label} size={size} />;
  }
  return (
    <Image
      src={src}
      alt=""
      width={size}
      height={size}
      unoptimized
      onError={() => setFailedSrc(src)}
    />
  );
}
