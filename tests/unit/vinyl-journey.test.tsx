// @polsia:user-owned — test unitari della sequenza cinematografica 4D del vinile Solcomusic.
// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { VinylJourney } from '@/components/custom/landing/vinyl-journey';
import {
  chapterFromProgress,
  computeVinylSceneState,
  mapPointerXToProgress,
  mapScrollToProgress,
  VINYL_CHAPTER_ANCHORS,
} from '@/lib/business/vinyl-journey';
import { LANDING_MESSAGES } from '@/lib/i18n/landing';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock('next/link', () => ({
  default: ({
    href,
    children,
    ...rest
  }: {
    href: string;
    children: React.ReactNode;
    [key: string]: unknown;
  }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

function mockMatchMedia(flags: { reduced?: boolean; touch?: boolean } = {}) {
  const listeners = new Map<string, Set<() => void>>();
  vi.stubGlobal('matchMedia', (query: string) => {
    const matches = query.includes('prefers-reduced-motion')
      ? Boolean(flags.reduced)
      : query.includes('pointer: coarse') || query.includes('hover: none')
        ? Boolean(flags.touch)
        : false;
    return {
      matches,
      media: query,
      addEventListener: (_event: string, cb: () => void) => {
        const set = listeners.get(query) ?? new Set();
        set.add(cb);
        listeners.set(query, set);
      },
      removeEventListener: (_event: string, cb: () => void) => {
        listeners.get(query)?.delete(cb);
      },
    };
  });
}

describe('motore matematico vinyl-journey', () => {
  it('sincronizza scala esatta da 1× (0%) a 2× (100%) e capitoli nei quattro quarti', () => {
    const start = computeVinylSceneState(0, 0);
    expect(start.scale).toBeCloseTo(1, 5);
    expect(start.chapter).toBe(0);
    expect(start.grooveAccent).toBe(0);

    const end = computeVinylSceneState(1, 0);
    expect(end.scale).toBeCloseTo(2, 5);
    expect(end.chapter).toBe(3);
    expect(end.grooveAccent).toBe(0);
    expect(end.brandReveal).toBe(1);

    expect(chapterFromProgress(0.1)).toBe(0);
    expect(chapterFromProgress(0.35)).toBe(1);
    expect(chapterFromProgress(0.6)).toBe(2);
    expect(chapterFromProgress(0.85)).toBe(3);
  });

  it('riserva la distorsione dei solchi solo a un breve accento tra i capitoli (25%, 50%, 75%)', () => {
    for (const boundary of [0.25, 0.5, 0.75]) {
      expect(computeVinylSceneState(boundary).grooveAccent).toBeGreaterThan(0.95);
    }
    for (const plateau of [0, 0.12, 0.38, 0.63, 0.9, 1]) {
      expect(computeVinylSceneState(plateau).grooveAccent).toBeLessThan(0.05);
    }
  });

  it('mappa cursore orizzontale e scroll naturale su [0..1] avanti e indietro', () => {
    expect(mapPointerXToProgress(0, 0, 1000)).toBe(0);
    expect(mapPointerXToProgress(500, 0, 1000)).toBeCloseTo(0.5, 5);
    expect(mapPointerXToProgress(960, 0, 1000)).toBe(1);

    expect(mapScrollToProgress(0, 3000, 1000)).toBe(0);
    expect(mapScrollToProgress(-1000, 3000, 1000)).toBeCloseTo(0.5, 5);
    expect(mapScrollToProgress(-2000, 3000, 1000)).toBe(1);
    expect(mapScrollToProgress(200, 3000, 1000)).toBe(0);
  });
});

describe('VinylJourney componente interattivo', () => {
  const roots: Array<ReturnType<typeof createRoot>> = [];
  let container: HTMLDivElement;

  function renderJourney() {
    container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    roots.push(root);
    const t = LANDING_MESSAGES.it;
    act(() => {
      root.render(
        <VinylJourney
          titleLine1={t.titleLine1}
          titleLine2={t.titleLine2}
          ctaLogin={t.ctaLogin}
          journey={t.journey}
        />,
      );
    });
    return container;
  }

  beforeEach(() => {
    vi.useFakeTimers();
    mockMatchMedia({ reduced: false, touch: false });
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) =>
      window.setTimeout(() => cb(performance.now()), 16),
    );
    vi.stubGlobal('cancelAnimationFrame', (id: number) => window.clearTimeout(id));
  });

  afterEach(() => {
    for (const root of roots.splice(0)) act(() => root.unmount());
    container?.remove();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('apre sul capitolo 1 a scala 1× e permette navigazione da tastiera fino al 2× e SOLCOMUSIC', () => {
    renderJourney();
    const rootEl = container.querySelector<HTMLElement>('[data-vinyl-journey]');
    expect(rootEl).toBeTruthy();
    expect(rootEl?.dataset.scale).toBe('1.000');
    expect(container.textContent).toContain('Da un solco nasce un’identità.');

    // Il testo e la CTA sono fuori dal livello zoomato del vinile.
    const zoomCore = container.querySelector<HTMLElement>('[data-vinyl-zoom]');
    expect(zoomCore?.querySelector('a[href="/login"]')).toBeNull();
    expect(zoomCore?.textContent?.trim()).toBe('');

    const buttons = container.querySelectorAll<HTMLButtonElement>('[data-chapter-button]');
    expect(buttons).toHaveLength(4);

    // Capitolo 2 via ArrowRight
    act(() => {
      buttons[0]?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
      vi.advanceTimersByTime(1500);
    });
    expect(container.textContent).toContain('Dal ritmo nasce l’interfaccia.');

    // Capitolo 3 via click
    act(() => {
      buttons[2]?.click();
      vi.advanceTimersByTime(1500);
    });
    expect(container.textContent).toContain('Tre modi di ascoltare. Un solo player.');

    // Capitolo 4 via End → raggiunge esattamente 2× e rivela SOLCOMUSIC + CTA Accedi / Registrati
    act(() => {
      buttons[2]?.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }));
      vi.advanceTimersByTime(1500);
    });
    expect(rootEl?.dataset.scale).toBe('2.000');
    expect(rootEl?.dataset.rendering).toBe('idle');
    expect(container.textContent).toContain('Così prende forma Solcomusic.');
    expect(container.querySelector('[data-brand-reveal="visible"]')?.textContent).toBe(
      'SOLCOMUSIC',
    );
    const cta = container.querySelector<HTMLAnchorElement>('a[href="/login"]');
    expect(cta?.textContent).toBe('Accedi / Registrati');
  });

  it('con il mouse avanza orizzontalmente e conserva lo stato raggiunto all’uscita del puntatore', () => {
    renderJourney();
    const rootEl = container.querySelector<HTMLElement>('[data-vinyl-journey]');
    const stage = container.querySelector<HTMLElement>('[data-vinyl-stage]');
    if (!stage || !rootEl) throw new Error('scena mancante');

    vi.spyOn(stage, 'getBoundingClientRect').mockReturnValue({
      left: 0,
      top: 0,
      width: 1000,
      height: 600,
      right: 1000,
      bottom: 600,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });

    const moveEvent = new MouseEvent('pointermove', { clientX: 650, clientY: 220, bubbles: true });
    Object.defineProperty(moveEvent, 'pointerType', { value: 'mouse' });
    act(() => {
      stage.dispatchEvent(moveEvent);
      vi.advanceTimersByTime(1500);
    });

    const reachedProgress = Number(rootEl.dataset.progress);
    expect(reachedProgress).toBeGreaterThan(0.55);
    expect(rootEl.dataset.chapter).toBe('2');

    // Uscita del mouse: conserva lo stato raggiunto senza tornare a 0.
    const leaveEvent = new MouseEvent('pointerout', { bubbles: true });
    Object.defineProperty(leaveEvent, 'pointerType', { value: 'mouse' });
    act(() => {
      stage.dispatchEvent(leaveEvent);
      vi.advanceTimersByTime(1500);
    });
    expect(Number(rootEl.dataset.progress)).toBeCloseTo(reachedProgress, 2);
    expect(rootEl.dataset.rendering).toBe('idle');
  });

  it('con Riduci movimento mostra tutti e quattro i passaggi in ordine senza zoom né particelle e con CTA utilizzabile', () => {
    mockMatchMedia({ reduced: true, touch: false });
    renderJourney();
    const rootEl = container.querySelector<HTMLElement>('[data-vinyl-journey]');
    expect(rootEl?.dataset.inputMode).toBe('reduced');
    expect(rootEl?.dataset.scale).toBe('1.000');
    expect(container.querySelector('canvas')).toBeNull();

    for (const chapter of LANDING_MESSAGES.it.journey.chapters) {
      expect(container.textContent).toContain(chapter.headline);
    }
    expect(container.textContent).toContain('SOLCOMUSIC');
    expect(container.querySelector('a[href="/login"]')?.textContent).toBe('Accedi / Registrati');
  });

  it('espone le ancore dei 4 capitoli da 0 (1×) a 1 (2×)', () => {
    expect(VINYL_CHAPTER_ANCHORS[0]).toBe(0);
    expect(VINYL_CHAPTER_ANCHORS[3]).toBe(1);
  });
});
