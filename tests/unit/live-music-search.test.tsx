// @polsia:user-owned
// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mocks = vi.hoisted(() => ({
  apiFetch: vi.fn(),
  push: vi.fn(),
  playTrack: vi.fn(),
  togglePlayback: vi.fn(),
  currentTrack: null as { qualifiedId: string } | null,
  status: 'idle' as string,
  signedIn: true,
}));

vi.mock('@/lib/api-client', () => ({ apiFetch: mocks.apiFetch }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: mocks.push }) }));
vi.mock('next/image', () => ({
  default: (props: { alt: string }) => <span data-testid="thumb">{props.alt}</span>,
}));
vi.mock('@/components/custom/music/music-player', () => ({
  useMusicPlayer: () => ({
    currentTrack: mocks.currentTrack,
    status: mocks.status,
    playTrack: mocks.playTrack,
    togglePlayback: mocks.togglePlayback,
  }),
  trackStreamPath: (track: { qualifiedId: string }) => `/stream/${track.qualifiedId}`,
}));
vi.mock('@/components/custom/music/library-context', () => ({
  useLibrary: () => ({ signedIn: mocks.signedIn }),
}));

import { LiveMusicSearch } from '@/components/custom/music/live-music-search';

const roots: Array<ReturnType<typeof createRoot>> = [];
let container: HTMLDivElement;

function render() {
  container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  roots.push(root);
  act(() => root.render(<LiveMusicSearch />));
  return container;
}

function type(value: string) {
  const input = container.querySelector('input') as HTMLInputElement;
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set;
  setter?.call(input, value);
  act(() => {
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

async function flush() {
  // Fa scattare il debounce e lascia risolvere la promise di apiFetch.
  await act(async () => {
    vi.advanceTimersByTime(300);
    await Promise.resolve();
    await Promise.resolve();
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.currentTrack = null;
  mocks.status = 'idle';
  mocks.signedIn = true;
  vi.useFakeTimers();
});

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  container?.remove();
  vi.useRealTimers();
});

describe('LiveMusicSearch', () => {
  it('mentre scrivi chiede solo la Libreria di chi ha fatto l’accesso', async () => {
    mocks.apiFetch.mockResolvedValue({ query: 'cia', collections: [], tracks: [] });
    render();
    type('cia');
    await flush();

    expect(mocks.apiFetch.mock.calls.map(([url]) => String(url))).toEqual([
      '/api/music/library/search?q=cia',
    ]);
    // C'è la scorciatoia alla ricerca completa.
    expect(container.textContent ?? '').toContain('Cerca “cia” su Solco');
  });

  it('non cerca con meno di 2 caratteri', async () => {
    mocks.apiFetch.mockResolvedValue({ query: 'a', collections: [], tracks: [] });
    render();
    type('a');
    await flush();
    expect(mocks.apiFetch).not.toHaveBeenCalled();
    expect(container.querySelector('[role="listbox"]')).toBeNull();
  });

  it('senza accesso non parte nessuna richiesta: la scorciatoia apre la ricerca completa', async () => {
    mocks.signedIn = false;
    render();
    type('primo');
    await flush();

    expect(mocks.apiFetch).not.toHaveBeenCalled();
    const button = [...container.querySelectorAll('button')].find((item) =>
      item.textContent?.startsWith('Cerca “primo”'),
    ) as HTMLButtonElement;
    expect(button).toBeTruthy();
    act(() => {
      button.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    });
    expect(mocks.push).toHaveBeenCalledWith('/search?q=primo');
    expect(mocks.playTrack).not.toHaveBeenCalled();
  });
});
