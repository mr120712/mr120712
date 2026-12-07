// @polsia:user-owned — motore matematico puro per la sequenza interattiva 4D del vinile Solcomusic.
// Un solo valore di progresso (0..1) sincronizza scala (1× → 2×), luce radente, piani di profondità,
// accento breve sui solchi tra i capitoli, pesi dei quattro capitoli e impulso finale del marchio.

export type VinylChapterIndex = 0 | 1 | 2 | 3;

export const VINYL_CHAPTER_ANCHORS: readonly [number, number, number, number] = [0, 0.38, 0.64, 1];

export const VINYL_CHAPTER_BOUNDARIES = [0.25, 0.5, 0.75] as const;

export const VINYL_SCALE_START = 1;
export const VINYL_SCALE_END = 2;

export interface VinylSceneState {
  /** Progresso normalizzato unico [0..1]. */
  progress: number;
  /** Capitolo attivo 0..3 (0–25%, 25–50%, 50–75%, 75–100%). */
  chapter: VinylChapterIndex;
  /** Scala esatta ancorata al centro del vinile: da 1.000 (0%) a 2.000 (100%, +100%). */
  scale: number;
  /** Rotazione progressiva del disco in gradi (parte da -14.3° come il vinile attuale). */
  rotationDeg: number;
  /** Angolo della luce radente sui solchi in gradi. */
  lightAngleDeg: number;
  /** Intensità della luce radente [0..1]. */
  lightIntensity: number;
  /** Breve accento di distorsione dei solchi SOLO vicino ai passaggi 25%, 50%, 75% [0..1]. */
  grooveAccent: number;
  /** Impulso radiale finale dai solchi (75–100%) che rivela SOLCOMUSIC [0..1]. */
  brandImpulse: number;
  /** Rivelazione stabile del marchio SOLCOMUSIC e della CTA nel finale [0..1]. */
  brandReveal: number;
  /** Pesi dei quattro livelli visivi [0..1]. */
  weights: {
    groove: number;
    ui: number;
    player: number;
    brand: number;
  };
  /** Prospettiva e parallasse sui tre piani (sfondo, vinile, riflessi in primo piano). */
  parallax: {
    tiltXDeg: number;
    tiltYDeg: number;
    backX: number;
    backY: number;
    backScale: number;
    foreX: number;
    foreY: number;
    reflectionOpacity: number;
  };
}

export function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  if (value <= 0) return 0;
  if (value >= 1) return 1;
  return value;
}

export function clampSigned(value: number): number {
  if (!Number.isFinite(value)) return 0;
  if (value <= -1) return -1;
  if (value >= 1) return 1;
  return value;
}

export function smoothstep(edge0: number, edge1: number, x: number): number {
  if (edge0 === edge1) return x < edge0 ? 0 : 1;
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

/** Capitolo attivo a partire dall'unico valore di progresso (0..1). */
export function chapterFromProgress(progress: number): VinylChapterIndex {
  const p = clamp01(progress);
  if (p < 0.25) return 0;
  if (p < 0.5) return 1;
  if (p < 0.75) return 2;
  return 3;
}

/**
 * Converte la posizione orizzontale del cursore nella scena in progresso 0..1.
 * Un piccolo margine interno (6%) consente di raggiungere facilmente 0% (1×) e 100% (2×).
 */
export function mapPointerXToProgress(
  clientX: number,
  rectLeft: number,
  rectWidth: number,
): number {
  if (!Number.isFinite(rectWidth) || rectWidth <= 0) return 0;
  const raw = (clientX - rectLeft) / rectWidth;
  const margin = 0.06;
  return clamp01((raw - margin) / (1 - margin * 2));
}

/** Converte la posizione verticale del cursore nella scena in offset [-1..1]. */
export function mapPointerYToTilt(clientY: number, rectTop: number, rectHeight: number): number {
  if (!Number.isFinite(rectHeight) || rectHeight <= 0) return 0;
  const raw = (clientY - rectTop) / rectHeight;
  return clampSigned((raw - 0.5) * 2);
}

/**
 * Converte lo scroll naturale della sezione sticky (iPhone/touch) in progresso 0..1.
 * Quando `runwayTop === 0` la scena apre a 0 (1×); a fine corsa raggiunge esattamente 1 (2×).
 */
export function mapScrollToProgress(
  runwayTop: number,
  runwayHeight: number,
  stickyHeight: number,
): number {
  const travel = runwayHeight - stickyHeight;
  if (!Number.isFinite(travel) || travel <= 1) return 0;
  return clamp01(-runwayTop / travel);
}

/** Impulso gaussiano stretto attorno a un passaggio tra capitoli. */
function boundaryPulse(progress: number, center: number, sigma = 0.036): number {
  const d = (progress - center) / sigma;
  const value = Math.exp(-(d * d));
  return value < 0.01 ? 0 : value;
}

/** Calcola l'intero stato percettivo 4D da progresso (0..1) e inclinazione verticale (-1..1). */
export function computeVinylSceneState(progressInput: number, pointerYInput = 0): VinylSceneState {
  const progress = clamp01(progressInput);
  const pointerY = clampSigned(pointerYInput);
  const chapter = chapterFromProgress(progress);

  // Scala rigorosamente ancorata a 1× (0%) → 2× (100%), ovvero +100% esatto.
  const scale = VINYL_SCALE_START + progress * (VINYL_SCALE_END - VINYL_SCALE_START);

  // Rotazione del vinile legata solo al progresso (ferma quando la scena è ferma).
  const rotationDeg = -14.3 + progress * 56;

  // Luce radente che attraversa i solchi dal primo capitolo fino alla rivelazione finale.
  const lightAngleDeg = -34 + progress * 148;
  const lightIntensity = 0.48 + 0.38 * Math.sin(progress * Math.PI * 0.85) + 0.14 * progress;

  // Distorsione dei solchi: SOLO un breve accento tra i capitoli (25%, 50%, 75%). Zero a 0% e 100%.
  const grooveAccent = clamp01(
    Math.max(
      boundaryPulse(progress, VINYL_CHAPTER_BOUNDARIES[0]),
      boundaryPulse(progress, VINYL_CHAPTER_BOUNDARIES[1]),
      boundaryPulse(progress, VINYL_CHAPTER_BOUNDARIES[2]),
    ),
  );

  // Pesi dei quattro capitoli con plateaux leggibili e transizioni morbide.
  const groove = 1 - smoothstep(0.18, 0.28, progress);
  const ui = smoothstep(0.21, 0.3, progress) * (1 - smoothstep(0.45, 0.54, progress));
  const player = smoothstep(0.47, 0.56, progress) * (1 - smoothstep(0.7, 0.79, progress));
  const brandReveal = smoothstep(0.74, 0.88, progress);

  // Impulso concentrico dai solchi nel quarto capitolo: picco tra 78% e 90%, poi si posa pulito.
  const brandImpulse =
    smoothstep(0.74, 0.84, progress) * (1 - 0.55 * smoothstep(0.88, 0.98, progress));

  // Prospettiva 3D morbida: al finale (100%) il piano si raddrizza per massima leggibilità.
  const settleCalm = 1 - smoothstep(0.88, 1, progress);
  const tiltXDeg = -pointerY * 6.5 * (0.45 + 0.55 * settleCalm);
  const tiltYDeg = (progress - 0.5) * 9 * settleCalm;

  // Tre piani di profondità: sfondo lento e opposto, vinile al centro, riflessi più reattivi.
  const backX = (progress - 0.5) * -18;
  const backY = pointerY * -12 * settleCalm;
  const backScale = 1 + progress * 0.24;

  const foreX = (progress - 0.5) * 28;
  const foreY = pointerY * 20 * (0.5 + 0.5 * settleCalm);
  const reflectionOpacity =
    0.24 + 0.42 * (0.35 + 0.65 * Math.sin(progress * Math.PI * 0.9)) + grooveAccent * 0.22;

  return {
    progress,
    chapter,
    scale,
    rotationDeg,
    lightAngleDeg,
    lightIntensity: clamp01(lightIntensity),
    grooveAccent,
    brandImpulse: clamp01(brandImpulse),
    brandReveal,
    weights: {
      groove,
      ui,
      player,
      brand: brandReveal,
    },
    parallax: {
      tiltXDeg,
      tiltYDeg,
      backX,
      backY,
      backScale,
      foreX,
      foreY,
      reflectionOpacity: clamp01(reflectionOpacity),
    },
  };
}
