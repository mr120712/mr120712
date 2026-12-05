'use client';

import { useEffect, useRef, useState } from 'react';
import styles from './vinyl-dissolve.module.css';

const PARTICLE_COLORS = ['#bdbdbd', '#dddddd', '#ffffff'] as const;
const PARTICLE_COUNT = 1250;
const TAU = 2 * Math.PI;

export function VinylDissolve({ label }: { label: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const target = useRef(false);
  const wake = useRef<() => void>(() => {});
  const [hovered, setHovered] = useState(false);
  const [pressed, setPressed] = useState(false);
  const [ready, setReady] = useState(false);

  const active = hovered || pressed;

  useEffect(() => {
    target.current = active;
    wake.current();
  }, [active]);

  useEffect(() => {
    if (typeof ResizeObserver !== 'function') return;
    const canvas = canvasRef.current;
    const context = canvas?.getContext('2d');
    if (!canvas || !context) return;

    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const particles = Array.from({ length: PARTICLE_COUNT }, (_, index) => {
      const angle = index * 2.399963;
      const radius = Math.sqrt((index + 0.5) / PARTICLE_COUNT);
      return {
        x: Math.cos(angle) * radius,
        y: Math.sin(angle) * radius,
        phase: ((index * 0.618034) % 1) * TAU,
        size: index % 17 === 0 ? 2 : 0.65 + (index % 7) * 0.13,
        color: PARTICLE_COLORS[index % PARTICLE_COLORS.length] ?? PARTICLE_COLORS[0],
      };
    });

    let frame = 0;
    let progress = 0;
    let previous = 0;
    let width = 0;
    let height = 0;

    function draw(now: number) {
      if (!context) return;
      frame = 0;
      const elapsed = previous ? Math.min(now - previous, 40) : 0;
      previous = now;
      progress = Math.max(0, Math.min(1, progress + elapsed / (target.current ? 660 : -780)));
      if (progress === 0) {
        context.clearRect(0, 0, width, height);
      } else {
        const spread = progress * progress * (3 - 2 * progress);
        const scale = width / 400;
        const tilt = -0.25;
        const radiusX = width * 0.34;
        const radiusY = height * 0.29;
        context.clearRect(0, 0, width, height);
        context.globalCompositeOperation = 'lighter';
        for (const particle of particles) {
          const orbit = particle.phase + now / 1250;
          const x = particle.x * radiusX;
          const y = particle.y * radiusY;
          const drift = Math.sin(orbit);
          const px =
            width / 2 +
            x * Math.cos(tilt) -
            y * Math.sin(tilt) +
            spread * (x * 0.22 + drift * 24 * scale);
          const py =
            height / 2 +
            x * Math.sin(tilt) +
            y * Math.cos(tilt) +
            spread * (y * 0.23 + Math.cos(orbit) * 22 * scale - 7 * scale);
          context.globalAlpha = Math.min(progress * 3, 1) * (0.56 + 0.29 * drift);
          context.fillStyle = particle.color;
          const size = particle.size * scale;
          context.fillRect(px, py, size, size);
        }
      }
      if (target.current || progress > 0) frame = requestAnimationFrame(draw);
      else previous = 0;
    }

    function resize() {
      if (!canvas || !context) return;
      width = canvas.clientWidth;
      height = canvas.clientHeight;
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = width * ratio;
      canvas.height = height * ratio;
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
    }

    const observer = new ResizeObserver(resize);
    observer.observe(canvas);
    resize();

    wake.current = () => {
      if (!motion.matches && !frame && target.current) frame = requestAnimationFrame(draw);
    };

    function syncMotion() {
      if (!context) return;
      cancelAnimationFrame(frame);
      frame = 0;
      progress = 0;
      previous = 0;
      context.clearRect(0, 0, width, height);
      setReady(!motion.matches);
      wake.current();
    }

    syncMotion();
    motion.addEventListener('change', syncMotion);
    return () => {
      wake.current = () => {};
      observer.disconnect();
      motion.removeEventListener('change', syncMotion);
      cancelAnimationFrame(frame);
    };
  }, []);

  return (
    <div className={styles.stage} data-dissolving={ready && active ? '' : undefined}>
      <div className={styles.record} aria-hidden="true" />
      <div aria-hidden="true">
        <canvas ref={canvasRef} className={styles.particles} />
      </div>
      {ready && (
        <button
          type="button"
          className={styles.trigger}
          aria-label={label}
          aria-pressed={pressed}
          onPointerEnter={(event) => {
            if (event.pointerType === 'mouse') setHovered(true);
          }}
          onPointerLeave={() => setHovered(false)}
          onBlur={() => setPressed(false)}
          onClick={() => setPressed((value) => !value)}
        />
      )}
    </div>
  );
}
