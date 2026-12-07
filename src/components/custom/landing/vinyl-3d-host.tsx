// @polsia:user-owned — contenitore del vinile 3D (WebGL). Decide SE caricare la scena (niente con
// «riduci movimento», risparmio dati, WebGL assente o memoria scarsa), la carica quando il browser è
// libero, la ferma fuori schermo o a scheda nascosta e segna `data-vinyl3d="ready"` dopo il primo
// fotogramma: fino ad allora (e senza WebGL) resta visibile il vinile disegnato in CSS o la foto.
'use client';

import dynamic from 'next/dynamic';
import { type RefObject, useEffect, useRef, useState } from 'react';
import {
  createVinylSceneInput,
  type VinylSceneInput,
  type VinylSceneVariant,
} from './vinyl-3d-scene';

const VinylScene = dynamic(() => import('./vinyl-3d-scene'), { ssr: false });

export function canRenderVinyl3d(): boolean {
  if (typeof window === 'undefined') return false;
  if (/jsdom/i.test(navigator.userAgent)) return false;
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return false;
  const nav = navigator as Navigator & {
    connection?: { saveData?: boolean };
    deviceMemory?: number;
  };
  if (nav.connection?.saveData) return false;
  if (typeof nav.deviceMemory === 'number' && nav.deviceMemory < 2) return false;
  try {
    const probe = document.createElement('canvas');
    // three.js disegna solo con WebGL 2.
    return Boolean(probe.getContext('webgl2'));
  } catch {
    return false;
  }
}

interface Vinyl3dHostProps {
  className?: string;
  variant: VinylSceneVariant;
  /** Ingresso scritto da chi ospita (viaggio a capitoli). Senza, puntatore e scorrimento li legge qui. */
  input?: RefObject<VinylSceneInput>;
  /** Elemento che osserva per visibilità, puntatore e scorrimento (default: la sezione più vicina). */
  trackPointer?: boolean;
  onReadyChange?: (ready: boolean) => void;
}

export function Vinyl3dHost({
  className,
  variant,
  input: externalInput,
  trackPointer = false,
  onReadyChange,
}: Vinyl3dHostProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const ownInput = useRef<VinylSceneInput>(createVinylSceneInput());
  const input = externalInput ?? ownInput;
  const [enabled, setEnabled] = useState(false);
  const [running, setRunning] = useState(true);
  const [ready, setReady] = useState(false);
  const [compact, setCompact] = useState(false);

  // Carica la scena solo quando il browser è libero: testo, ricerca e pulsanti vengono prima.
  useEffect(() => {
    if (!canRenderVinyl3d()) return;
    setCompact(window.matchMedia('(max-width: 720px), (pointer: coarse)').matches);
    const start = () => setEnabled(true);
    if (typeof window.requestIdleCallback === 'function') {
      const id = window.requestIdleCallback(start, { timeout: 1800 });
      return () => window.cancelIdleCallback(id);
    }
    const id = window.setTimeout(start, 600);
    return () => window.clearTimeout(id);
  }, []);

  useEffect(() => {
    onReadyChange?.(ready);
  }, [ready, onReadyChange]);

  // Se l'utente attiva «riduci movimento» mentre è sulla pagina, la scena si spegne.
  useEffect(() => {
    if (!enabled || typeof window.matchMedia !== 'function') return;
    const query = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = () => {
      if (query.matches) {
        setEnabled(false);
        setReady(false);
      }
    };
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }, [enabled]);

  // Pausa fuori schermo / scheda nascosta; puntatore e scorrimento per la variante «home».
  useEffect(() => {
    if (!enabled) return;
    const host = hostRef.current;
    const area = host?.closest('section') ?? host;
    if (!host || !area) return;

    let inView = true;
    const update = () => setRunning(inView && document.visibilityState === 'visible');
    const observer = new IntersectionObserver(([entry]) => {
      inView = Boolean(entry?.isIntersecting);
      update();
    });
    observer.observe(area);
    document.addEventListener('visibilitychange', update);
    if (!trackPointer) {
      return () => {
        observer.disconnect();
        document.removeEventListener('visibilitychange', update);
      };
    }

    const clamp = (value: number) => Math.max(-1, Math.min(1, value));
    const onPointer = (event: PointerEvent) => {
      if (event.pointerType !== 'mouse') return;
      const rect = area.getBoundingClientRect();
      input.current.pointerX = clamp(((event.clientX - rect.left) / rect.width) * 2 - 1);
      input.current.pointerY = clamp(((event.clientY - rect.top) / rect.height) * 2 - 1);
    };
    const onLeave = () => {
      input.current.pointerX = 0;
      input.current.pointerY = 0;
    };
    const onScroll = () => {
      const rect = area.getBoundingClientRect();
      input.current.scroll = Math.max(0, Math.min(1, -rect.top / Math.max(1, rect.height)));
    };
    area.addEventListener('pointermove', onPointer, { passive: true });
    area.addEventListener('pointerleave', onLeave);
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();

    return () => {
      observer.disconnect();
      document.removeEventListener('visibilitychange', update);
      area.removeEventListener('pointermove', onPointer);
      area.removeEventListener('pointerleave', onLeave);
      window.removeEventListener('scroll', onScroll);
    };
  }, [enabled, trackPointer, input]);

  return (
    <div
      ref={hostRef}
      className={className}
      data-vinyl3d={ready ? 'ready' : enabled ? 'loading' : 'off'}
      aria-hidden="true"
    >
      {enabled ? (
        <VinylScene
          input={input}
          running={running}
          compact={compact}
          variant={variant}
          onReady={() => setReady(true)}
        />
      ) : null}
    </div>
  );
}

/** Hero della Home dell'app: vinile color rame che segue puntatore e scorrimento. */
export function HeroVinyl3d({ className }: { className?: string }) {
  return <Vinyl3dHost className={className} variant="home" trackPointer />;
}
