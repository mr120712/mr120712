// @polsia:user-owned
// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { SettingsPanel } from '@/components/custom/settings/settings-panel';
import { getDataSaver } from '@/lib/music/data-saver';
import { getYouTubePremium } from '@/lib/music/youtube-premium';

const roots: Array<ReturnType<typeof createRoot>> = [];

async function mount() {
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);
  await act(async () => {
    root.render(<SettingsPanel />);
  });
  return container;
}

function switches(container: HTMLElement) {
  return [...container.querySelectorAll<HTMLElement>('[role="switch"]')];
}

beforeEach(() => {
  window.localStorage.clear();
});

afterEach(async () => {
  for (const root of roots.splice(0)) await act(async () => root.unmount());
});

describe('SettingsPanel', () => {
  it('mostra due interruttori, spenti: Risparmio dati e «Ho YouTube Premium»', async () => {
    const container = await mount();
    const list = switches(container);
    expect(list).toHaveLength(2);
    expect(list[0]?.getAttribute('aria-checked')).toBe('false');
    expect(list[1]?.getAttribute('aria-checked')).toBe('false');
    expect(container.textContent).toContain('Risparmio dati');
    expect(container.textContent).toContain('Ho YouTube Premium');
    // Funzioni rimosse con la fonte dei brani consigliati: nessun interruttore.
    expect(container.textContent).not.toContain('Autoplay continuo');
    expect(container.textContent).not.toContain('Consigli personalizzati');
  });

  it('accende Risparmio dati: lo store per dispositivo è aggiornato', async () => {
    const container = await mount();
    await act(async () => {
      switches(container)[0]?.click();
    });
    expect(getDataSaver()).toBe(true);
    expect(getYouTubePremium()).toBe(false);
  });

  it('accende «Ho YouTube Premium»: lo store per dispositivo è aggiornato', async () => {
    const container = await mount();
    await act(async () => {
      switches(container)[1]?.click();
    });
    expect(getYouTubePremium()).toBe(true);
    expect(window.localStorage.getItem('solco:youtube-premium')).toBe('1');
    expect(switches(container)[1]?.getAttribute('aria-checked')).toBe('true');
    expect(getDataSaver()).toBe(false);
  });
});
