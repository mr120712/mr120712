// @polsia:user-owned — gruppo di link con inclinazione 3D al passaggio del mouse: ogni scheda
// ruota verso il puntatore e una luce la segue. Solo mouse (niente su touch) e niente con
// «riduci movimento»: in quei casi i link restano normali. I valori vanno in variabili CSS.
'use client';

import { type PointerEvent, type ReactNode, useRef } from 'react';

const MAX_TILT_DEG = 9;

export function TiltNav({
  className,
  label,
  children,
}: {
  className?: string;
  label: string;
  children: ReactNode;
}) {
  const reduced = useRef<boolean | null>(null);

  const allowed = (event: PointerEvent) => {
    if (event.pointerType !== 'mouse') return false;
    if (reduced.current === null) {
      reduced.current = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    }
    return !reduced.current;
  };

  const onPointerMove = (event: PointerEvent<HTMLElement>) => {
    if (!allowed(event)) return;
    const card = (event.target as HTMLElement).closest('a');
    if (!card || !event.currentTarget.contains(card)) return;
    const rect = card.getBoundingClientRect();
    const nx = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    const ny = ((event.clientY - rect.top) / rect.height) * 2 - 1;
    const length = Math.min(1, Math.hypot(nx, ny));
    const style = card.style;
    // Rotazione asse-angolo (proprietà CSS `rotate`), che si somma alle animazioni di comparsa.
    style.setProperty('--tilt-ax', (-ny).toFixed(3));
    style.setProperty('--tilt-ay', nx.toFixed(3));
    style.setProperty('--tilt-angle', `${(length * MAX_TILT_DEG).toFixed(2)}deg`);
    style.setProperty('--tilt-mx', `${(((nx + 1) / 2) * 100).toFixed(1)}%`);
    style.setProperty('--tilt-my', `${(((ny + 1) / 2) * 100).toFixed(1)}%`);
  };

  const reset = (card: HTMLElement) => {
    card.style.setProperty('--tilt-angle', '0deg');
  };

  return (
    <nav
      className={className}
      aria-label={label}
      onPointerMove={onPointerMove}
      onPointerOut={(event) => {
        const card = (event.target as HTMLElement).closest('a');
        const next = event.relatedTarget as Node | null;
        if (card && !(next && card.contains(next))) reset(card);
      }}
    >
      {children}
    </nav>
  );
}
