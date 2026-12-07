// @polsia:user-owned — sequenza cinematografica interattiva 4D dal vinile a Solcomusic.
// Un solo valore di progresso (0..1) sincronizza scala (1× → 2×), luce radente, 3 piani di
// profondità, particelle su canvas e i 4 capitoli. Il testo vive fuori dal livello trasformato.
'use client';

import {
  Disc3,
  ListMusic,
  Mic,
  Play,
  Radio,
  Repeat,
  Search,
  Shuffle,
  SkipBack,
  SkipForward,
  TrendingUp,
} from 'lucide-react';
import Link from 'next/link';
import {
  type KeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';
import {
  computeVinylSceneState,
  mapPointerXToProgress,
  mapPointerYToTilt,
  mapScrollToProgress,
  VINYL_CHAPTER_ANCHORS,
  type VinylChapterIndex,
} from '@/lib/business/vinyl-journey';
import type { LandingJourneyMessages } from '@/lib/i18n/landing';
import { Vinyl3dHost } from './vinyl-3d-host';
import { createVinylSceneInput, type VinylSceneInput } from './vinyl-3d-scene';
import styles from './vinyl-journey.module.css';

type InputMode = 'mouse' | 'scroll' | 'reduced';

interface VinylJourneyProps {
  titleLine1: string;
  titleLine2: string;
  ctaLogin: string;
  journey: LandingJourneyMessages;
}

interface DustParticle {
  angle: number;
  radius: number;
  depth: number;
  size: number;
  brightness: number;
}

const PARTICLE_COUNT = 220;
const GOLDEN_ANGLE = 2.399963229728653;

function createParticles(): DustParticle[] {
  return Array.from({ length: PARTICLE_COUNT }, (_, index) => {
    const ratio = (index + 0.5) / PARTICLE_COUNT;
    return {
      angle: index * GOLDEN_ANGLE,
      radius: 0.24 + Math.sqrt(ratio) * 0.76,
      depth: 0.45 + (index % 5) * 0.22,
      size: index % 13 === 0 ? 2.1 : 0.8 + (index % 4) * 0.32,
      brightness: 0.36 + (index % 7) * 0.085,
    };
  });
}

const PARTICLES = createParticles();

function isReducedMotionMedia(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function isTouchMedia(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  if (window.matchMedia('(hover: none), (pointer: coarse)').matches) return true;
  const hasCoarse =
    (typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0) ||
    window.matchMedia('(any-pointer: coarse)').matches;
  return hasCoarse && window.matchMedia('(max-width: 1024px)').matches;
}

function safeCanvasContext(canvas: HTMLCanvasElement | null): CanvasRenderingContext2D | null {
  if (!canvas || typeof ResizeObserver !== 'function') return null;
  try {
    return canvas.getContext('2d');
  } catch {
    return null;
  }
}

export function VinylJourney({ titleLine1, titleLine2, ctaLogin, journey }: VinylJourneyProps) {
  const runwayRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  const vinylAnchorRef = useRef<HTMLDivElement>(null);
  // Ingresso della scena WebGL (vinile 3D): stesso progresso, luce e prospettiva del disco in CSS.
  const sceneInput = useRef<VinylSceneInput>(createVinylSceneInput());
  const buttonRefs = useRef<Array<HTMLButtonElement | null>>([null, null, null, null]);

  const [inputMode, setInputMode] = useState<InputMode>('mouse');
  const [activeChapter, setActiveChapter] = useState<VinylChapterIndex>(0);
  const [scaleReadout, setScaleReadout] = useState('1.00×');
  const [announcement, setAnnouncement] = useState('');

  // Stato mutable ad alte prestazioni per l'unico loop demand-driven (nessun re-render a 60fps).
  const engine = useRef({
    currentProgress: 0,
    targetProgress: 0,
    currentTiltY: 0,
    targetTiltY: 0,
    inView: true,
    tabVisible: true,
    reduced: false,
    touch: false,
    frameId: 0,
    lastTimestamp: 0,
    canvasWidth: 0,
    canvasHeight: 0,
    lastReportedChapter: 0 as VinylChapterIndex,
    lastReportedScale: '1.00×',
  });

  const paintParticles = useCallback(
    (progress: number, tiltY: number, grooveAccent: number, lightAngleDeg: number) => {
      const canvas = canvasRef.current;
      const context = safeCanvasContext(canvas);
      const { canvasWidth: width, canvasHeight: height, reduced } = engine.current;
      if (!canvas || !context || width <= 0 || height <= 0) return;

      context.clearRect(0, 0, width, height);
      if (reduced) return;

      const compact = width <= 860;
      const cx = compact ? width * 0.5 : width * 0.64;
      const cy = compact ? height * 0.32 : height * 0.5;
      const baseRadius = compact
        ? Math.min(width * 0.36, 175)
        : Math.min(width * 0.24, height * 0.38, 260);
      const scale = 1 + progress;
      const angleRad = (lightAngleDeg * Math.PI) / 180;
      const spin = progress * 0.95;

      context.save();
      context.globalCompositeOperation = 'lighter';

      for (const particle of PARTICLES) {
        const theta = particle.angle + spin * particle.depth;
        const radialBurst = grooveAccent * 16 * particle.depth;
        const r = particle.radius * baseRadius * (0.82 + scale * 0.44) + radialBurst;
        const px = cx + Math.cos(theta) * r + (progress - 0.5) * 34 * particle.depth;
        const py = cy + Math.sin(theta) * r + tiltY * 22 * particle.depth;

        if (px < -10 || px > width + 10 || py < -10 || py > height + 10) continue;

        const lightAlignment = 0.5 + 0.5 * Math.cos(theta - angleRad);
        const alpha =
          particle.brightness *
          (0.18 + 0.52 * lightAlignment + grooveAccent * 0.32) *
          (0.42 + 0.58 * Math.min(1, progress * 1.4 + 0.35));

        context.globalAlpha = Math.min(0.85, alpha);
        context.fillStyle = lightAlignment > 0.72 ? '#ffffff' : '#d4d4d4';
        const dot = particle.size * (0.85 + scale * 0.18);
        context.fillRect(px, py, dot, dot);
      }

      context.restore();
    },
    [],
  );

  const applyFrame = useCallback(
    (progress: number, tiltY: number) => {
      const runway = runwayRef.current;
      if (!runway) return;

      const state = computeVinylSceneState(progress, tiltY);
      const style = runway.style;
      style.setProperty('--vj-progress', state.progress.toFixed(4));
      style.setProperty('--vj-scale', state.scale.toFixed(4));
      style.setProperty('--vj-rotation', `${state.rotationDeg.toFixed(2)}deg`);
      style.setProperty('--vj-light-angle', `${state.lightAngleDeg.toFixed(2)}deg`);
      style.setProperty('--vj-light-intensity', state.lightIntensity.toFixed(3));
      style.setProperty('--vj-accent', state.grooveAccent.toFixed(3));
      style.setProperty('--vj-impulse', state.brandImpulse.toFixed(3));
      style.setProperty('--vj-brand', state.brandReveal.toFixed(3));
      style.setProperty('--vj-w-groove', state.weights.groove.toFixed(3));
      style.setProperty('--vj-w-ui', state.weights.ui.toFixed(3));
      style.setProperty('--vj-w-player', state.weights.player.toFixed(3));
      style.setProperty('--vj-tilt-x', `${state.parallax.tiltXDeg.toFixed(2)}deg`);
      style.setProperty('--vj-tilt-y', `${state.parallax.tiltYDeg.toFixed(2)}deg`);
      style.setProperty('--vj-back-x', `${state.parallax.backX.toFixed(2)}px`);
      style.setProperty('--vj-back-y', `${state.parallax.backY.toFixed(2)}px`);
      style.setProperty('--vj-back-scale', state.parallax.backScale.toFixed(4));
      style.setProperty('--vj-fore-x', `${state.parallax.foreX.toFixed(2)}px`);
      style.setProperty('--vj-fore-y', `${state.parallax.foreY.toFixed(2)}px`);
      style.setProperty('--vj-reflection-opacity', state.parallax.reflectionOpacity.toFixed(3));

      const scene = sceneInput.current;
      scene.progress = state.progress;
      scene.tiltXDeg = state.parallax.tiltXDeg;
      scene.tiltYDeg = state.parallax.tiltYDeg;
      scene.lightDeg = state.lightAngleDeg;
      scene.lightIntensity = state.lightIntensity;
      scene.impulse = state.brandImpulse;

      runway.dataset.progress = state.progress.toFixed(3);
      runway.dataset.scale = state.scale.toFixed(3);
      runway.dataset.chapter = String(state.chapter);

      paintParticles(state.progress, tiltY, state.grooveAccent, state.lightAngleDeg);

      if (engine.current.lastReportedChapter !== state.chapter) {
        engine.current.lastReportedChapter = state.chapter;
        setActiveChapter(state.chapter);
      }
      const nextScaleText = `${state.scale.toFixed(2)}×`;
      if (engine.current.lastReportedScale !== nextScaleText) {
        engine.current.lastReportedScale = nextScaleText;
        setScaleReadout(nextScaleText);
      }
    },
    [paintParticles],
  );

  const stopLoop = useCallback(() => {
    const state = engine.current;
    if (state.frameId) {
      cancelAnimationFrame(state.frameId);
      state.frameId = 0;
    }
    state.lastTimestamp = 0;
    if (runwayRef.current) {
      runwayRef.current.dataset.rendering = 'idle';
    }
  }, []);

  const wakeLoop = useCallback(() => {
    const state = engine.current;
    if (state.reduced || !state.inView || !state.tabVisible) {
      stopLoop();
      return;
    }
    if (state.frameId) return;

    const step = (now: number) => {
      const current = engine.current;
      current.frameId = 0;

      if (current.reduced || !current.inView || !current.tabVisible) {
        stopLoop();
        return;
      }

      const elapsed = current.lastTimestamp ? Math.min(now - current.lastTimestamp, 100) : 16;
      current.lastTimestamp = now;
      const ease = 1 - Math.exp(-elapsed / 60);

      current.currentProgress += (current.targetProgress - current.currentProgress) * ease;
      current.currentTiltY += (current.targetTiltY - current.currentTiltY) * ease;

      const settledProgress = Math.abs(current.targetProgress - current.currentProgress) < 0.002;
      const settledTilt = Math.abs(current.targetTiltY - current.currentTiltY) < 0.004;

      if (settledProgress) current.currentProgress = current.targetProgress;
      if (settledTilt) current.currentTiltY = current.targetTiltY;

      applyFrame(current.currentProgress, current.currentTiltY);

      if (settledProgress && settledTilt) {
        current.lastTimestamp = 0;
        if (runwayRef.current) runwayRef.current.dataset.rendering = 'idle';
        return;
      }

      if (runwayRef.current) runwayRef.current.dataset.rendering = 'active';
      current.frameId = requestAnimationFrame(step);
    };

    if (runwayRef.current) runwayRef.current.dataset.rendering = 'active';
    state.frameId = requestAnimationFrame(step);
  }, [applyFrame, stopLoop]);

  useEffect(() => {
    const runway = runwayRef.current;
    const stage = stageRef.current;
    if (!runway) return;

    const motionQuery =
      typeof window.matchMedia === 'function'
        ? window.matchMedia('(prefers-reduced-motion: reduce)')
        : null;
    const touchQuery =
      typeof window.matchMedia === 'function'
        ? window.matchMedia('(hover: none), (pointer: coarse)')
        : null;
    const compactQuery =
      typeof window.matchMedia === 'function' ? window.matchMedia('(max-width: 1024px)') : null;

    // Centro e raggio del disco in CSS (senza zoom), in px dal riquadro: lì si posa quello 3D.
    const measureAnchor = () => {
      const anchor = vinylAnchorRef.current;
      const viewport = viewportRef.current;
      if (!anchor || !viewport) return;
      const box = viewport.getBoundingClientRect();
      const rect = anchor.getBoundingClientRect();
      if (rect.width <= 0) return;
      sceneInput.current.anchor = {
        cx: rect.left - box.left + rect.width / 2,
        cy: rect.top - box.top + rect.height / 2,
        r: anchor.offsetWidth / 2,
      };
    };

    const resizeCanvas = () => {
      measureAnchor();
      const canvas = canvasRef.current;
      const context = safeCanvasContext(canvas);
      if (!canvas || !context) return;
      const width = canvas.clientWidth;
      const height = canvas.clientHeight;
      engine.current.canvasWidth = width;
      engine.current.canvasHeight = height;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.max(1, Math.round(width * dpr));
      canvas.height = Math.max(1, Math.round(height * dpr));
      context.setTransform(dpr, 0, 0, dpr, 0, 0);
      applyFrame(engine.current.currentProgress, engine.current.currentTiltY);
    };

    const syncScrollProgress = () => {
      const current = engine.current;
      if (current.reduced || !current.touch || !current.inView || !current.tabVisible) return;
      const runwayEl = runwayRef.current;
      const stageEl = stageRef.current;
      if (!runwayEl || !stageEl) return;
      const rect = runwayEl.getBoundingClientRect();
      const next = mapScrollToProgress(
        rect.top,
        rect.height,
        stageEl.offsetHeight || window.innerHeight,
      );
      if (Math.abs(next - current.targetProgress) < 0.0005) return;
      current.targetProgress = next;
      current.targetTiltY = 0;
      wakeLoop();
    };

    const syncModes = () => {
      const reduced = motionQuery?.matches ?? isReducedMotionMedia();
      const touch = isTouchMedia();
      const current = engine.current;
      current.reduced = reduced;
      current.touch = touch;
      const nextMode: InputMode = reduced ? 'reduced' : touch ? 'scroll' : 'mouse';
      setInputMode(nextMode);

      if (reduced) {
        stopLoop();
        current.currentProgress = 0;
        current.targetProgress = 0;
        current.currentTiltY = 0;
        current.targetTiltY = 0;
        if (runwayRef.current) {
          runwayRef.current.dataset.scale = '1.000';
          runwayRef.current.dataset.progress = '0.000';
          runwayRef.current.dataset.rendering = 'idle';
        }
        const ctx = safeCanvasContext(canvasRef.current);
        if (ctx) ctx.clearRect(0, 0, current.canvasWidth, current.canvasHeight);
        return;
      }

      resizeCanvas();
      if (touch) {
        syncScrollProgress();
      } else {
        applyFrame(current.currentProgress, current.currentTiltY);
      }
    };

    const onVisibilityChange = () => {
      engine.current.tabVisible = document.visibilityState !== 'hidden';
      if (!engine.current.tabVisible) {
        stopLoop();
      } else if (engine.current.touch) {
        syncScrollProgress();
      }
    };

    let intersectionObserver: IntersectionObserver | null = null;
    if (typeof IntersectionObserver === 'function') {
      intersectionObserver = new IntersectionObserver(
        ([entry]) => {
          const visible = Boolean(entry?.isIntersecting);
          engine.current.inView = visible;
          if (!visible) {
            stopLoop();
          } else if (engine.current.touch && !engine.current.reduced) {
            syncScrollProgress();
          }
        },
        { threshold: 0 },
      );
      intersectionObserver.observe(runway);
    }

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver === 'function' && stage) {
      resizeObserver = new ResizeObserver(resizeCanvas);
      resizeObserver.observe(stage);
    }

    syncModes();

    motionQuery?.addEventListener('change', syncModes);
    touchQuery?.addEventListener('change', syncModes);
    compactQuery?.addEventListener('change', syncModes);
    window.addEventListener('scroll', syncScrollProgress, { passive: true });
    window.addEventListener('resize', syncScrollProgress, { passive: true });
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      stopLoop();
      intersectionObserver?.disconnect();
      resizeObserver?.disconnect();
      motionQuery?.removeEventListener('change', syncModes);
      touchQuery?.removeEventListener('change', syncModes);
      compactQuery?.removeEventListener('change', syncModes);
      window.removeEventListener('scroll', syncScrollProgress);
      window.removeEventListener('resize', syncScrollProgress);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [applyFrame, stopLoop, wakeLoop]);

  const selectChapter = useCallback(
    (index: VinylChapterIndex) => {
      const target = VINYL_CHAPTER_ANCHORS[index];
      const chapter = journey.chapters[index];
      setAnnouncement(`${chapter.number} ${chapter.name}: ${chapter.headline}`);

      if (engine.current.reduced) {
        setActiveChapter(index);
        return;
      }

      engine.current.targetProgress = target;
      engine.current.targetTiltY = 0;

      // Su dispositivi touch in modalità scroll, accompagna lo scroll naturale al capitolo scelto.
      if (engine.current.touch && runwayRef.current && stageRef.current) {
        const runwayRect = runwayRef.current.getBoundingClientRect();
        const runwayDocTop = window.scrollY + runwayRect.top;
        const travel = Math.max(
          0,
          runwayRect.height - (stageRef.current.offsetHeight || window.innerHeight),
        );
        if (travel > 0) {
          window.scrollTo({ top: runwayDocTop + travel * target, behavior: 'smooth' });
        }
      }

      // In assenza di rAF attivo o test sincroni, aggiorna subito se rAF non è disponibile.
      if (typeof window.requestAnimationFrame !== 'function') {
        engine.current.currentProgress = target;
        engine.current.currentTiltY = 0;
        applyFrame(target, 0);
        return;
      }

      wakeLoop();
    },
    [applyFrame, journey.chapters, wakeLoop],
  );

  const handlePointerMove = (event: ReactPointerEvent<HTMLElement>) => {
    const state = engine.current;
    if (state.reduced || state.touch || event.pointerType !== 'mouse') return;

    const targetEl = event.target as HTMLElement | null;
    if (targetEl?.closest('[data-chapter-controls], [data-primary-cta]')) {
      return;
    }

    const rect = event.currentTarget.getBoundingClientRect();
    state.targetProgress = mapPointerXToProgress(event.clientX, rect.left, rect.width);
    state.targetTiltY = mapPointerYToTilt(event.clientY, rect.top, rect.height);
    wakeLoop();
  };

  const handlePointerLeave = (event: ReactPointerEvent<HTMLElement>) => {
    const state = engine.current;
    if (state.reduced || state.touch || event.pointerType !== 'mouse') return;
    // Conserva il progresso raggiunto senza scatti; riporta solo l'inclinazione verticale a 0.
    state.targetTiltY = 0;
    wakeLoop();
  };

  const handleChapterKeyDown = (
    event: KeyboardEvent<HTMLButtonElement>,
    index: VinylChapterIndex,
  ) => {
    let next: VinylChapterIndex | null = null;
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
      next = ((index + 1) % 4) as VinylChapterIndex;
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
      next = ((index + 3) % 4) as VinylChapterIndex;
    } else if (event.key === 'Home') {
      next = 0;
    } else if (event.key === 'End') {
      next = 3;
    }
    if (next === null) return;
    event.preventDefault();
    buttonRefs.current[next]?.focus();
    selectChapter(next);
  };

  const chapter = journey.chapters[activeChapter];
  const isFinalChapter = activeChapter === 3;

  // Modalità Riduci movimento: quattro passaggi statici in ordine, zero zoom, parallasse o particelle.
  if (inputMode === 'reduced') {
    return (
      <div
        ref={runwayRef}
        className={styles.runway}
        data-vinyl-journey=""
        data-input-mode="reduced"
        data-chapter={String(activeChapter)}
        data-progress="0.000"
        data-scale="1.000"
        data-rendering="idle"
      >
        <section
          className={styles.reducedStage}
          aria-label={journey.regionLabel}
          data-vinyl-stage=""
        >
          <div className={styles.reducedHeader}>
            <div>
              <h1 id="landing-title" className={styles.masthead}>
                {titleLine1} <span className={styles.mastheadAccent}>{titleLine2}</span>
              </h1>
              <p className={styles.chapterEyebrow} style={{ marginTop: 8 }}>
                {journey.hintReduced}
              </p>
            </div>
            <div className={styles.reducedVinylStatic} aria-hidden="true" />
          </div>

          <nav
            className={styles.chapterNav}
            aria-label={journey.controlsLabel}
            data-chapter-controls=""
          >
            {journey.chapters.map((item, idx) => {
              const chapterIdx = idx as VinylChapterIndex;
              return (
                <button
                  key={item.id}
                  ref={(node) => {
                    buttonRefs.current[chapterIdx] = node;
                  }}
                  type="button"
                  className={styles.chapterButton}
                  aria-pressed={activeChapter === chapterIdx}
                  data-chapter-button={chapterIdx}
                  onClick={() => selectChapter(chapterIdx)}
                  onKeyDown={(event) => handleChapterKeyDown(event, chapterIdx)}
                >
                  <span className={styles.chapterButtonNum}>
                    {item.number}
                    <span className={styles.chapterButtonRange}> · {item.range}</span>
                  </span>
                  <span className={styles.chapterButtonName}>{item.name}</span>
                </button>
              );
            })}
          </nav>

          <ol className={styles.reducedList}>
            {journey.chapters.map((item, idx) => {
              const selected = activeChapter === idx;
              return (
                <li
                  key={item.id}
                  className={
                    selected
                      ? `${styles.reducedStep} ${styles.reducedStepSelected}`
                      : styles.reducedStep
                  }
                >
                  <p className={styles.chapterEyebrow}>
                    <span>
                      {item.number} · {item.name}
                    </span>
                    <span className={styles.chapterRange}>{item.range}</span>
                  </p>
                  {item.id === 'solco' ? (
                    <p className={styles.brandReveal} data-brand-reveal="visible">
                      {journey.brandMark}
                    </p>
                  ) : null}
                  <h2 className={styles.reducedStepTitle}>{item.headline}</h2>
                  <p className={styles.reducedStepBody}>{item.body}</p>
                  {item.id === 'interface' ? (
                    <p className={styles.reducedStepMeta}>
                      {journey.uiNav.join(' · ')} — {journey.uiRoutes.join(' · ')}
                    </p>
                  ) : null}
                  {item.id === 'player' ? (
                    <p className={styles.reducedStepMeta}>
                      {journey.playerModes.music.title} · {journey.playerModes.radio.title} ·{' '}
                      {journey.playerModes.podcasts.title} ({journey.playerNowPlaying})
                    </p>
                  ) : null}
                </li>
              );
            })}
          </ol>

          <div className={styles.reducedFooter}>
            <p className={styles.brandReveal}>{journey.brandMark}</p>
            <Link className={styles.ctaSpotlight} href="/login" data-primary-cta="">
              {ctaLogin}
            </Link>
          </div>
          <span className={styles.srOnly} aria-live="polite">
            {announcement}
          </span>
        </section>
      </div>
    );
  }

  return (
    <div
      ref={runwayRef}
      className={styles.runway}
      data-vinyl-journey=""
      data-input-mode={inputMode}
      data-chapter={String(activeChapter)}
      data-progress="0.000"
      data-scale="1.000"
      data-rendering="idle"
    >
      <section
        ref={stageRef}
        className={styles.stage}
        aria-label={journey.regionLabel}
        data-vinyl-stage=""
        onPointerMove={handlePointerMove}
        onPointerLeave={handlePointerLeave}
      >
        {/* LIVELLO VISIVO TRASFORMATO (3 piani di profondità, separato dal testo) */}
        <div ref={viewportRef} className={styles.visualViewport} aria-hidden="true">
          {/* Piano 1: Fondo scuro dietro */}
          <div className={styles.backPlane} data-plane="back">
            <div className={styles.backEchoRing} />
          </div>

          {/* Piano 2: Vinile al centro (zoom esatto 1× → 2× ancorato al centro) */}
          <div ref={vinylAnchorRef} className={styles.vinylAnchor} data-plane="vinyl">
            <div className={styles.perspectiveRig}>
              <div className={styles.zoomCore} data-vinyl-zoom="">
                <div className={styles.recordShadow} />
                <div className={styles.record}>
                  <div className={styles.grazingLight} />
                  <svg className={styles.grooveSvg} viewBox="0 0 200 200" aria-hidden="true">
                    <circle className={styles.grooveRing} cx="100" cy="100" r="88" />
                    <circle className={styles.grooveRing} cx="100" cy="100" r="76" />
                    <circle className={styles.grooveRingAccent} cx="100" cy="100" r="64" />
                    <circle className={styles.grooveRing} cx="100" cy="100" r="52" />
                    <circle className={styles.grooveRingAccent} cx="100" cy="100" r="40" />
                    <circle className={styles.grooveRing} cx="100" cy="100" r="29" />
                  </svg>
                </div>
                <div className={styles.impulseRing} />
              </div>
            </div>
          </div>

          {/* Vinile 3D in WebGL: quando è pronto prende il posto del disco in CSS (stessa posizione,
              stesso zoom). Senza WebGL o con «riduci movimento» resta quello in CSS. */}
          <Vinyl3dHost className={styles.webglLayer} variant="journey" input={sceneInput} />

          {/* Livelli reali di Solco che prendono forma dall'interno dei solchi (Cap. 2, 3, 4) */}
          <div className={styles.depthStageOverlay}>
            {/* Capitolo 2: vera struttura dell'interfaccia Solco */}
            <div className={styles.interfaceCard}>
              <div className={styles.uiTopRow}>
                <span className={styles.uiBrandPill}>
                  <Disc3 />
                  Solco
                </span>
                <div className={styles.uiNavRow}>
                  {journey.uiNav.map((label, idx) => (
                    <span
                      key={label}
                      className={
                        idx === 0
                          ? `${styles.uiNavChip} ${styles.uiNavChipActive}`
                          : styles.uiNavChip
                      }
                    >
                      {label}
                    </span>
                  ))}
                </div>
              </div>
              <div className={styles.uiSearchBar}>
                <Search />
                <span>{journey.uiSearchPlaceholder}</span>
              </div>
              <div className={styles.uiRoutesGrid}>
                <div className={styles.uiRouteTile}>
                  <Disc3 />
                  <span>{journey.uiRoutes[0]}</span>
                </div>
                <div className={styles.uiRouteTile}>
                  <TrendingUp />
                  <span>{journey.uiRoutes[1]}</span>
                </div>
                <div className={styles.uiRouteTile}>
                  <ListMusic />
                  <span>{journey.uiRoutes[2]}</span>
                </div>
              </div>
              <div className={styles.uiGrooveBars}>
                <span />
                <span />
                <span />
              </div>
            </div>

            {/* Capitolo 3: 3 tracce visive (Musica, Radio, Podcast) che convergono nel player */}
            <div className={styles.playerComposite}>
              <div className={styles.trackStreams}>
                <div className={styles.trackNode}>
                  <span className={styles.trackNodeHead}>
                    <Disc3 />
                    {journey.playerModes.music.title}
                  </span>
                  <span className={styles.trackNodeDetail}>{journey.playerModes.music.detail}</span>
                </div>
                <div className={styles.trackNode}>
                  <span className={styles.trackNodeHead}>
                    <Radio />
                    {journey.playerModes.radio.title}
                  </span>
                  <span className={styles.trackNodeDetail}>{journey.playerModes.radio.detail}</span>
                </div>
                <div className={styles.trackNode}>
                  <span className={styles.trackNodeHead}>
                    <Mic />
                    {journey.playerModes.podcasts.title}
                  </span>
                  <span className={styles.trackNodeDetail}>
                    {journey.playerModes.podcasts.detail}
                  </span>
                </div>
              </div>
              <svg
                className={styles.convergeSvg}
                viewBox="0 0 300 30"
                preserveAspectRatio="none"
                aria-hidden="true"
              >
                <path className={styles.convergePath} d="M 48 0 C 48 18, 150 10, 150 30" />
                <path className={styles.convergePath} d="M 150 0 L 150 30" />
                <path className={styles.convergePath} d="M 252 0 C 252 18, 150 10, 150 30" />
              </svg>
              <div className={styles.playerDeck}>
                <div className={styles.playerDeckHeader}>
                  <span className={styles.playerDeckLabel}>{journey.playerNowPlaying}</span>
                  <span className={styles.playerDeckBadges}>
                    <span className={styles.liveBadge}>{journey.playerLive}</span>
                    <span className={styles.speedBadge}>1×</span>
                  </span>
                </div>
                <div className={styles.playerSeek}>
                  <span className={styles.playerSeekFill} />
                </div>
                <div className={styles.playerControlsRow}>
                  <Shuffle />
                  <SkipBack />
                  <span className={styles.playerPlayChip}>
                    <Play />
                  </span>
                  <SkipForward />
                  <Repeat />
                </div>
              </div>
            </div>

            {/* Capitolo 4: alone concentrico del finale */}
            <div className={styles.brandHalo} />
          </div>

          {/* Piano 3: Riflessi in primo piano + particelle */}
          <div className={styles.forePlane} data-plane="foreground">
            <div className={styles.foreReflection} />
            <canvas ref={canvasRef} className={styles.particleCanvas} />
          </div>

          <div className={styles.scrim} />
        </div>

        {/* LIVELLO EDITORIALE FUORI DAL LIVELLO TRASFORMATO (mai zoomato, mai tagliato) */}
        <div className={styles.topMeta} data-untransformed-text="">
          <h1 id="landing-title" className={styles.masthead}>
            {titleLine1} <span className={styles.mastheadAccent}>{titleLine2}</span>
          </h1>
          <div className={styles.telemetry}>
            <span className={styles.telemetryHint}>
              {inputMode === 'scroll' ? journey.hintTouch : journey.hintMouse}
            </span>
            <span className={styles.scaleBadge} title={`${journey.zoomLabel} ${scaleReadout}`}>
              <span className={styles.srOnly}>{journey.zoomLabel} </span>
              {scaleReadout}
            </span>
          </div>
        </div>

        <div className={styles.editorialBody} data-untransformed-text="">
          <p className={styles.chapterEyebrow}>
            <span>
              {chapter.number} · {chapter.name}
            </span>
            <span className={styles.chapterRange}>{chapter.range}</span>
          </p>

          {isFinalChapter ? (
            <p className={styles.brandReveal} data-brand-reveal="visible">
              {journey.brandMark}
            </p>
          ) : null}

          <h2 className={styles.chapterHeadline}>{chapter.headline}</h2>
          <p className={styles.chapterCopy}>{chapter.body}</p>

          <div className={styles.ctaRow}>
            <Link
              className={isFinalChapter ? styles.ctaSpotlight : styles.cta}
              href="/login"
              data-primary-cta=""
            >
              {ctaLogin}
            </Link>
          </div>
        </div>

        <div className={styles.chapterBar} data-untransformed-text="" data-chapter-controls="">
          <div className={styles.progressTrack} aria-hidden="true">
            <span className={styles.progressFill} />
          </div>
          <nav className={styles.chapterNav} aria-label={journey.controlsLabel}>
            {journey.chapters.map((item, idx) => {
              const chapterIdx = idx as VinylChapterIndex;
              return (
                <button
                  key={item.id}
                  ref={(node) => {
                    buttonRefs.current[chapterIdx] = node;
                  }}
                  type="button"
                  className={styles.chapterButton}
                  aria-pressed={activeChapter === chapterIdx}
                  data-chapter-button={chapterIdx}
                  onClick={() => selectChapter(chapterIdx)}
                  onKeyDown={(event) => handleChapterKeyDown(event, chapterIdx)}
                >
                  <span className={styles.chapterButtonNum}>
                    {item.number}
                    <span className={styles.chapterButtonRange}> · {item.range}</span>
                  </span>
                  <span className={styles.chapterButtonName}>{item.name}</span>
                </button>
              );
            })}
          </nav>
          <span className={styles.srOnly} aria-live="polite">
            {announcement}
          </span>
        </div>
      </section>
    </div>
  );
}
