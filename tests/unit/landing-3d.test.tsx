// @polsia:user-owned — vinile 3D e schede inclinabili: senza WebGL (jsdom) la scena non si carica e
// resta il disegno in CSS; le schede ruotano verso il mouse ma non al tocco.
// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { TiltNav } from '@/components/custom/landing/tilt-nav';
import { canRenderVinyl3d, Vinyl3dHost } from '@/components/custom/landing/vinyl-3d-host';
import { createVinylSceneInput } from '@/components/custom/landing/vinyl-3d-scene';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

function pointerMove(target: Element, pointerType: string, clientX: number, clientY: number) {
  const event = new MouseEvent('pointermove', { bubbles: true, clientX, clientY });
  Object.defineProperty(event, 'pointerType', { value: pointerType });
  act(() => {
    target.dispatchEvent(event);
  });
}

describe('vinile 3D', () => {
  it('senza WebGL non carica la scena e lascia visibile il disco in CSS', () => {
    expect(canRenderVinyl3d()).toBe(false);
    act(() => root.render(<Vinyl3dHost variant="journey" />));
    const host = container.querySelector('[data-vinyl3d]');
    expect(host?.getAttribute('data-vinyl3d')).toBe('off');
    expect(host?.getAttribute('aria-hidden')).toBe('true');
    expect(container.querySelector('canvas')).toBeNull();
  });

  it('ingresso iniziale neutro: disco fermo, senza posizione finché non è misurato', () => {
    expect(createVinylSceneInput()).toMatchObject({
      progress: 0,
      pointerX: 0,
      pointerY: 0,
      impulse: 0,
      anchor: null,
    });
  });
});

describe('schede inclinabili', () => {
  function setup() {
    act(() =>
      root.render(
        <TiltNav label="Scegli cosa ascoltare">
          <a href="/generi">Generi</a>
        </TiltNav>,
      ),
    );
    const nav = container.querySelector('nav');
    expect(nav?.getAttribute('aria-label')).toBe('Scegli cosa ascoltare');
    const link = container.querySelector('a') as HTMLAnchorElement;
    link.getBoundingClientRect = () =>
      ({ left: 0, top: 0, width: 200, height: 100, right: 200, bottom: 100 }) as DOMRect;
    return link;
  }

  it('col mouse la scheda ruota verso il puntatore', () => {
    const link = setup();
    pointerMove(link, 'mouse', 200, 50);
    expect(link.style.getPropertyValue('--tilt-ay')).toBe('1.000');
    expect(link.style.getPropertyValue('--tilt-angle')).toBe('9.00deg');
  });

  it('al tocco non ruota', () => {
    const link = setup();
    pointerMove(link, 'touch', 200, 50);
    expect(link.style.getPropertyValue('--tilt-angle')).toBe('');
  });
});
