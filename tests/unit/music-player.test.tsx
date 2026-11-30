// @polsia:user-owned
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ apiFetch: vi.fn(async (_path: string) => ({ allowed: true })) }));
vi.mock('@/lib/api-client', () => ({ apiFetch: mocks.apiFetch }));
vi.mock('next/navigation', () => ({ usePathname: () => '/search' }));

import {
  MusicPlayerProvider,
  type MusicPlayerTrack,
  useMusicPlayer,
} from '@/components/custom/music/music-player';

const firstTrack: MusicPlayerTrack = {
  qualifiedId: 'jamendo:101',
  title: 'Primo brano',
  artistName: 'Artista Uno',
  artworkUrl: 'https://covers.example/cover.jpg',
  sourceLabel: 'Jamendo',
  sourceUrl: 'https://www.jamendo.com/track/101',
  durationSeconds: 80,
  playbackMode: 'jamendo',
};
const secondTrack: MusicPlayerTrack = {
  qualifiedId: 'jamendo:102',
  title: 'Secondo brano',
  artistName: 'Artista Due',
  sourceLabel: 'Jamendo',
  sourceUrl: 'https://www.jamendo.com/track/102',
  durationSeconds: 100,
  playbackMode: 'jamendo',
};
// Brani salvati in passato da una fonte che Solco non offre più (cronologia, code, raccolte):
// un brano singolo e un brano d'album, con i link che avevano allora.
const removedTrack: MusicPlayerTrack = {
  qualifiedId: 'audius:public-track',
  title: 'Brano pubblico',
  artistName: 'Artista pubblico',
  artworkUrl: 'https://audius.co/images/public-cover.jpg',
  sourceLabel: 'Solco · Audius',
  sourceUrl: 'https://audius.co/artista-pubblico/brano-pubblico',
  playbackMode: 'audius',
};
const removedAlbumTrack: MusicPlayerTrack = {
  ...removedTrack,
  qualifiedId: 'audius:track-1',
  albumId: 'album-1',
  playbackMode: 'solco',
};
const mountedRoots: Array<ReturnType<typeof createRoot>> = [];

function Probe() {
  const player = useMusicPlayer();
  return (
    <>
      <button
        type="button"
        onClick={() =>
          void player.playTrack(firstTrack, '/api/music/jamendo/101/stream', [
            firstTrack,
            secondTrack,
          ])
        }
      >
        Avvia coda
      </button>
      <button
        type="button"
        onClick={() => void player.playTrack(firstTrack, '/api/music/jamendo/999/stream')}
      >
        Prova percorso diverso
      </button>
      <button
        type="button"
        onClick={() =>
          void player.playTrack(removedTrack, '/api/music/audius/tracks/public-track/stream', [
            removedTrack,
          ])
        }
      >
        Avvia brano rimosso
      </button>
      <button
        type="button"
        onClick={() =>
          void player.playTrack(
            removedAlbumTrack,
            '/api/music/albums/album-1/tracks/track-1/stream',
            [removedAlbumTrack],
          )
        }
      >
        Avvia brano d’album rimosso
      </button>
      <button
        type="button"
        onClick={() =>
          void player.playTrack(firstTrack, '/api/music/jamendo/101/stream', [
            removedTrack,
            firstTrack,
            removedAlbumTrack,
            secondTrack,
          ])
        }
      >
        Avvia coda mista
      </button>
      <output data-testid="error">{player.errorMessage}</output>
      <output data-testid="queue">{player.queue.map((item) => item.qualifiedId).join(',')}</output>
    </>
  );
}

async function mount() {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const container = document.createElement('div');
  const root = createRoot(container);
  mountedRoots.push(root);
  await act(async () =>
    root.render(
      <MusicPlayerProvider>
        <Probe />
      </MusicPlayerProvider>,
    ),
  );
  return container;
}

function probeButton(container: HTMLElement, label: string) {
  const found = [...container.querySelectorAll<HTMLButtonElement>('button')].find(
    (button) => button.textContent === label,
  );
  if (!found) throw new Error(`Pulsante «${label}» non trovato.`);
  return found;
}

let fetchMock: ReturnType<typeof vi.fn>;
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
/** Le richieste fatte con fetch, senza la lettura dell'accesso che il player fa da solo. */
const fetchedPaths = () =>
  fetchMock.mock.calls.map(([url]) => String(url)).filter((url) => url !== '/api/music/access');

beforeEach(() => {
  mocks.apiFetch.mockReset().mockResolvedValue({ allowed: true });
  fetchMock = vi.fn(async (url: string) =>
    String(url) === '/api/music/access'
      ? Response.json({ premium: false, signedIn: true, playsUsed: 1, playsLimit: 40 })
      : Response.json({ allowed: true, used: 1, limit: 40 }),
  );
  vi.stubGlobal('fetch', fetchMock);
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined);
  vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => undefined);
});

afterEach(async () => {
  for (const root of mountedRoots.splice(0)) await act(async () => root.unmount());
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('player condiviso', () => {
  it('espone la coda, i controlli avanti/indietro e il seek, senza verifiche per brano', async () => {
    const container = await mount();
    await act(async () => {
      probeButton(container, 'Avvia coda').click();
      await flush();
    });
    expect(container.textContent).toContain('Primo brano');
    expect(container.textContent).toContain('Jamendo');
    expect(container.textContent).toContain('Coda · 2 brani');
    const queue = container.querySelector('details ol');
    expect(queue?.textContent).toContain('Artista Uno');
    // Nessun link a profili esterni nella coda.
    expect(queue?.querySelector('a')).toBeNull();
    expect(queue?.querySelector('[class*="queueArtwork"] img')?.getAttribute('src')).toBe(
      firstTrack.artworkUrl,
    );
    expect(queue?.querySelectorAll('[class*="queueArtwork"] svg').length).toBeGreaterThan(0);

    const pause = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Metti in pausa Primo brano"]',
    );
    if (!pause) throw new Error('Controllo pausa non trovato.');
    await act(async () => {
      pause.click();
    });
    expect(container.querySelector('audio')?.getAttribute('src')).toContain(
      '/api/music/jamendo/101/stream',
    );
    const resume = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Riproduci Primo brano"]',
    );
    if (!resume) throw new Error('Controllo riproduzione non trovato.');
    await act(async () => {
      resume.click();
      await flush();
    });
    expect(HTMLMediaElement.prototype.play).toHaveBeenCalledTimes(2);

    const next = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Brano successivo"]',
    );
    if (!next) throw new Error('Controllo successivo non trovato.');
    await act(async () => {
      next.click();
      await flush();
    });
    expect(container.textContent).toContain('Secondo brano');
    expect(container.querySelector('audio')?.getAttribute('src')).toContain(
      '/api/music/jamendo/102/stream',
    );

    const previous = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Brano precedente"]',
    );
    if (!previous) throw new Error('Controllo precedente non trovato.');
    await act(async () => {
      previous.click();
      await flush();
    });
    expect(container.querySelector('audio')?.getAttribute('src')).toContain(
      '/api/music/jamendo/101/stream',
    );
    // Nessuna verifica dei diritti per brano (GET …/playback): non esiste più una fonte che la usa.
    expect(mocks.apiFetch).not.toHaveBeenCalledWith(
      expect.stringContaining('/playback'),
      expect.anything(),
    );

    let currentTime = 0;
    const audio = container.querySelector('audio');
    if (!audio) throw new Error('Player audio non trovato.');
    Object.defineProperty(audio, 'duration', { configurable: true, value: 80 });
    Object.defineProperty(audio, 'currentTime', {
      configurable: true,
      get: () => currentTime,
      set: (value: number) => {
        currentTime = value;
      },
    });
    const seek = container.querySelector<HTMLInputElement>('input[type="range"]');
    if (!seek) throw new Error('Controllo di avanzamento non trovato.');
    expect(seek.getAttribute('aria-label')).toBe('Avanzamento brano');
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(seek, '31');
      seek.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(audio.currentTime).toBe(31);
  });

  it('non accetta un percorso diverso dallo stream del brano', async () => {
    const container = await mount();
    await act(async () => {
      probeButton(container, 'Prova percorso diverso').click();
    });
    expect(mocks.apiFetch).not.toHaveBeenCalled();
    expect(fetchedPaths()).toEqual([]);
    expect(container.querySelector('audio')?.getAttribute('src')).toBeNull();
  });

  it('un brano di una fonte rimossa non parte: messaggio in italiano, nessuna richiesta, nessun audio', async () => {
    const container = await mount();
    for (const label of ['Avvia brano rimosso', 'Avvia brano d’album rimosso']) {
      await act(async () => {
        probeButton(container, label).click();
        await Promise.resolve();
      });
      expect(container.querySelector('[data-testid="error"]')?.textContent, label).toBe(
        'Questo brano non è più disponibile su Solco.',
      );
      for (const audio of container.querySelectorAll('audio')) {
        expect(audio.getAttribute('src'), label).toBeNull();
      }
    }
    // Né permesso, né verifica, né stream: la fonte rimossa non viene mai contattata.
    expect(mocks.apiFetch).not.toHaveBeenCalled();
    expect(fetchedPaths()).toEqual([]);
    expect(HTMLMediaElement.prototype.play).not.toHaveBeenCalled();
    expect(container.querySelector('aside[aria-label="Player musicale Solco"]')).toBeNull();
  });

  it('una coda con brani di una fonte rimossa li lascia fuori e suona gli altri', async () => {
    const container = await mount();
    await act(async () => {
      probeButton(container, 'Avvia coda mista').click();
      await Promise.resolve();
    });
    expect(container.querySelector('[data-testid="queue"]')?.textContent).toBe(
      'jamendo:101,jamendo:102',
    );
    expect(container.textContent).toContain('Coda · 2 brani');
    expect(container.querySelector('audio')?.getAttribute('src')).toContain(
      '/api/music/jamendo/101/stream',
    );
    for (const [url] of [...fetchMock.mock.calls, ...mocks.apiFetch.mock.calls]) {
      expect(String(url)).not.toMatch(/audius|albums/);
    }
  });

  it('il mini player non ha più il pulsante Autoplay continuo', async () => {
    const container = await mount();
    await act(async () => {
      probeButton(container, 'Avvia coda').click();
      await Promise.resolve();
    });
    const mini = container.querySelector('aside[aria-label="Player musicale Solco"]');
    if (!mini) throw new Error('Mini player non trovato.');
    expect(mini.querySelector('button[aria-label^="Autoplay continuo"]')).toBeNull();
    expect(container.textContent).not.toContain('Autoplay continuo');
  });
});
