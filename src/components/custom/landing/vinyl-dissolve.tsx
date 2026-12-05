'use client';

import { useEffect, useRef, useState } from 'react';
import styles from './vinyl-dissolve.module.css';

const PARTICLE_COLORS = ['#bdbdbd', '#dddddd', '#ffffff'] as const;
const PARTICLE_COUNT = 1250;
const TAU = 2 * Math.PI;

export function VinylDissolve({ label }: { label: string }) {
  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const input = useRef({ x: 0, y: 0, dissolve: 0 });
  const held = useRef(false);
  const wake = useRef<() => void>(() => {});
  const [pressed, setPressed] = useState(false);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (typeof ResizeObserver !== 'function') return;
    const stage = stageRef.current;
    const canvas = canvasRef.current;
    const context = canvas?.getContext('2d');
    if (!stage || !canvas || !context) return;

    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const touch = window.matchMedia('(hover: none), (pointer: coarse)');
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
    let x = 0;
    let y = 0;
    let width = 0;
    let height = 0;

    function draw(now: number) {
      if (!stage || !context) return;
      frame = 0;
      const elapsed = previous ? Math.min(now - previous, 40) : 16;
      previous = now;
      const target = input.current;
      const desired = held.current ? 1 : target.dissolve;
      const ease = 1 - Math.exp(-elapsed / 125);
      x += (target.x - x) * ease;
      y += (target.y - y) * ease;
      progress += (desired - progress) * ease;
      if (Math.abs(desired - progress) < 0.005) progress = desired;
      stage.style.setProperty('--vinyl-x', x.toFixed(3));
      stage.style.setProperty('--vinyl-y', y.toFixed(3));
      stage.style.setProperty('--vinyl-progress', progress.toFixed(3));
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
      if (progress > 0 || Math.abs(target.x - x) + Math.abs(target.y - y) > 0.005) {
        frame = requestAnimationFrame(draw);
      } else previous = 0;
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
      if (!motion.matches && !frame) frame = requestAnimationFrame(draw);
    };

    function onScroll() {
      if (!stage || motion.matches || !touch.matches) return;
      const rect = stage.getBoundingClientRect();
      const viewport = window.innerHeight;
      const travel = (viewport - rect.top - rect.height / 2) / viewport;
      const distance = Math.min(1, Math.abs(travel - 0.5) * 2);
      input.current = {
        x: 0,
        y: distance === 1 ? 0 : (0.5 - travel) * 2,
        dissolve: Math.min(1, (1 - distance) * 1.65),
      };
      wake.current();
    }

    function syncMotion() {
      if (!stage || !context) return;
      cancelAnimationFrame(frame);
      frame = 0;
      progress = 0;
      previous = 0;
      x = 0;
      y = 0;
      input.current = { x: 0, y: 0, dissolve: 0 };
      held.current = false;
      setPressed(false);
      for (const property of ['--vinyl-x', '--vinyl-y', '--vinyl-progress']) {
        stage.style.removeProperty(property);
      }
      context.clearRect(0, 0, width, height);
      setReady(!motion.matches);
      wake.current();
    }

    syncMotion();
    motion.addEventListener('change', syncMotion);
    touch.addEventListener('change', syncMotion);
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      wake.current = () => {};
      observer.disconnect();
      motion.removeEventListener('change', syncMotion);
      touch.removeEventListener('change', syncMotion);
      window.removeEventListener('scroll', onScroll);
      cancelAnimationFrame(frame);
    };
  }, []);

  function setHeld(next: boolean) {
    held.current = next;
    setPressed(next);
    wake.current();
  }

  return (
    <div
      ref={stageRef}
      className={styles.stage}
      onPointerMove={(event) => {
        if (!ready || event.pointerType !== 'mouse') return;
        const rect = event.currentTarget.getBoundingClientRect();
        const x = ((event.clientX - rect.left) / rect.width - 0.5) * 2;
        const y = ((event.clientY - rect.top) / rect.height - 0.5) * 2;
        input.current = { x, y, dissolve: Math.max(0, Math.min(1, 1.6 - Math.hypot(x, y) * 1.7)) };
        wake.current();
      }}
      onPointerLeave={(event) => {
        if (event.pointerType !== 'mouse') return;
        input.current = { x: 0, y: 0, dissolve: 0 };
        wake.current();
      }}
    >
      <div className={styles.orbit} aria-hidden="true" />
      <div className={styles.scene}>
        <div className={styles.record} aria-hidden="true" />
        <div aria-hidden="true">
          <canvas ref={canvasRef} className={styles.particles} />
        </div>
      </div>
      <div className={styles.reflection} aria-hidden="true" />
      {ready && (
        <button
          type="button"
          className={styles.trigger}
          aria-label={label}
          aria-pressed={pressed}
          onBlur={() => setHeld(false)}
          onClick={() => setHeld(!held.current)}
        />
      )}
    </div>
  );
}
