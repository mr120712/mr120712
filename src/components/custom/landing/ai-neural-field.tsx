// @polsia:user-owned — sfondo animato della Home: una «rete neurale» di note che si collegano e
// pulsano a ritmo, nei colori di Solco. Solo decorativo. Si ferma fuori schermo, con
// la scheda nascosta e con «riduci movimento» (in quel caso disegna un solo fotogramma).
'use client';

import { useEffect, useRef } from 'react';

interface Node {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  phase: number;
}

const LINK_DISTANCE = 120;

export function AiNeuralField({ className }: { className?: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    // Ambienti senza canvas/IntersectionObserver (browser vecchi, test): nessun effetto.
    if (!canvas || typeof IntersectionObserver === 'undefined' || !('getContext' in canvas)) return;
    let context: CanvasRenderingContext2D | null = null;
    try {
      context = /jsdom/i.test(navigator.userAgent) ? null : canvas.getContext('2d');
    } catch {
      context = null;
    }
    if (!context) return;
    const ctx = context;

    const reduced =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const pointer = { x: -9999, y: -9999 };
    let nodes: Node[] = [];
    let width = 0;
    let height = 0;
    let frame = 0;
    let visible = true;
    let start = performance.now();

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = rect.width;
      height = rect.height;
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const count = Math.max(18, Math.min(64, Math.round((width * height) / 9000)));
      nodes = Array.from({ length: count }, () => ({
        x: Math.random() * width,
        y: Math.random() * height,
        vx: (Math.random() - 0.5) * 0.35,
        vy: (Math.random() - 0.5) * 0.35,
        r: 1 + Math.random() * 1.8,
        phase: Math.random() * Math.PI * 2,
      }));
    };

    const draw = (now: number) => {
      const t = (now - start) / 1000;
      ctx.clearRect(0, 0, width, height);
      // «battito»: le connessioni respirano a ~100 bpm
      const beat = 0.55 + 0.45 * Math.sin(t * Math.PI * (100 / 60));
      for (const n of nodes) {
        if (!reduced) {
          n.x += n.vx;
          n.y += n.vy;
          if (n.x < 0 || n.x > width) n.vx *= -1;
          if (n.y < 0 || n.y > height) n.vy *= -1;
          const dx = n.x - pointer.x;
          const dy = n.y - pointer.y;
          const d2 = dx * dx + dy * dy;
          if (d2 < 140 * 140 && d2 > 1) {
            const push = 0.6 / Math.sqrt(d2);
            n.x += dx * push;
            n.y += dy * push;
          }
        }
      }
      for (let i = 0; i < nodes.length; i++) {
        const a = nodes[i] as Node;
        for (let j = i + 1; j < nodes.length; j++) {
          const b = nodes[j] as Node;
          const dist = Math.hypot(a.x - b.x, a.y - b.y);
          if (dist < LINK_DISTANCE) {
            const alpha = (1 - dist / LINK_DISTANCE) * 0.32 * beat;
            ctx.strokeStyle = `rgba(255, 168, 113, ${alpha.toFixed(3)})`;
            ctx.lineWidth = 0.8;
            ctx.beginPath();
            ctx.moveTo(a.x, a.y);
            ctx.lineTo(b.x, b.y);
            ctx.stroke();
          }
        }
      }
      for (const n of nodes) {
        const glow = 0.5 + 0.5 * Math.sin(t * 2 + n.phase);
        ctx.fillStyle = `rgba(255, 177, 124, ${(0.35 + 0.55 * glow).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(n.x, n.y, n.r + glow * 0.8, 0, Math.PI * 2);
        ctx.fill();
      }
    };

    const loop = (now: number) => {
      draw(now);
      if (!reduced && visible && !document.hidden) frame = requestAnimationFrame(loop);
    };
    const restart = () => {
      cancelAnimationFrame(frame);
      if (!reduced && visible && !document.hidden) frame = requestAnimationFrame(loop);
    };

    resize();
    start = performance.now();
    draw(start);
    restart();

    const onResize = () => {
      resize();
      draw(performance.now());
    };
    const onMove = (event: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      pointer.x = event.clientX - rect.left;
      pointer.y = event.clientY - rect.top;
    };
    const onLeave = () => {
      pointer.x = -9999;
      pointer.y = -9999;
    };
    const observer = new IntersectionObserver(([entry]) => {
      visible = Boolean(entry?.isIntersecting);
      restart();
    });
    observer.observe(canvas);
    const host = canvas.parentElement;
    window.addEventListener('resize', onResize);
    document.addEventListener('visibilitychange', restart);
    host?.addEventListener('pointermove', onMove);
    host?.addEventListener('pointerleave', onLeave);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener('resize', onResize);
      document.removeEventListener('visibilitychange', restart);
      host?.removeEventListener('pointermove', onMove);
      host?.removeEventListener('pointerleave', onLeave);
    };
  }, []);

  // Decorativo: il contenitore nella Home è già aria-hidden.
  return <canvas ref={canvasRef} className={className} />;
}
