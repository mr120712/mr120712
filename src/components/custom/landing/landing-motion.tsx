// @polsia:user-owned — animazioni React della landing (motion/react), tutte decorative:
//   - ScrollProgress: barra sottile in alto che segue lo scorrimento della pagina;
//   - Spotlight: alone caldo che segue il puntatore sopra l'hero;
//   - TiltCard: inclinazione 3D con riflesso che segue il puntatore (vinile e piani);
//   - Magnetic: un pulsante che si lascia "attirare" un poco dal puntatore;
//   - KineticTitle: le parole del titolo entrano una dopo l'altra (CSS da primo disegno: il testo
//     c'è già nell'HTML del server e resta leggibile anche senza JavaScript);
//   - BeatMarquee: nastro di parole che scorre a tempo, con velocità che segue lo scorrimento.
// Regole: con «riduci movimento» o con un puntatore grossolano (touch) gli effetti legati al
// puntatore non partono e niente si muove da solo; nessun contenuto dipende dalle animazioni.
'use client';

import {
  motion,
  useAnimationFrame,
  useMotionTemplate,
  useMotionValue,
  useScroll,
  useSpring,
  useTransform,
  useVelocity,
} from 'motion/react';
import type { CSSProperties, ReactNode, PointerEvent as ReactPointerEvent } from 'react';
import { useCallback, useRef, useSyncExternalStore } from 'react';
import styles from './landing-motion.module.css';

const SPRING = { stiffness: 180, damping: 22, mass: 0.6 };

/**
 * Media query sicura: lato server e dove `matchMedia` non esiste (vecchi browser, test) risponde
 * `fallback`, così il primo disegno coincide con l'HTML del server.
 */
function useSafeMediaQuery(query: string, fallback: boolean): boolean {
  const supported = () => typeof window !== 'undefined' && typeof window.matchMedia === 'function';
  const subscribe = useCallback(
    (onChange: () => void) => {
      if (!supported()) return () => undefined;
      const list = window.matchMedia(query);
      list.addEventListener('change', onChange);
      return () => list.removeEventListener('change', onChange);
    },
    [query],
  );
  return useSyncExternalStore(
    subscribe,
    () => (supported() ? window.matchMedia(query).matches : fallback),
    () => fallback,
  );
}

/** true con «riduci movimento» (o finché non si sa: niente si muove prima di saperlo). */
function useReducedMotion(): boolean {
  return !useSafeMediaQuery('(prefers-reduced-motion: no-preference)', false);
}

/** Gli effetti che seguono il puntatore: solo con un mouse/trackpad e senza «riduci movimento». */
function usePointerEffects(): boolean {
  const reduce = useReducedMotion();
  const fine = useSafeMediaQuery('(hover: hover) and (pointer: fine)', false);
  return !reduce && fine;
}

export function ScrollProgress() {
  const reduce = useReducedMotion();
  const { scrollYProgress } = useScroll();
  const scaleX = useSpring(scrollYProgress, { stiffness: 140, damping: 30 });
  if (reduce) return null;
  return <motion.div className={styles.progress} style={{ scaleX }} aria-hidden="true" />;
}

/** Alone che segue il puntatore sopra i figli (posizionato dentro un contenitore relativo). */
export function Spotlight({ children, className }: { children: ReactNode; className?: string }) {
  const enabled = usePointerEffects();
  const x = useMotionValue(-1000);
  const y = useMotionValue(-1000);
  const sx = useSpring(x, SPRING);
  const sy = useSpring(y, SPRING);
  const background = useMotionTemplate`radial-gradient(520px circle at ${sx}px ${sy}px, var(--spotlight-color), transparent 62%)`;

  const onMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!enabled) return;
    const rect = event.currentTarget.getBoundingClientRect();
    x.set(event.clientX - rect.left);
    y.set(event.clientY - rect.top);
  };

  return (
    <div
      className={`${styles.spotlightHost} ${className ?? ''}`}
      onPointerMove={onMove}
      onPointerLeave={() => {
        x.set(-1000);
        y.set(-1000);
      }}
    >
      {enabled ? (
        <motion.div className={styles.spotlight} style={{ background }} aria-hidden="true" />
      ) : null}
      {children}
    </div>
  );
}

/** Inclinazione 3D con riflesso che segue il puntatore. */
export function TiltCard({
  children,
  className,
  max = 8,
  style,
}: {
  children: ReactNode;
  className?: string;
  /** Gradi massimi di inclinazione. */
  max?: number;
  style?: CSSProperties;
}) {
  const enabled = usePointerEffects();
  const px = useMotionValue(0.5);
  const py = useMotionValue(0.5);
  const rotateY = useSpring(useTransform(px, [0, 1], [-max, max]), SPRING);
  const rotateX = useSpring(useTransform(py, [0, 1], [max, -max]), SPRING);
  const glareX = useTransform(px, (v) => `${v * 100}%`);
  const glareY = useTransform(py, (v) => `${v * 100}%`);
  const glare = useMotionTemplate`radial-gradient(circle at ${glareX} ${glareY}, rgb(255 255 255 / 22%), transparent 55%)`;

  const onMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!enabled) return;
    const rect = event.currentTarget.getBoundingClientRect();
    px.set((event.clientX - rect.left) / rect.width);
    py.set((event.clientY - rect.top) / rect.height);
  };
  const reset = () => {
    px.set(0.5);
    py.set(0.5);
  };

  if (!enabled) {
    return (
      <div className={className} style={style}>
        {children}
      </div>
    );
  }
  return (
    <motion.div
      className={`${styles.tilt} ${className ?? ''}`}
      style={{ ...style, rotateX, rotateY, transformPerspective: 900 }}
      onPointerMove={onMove}
      onPointerLeave={reset}
      whileHover={{ scale: 1.015 }}
      transition={{ type: 'spring', ...SPRING }}
    >
      {children}
      <motion.span className={styles.glare} style={{ background: glare }} aria-hidden="true" />
    </motion.div>
  );
}

/** Un elemento (es. il pulsante d'accesso) che il puntatore attira di qualche pixel. */
export function Magnetic({
  children,
  strength = 0.28,
}: {
  children: ReactNode;
  strength?: number;
}) {
  const enabled = usePointerEffects();
  const x = useMotionValue(0);
  const y = useMotionValue(0);
  const sx = useSpring(x, { stiffness: 260, damping: 18 });
  const sy = useSpring(y, { stiffness: 260, damping: 18 });
  if (!enabled) return <span className={styles.magnetic}>{children}</span>;
  return (
    <motion.span
      className={styles.magnetic}
      style={{ x: sx, y: sy }}
      onPointerMove={(event) => {
        const rect = event.currentTarget.getBoundingClientRect();
        x.set((event.clientX - (rect.left + rect.width / 2)) * strength);
        y.set((event.clientY - (rect.top + rect.height / 2)) * strength);
      }}
      onPointerLeave={() => {
        x.set(0);
        y.set(0);
      }}
    >
      {children}
    </motion.span>
  );
}

/**
 * Titolo cinetico: ogni parola entra con un piccolo ritardo (CSS dal primo disegno, quindi il testo
 * è nell'HTML e il `textContent` resta identico, spazi compresi).
 */
export function KineticWords({ text, delay = 0 }: { text: string; delay?: number }) {
  const words = text.split(/(\s+)/);
  let index = 0;
  return (
    <>
      {/* Il testo intero per lettori di schermo, motori di ricerca e copia: le parole animate sotto
          sono solo la sua resa visiva. */}
      <span className={styles.srOnly}>{text}</span>
      <span aria-hidden="true">
        {words.map((part, position) => {
          if (/^\s+$/.test(part) || part === '') return part;
          const style = { '--word-delay': `${delay + index * 0.09}s` } as CSSProperties;
          index += 1;
          return (
            // biome-ignore lint/suspicious/noArrayIndexKey: le parole di un titolo statico non si riordinano.
            <span key={position} className={styles.word} style={style}>
              {part}
            </span>
          );
        })}
      </span>
    </>
  );
}

/**
 * Nastro di parole che scorre senza fine; scorrendo la pagina accelera (e cambia verso), come un
 * piatto che segue la mano. Fermo con «riduci movimento».
 */
export function BeatMarquee({
  words,
  baseVelocity = -40,
}: {
  words: readonly string[];
  baseVelocity?: number;
}) {
  const reduce = useReducedMotion();
  const offset = useMotionValue(0);
  const { scrollY } = useScroll();
  const scrollVelocity = useVelocity(scrollY);
  const smoothVelocity = useSpring(scrollVelocity, { damping: 50, stiffness: 400 });
  const boost = useTransform(smoothVelocity, [-1000, 0, 1000], [-4, 0, 4], { clamp: false });
  const direction = useRef(1);
  const trackRef = useRef<HTMLDivElement | null>(null);

  useAnimationFrame((_, delta) => {
    if (reduce) return;
    const width = (trackRef.current?.scrollWidth ?? 0) / 2;
    if (width <= 0) return;
    const factor = boost.get();
    if (factor < 0) direction.current = -1;
    else if (factor > 0) direction.current = 1;
    const move = direction.current * baseVelocity * (delta / 1000) * (1 + Math.abs(factor));
    let next = offset.get() + move;
    // Due copie identiche: si riparte senza salto quando una copia è uscita del tutto.
    if (next <= -width) next += width;
    if (next > 0) next -= width;
    offset.set(next);
  });

  const items = [...words, ...words];
  return (
    <div className={styles.marquee} aria-hidden="true">
      <motion.div ref={trackRef} className={styles.marqueeTrack} style={{ x: offset }}>
        {items.map((word, index) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: due copie della stessa lista, ordine fisso.
          <span key={index} className={styles.marqueeItem}>
            {word}
            <span className={styles.marqueeDot}>✦</span>
          </span>
        ))}
      </motion.div>
    </div>
  );
}
