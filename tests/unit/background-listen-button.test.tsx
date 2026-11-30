// @polsia:user-owned
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  playTrack: vi.fn(),
  replaceCurrentTrack: vi.fn(),
  primeAudio: vi.fn(),
  current: 'youtube:abcdefghijk' as string | null,
  toast: vi.fn(),
  success: vi.fn(),
}));
vi.mock('sonner', () => ({ toast: Object.assign(mocks.toast, { success: mocks.success }) }));
vi.mock('@/components/custom/music/music-player', () => ({
  useMusicPlayer: () => ({
    playTrack: mocks.playTrack,
    primeAudio: mocks.primeAudio,
    isCurrentTrack: (id: string) => mocks.current === id,
    replaceCurrentTrack: mocks.replaceCurrentTrack,
  }),
  trackStreamPath: (track: { qualifiedId: string }) =>
    `/api/music/jamendo/${track.qualifiedId.split(':')[1]}/stream`,
}));

const video = { videoId: 'abcdefghijk', title: 'Artista Uno - Notte Chiara', channelTitle: 'X' };
// Brano Jamendo di prova: la seconda fonte, dopo il catalogo Solco.
const jamendoTrack = {
  id: '4242',
  title: 'Notte Chiara',
  artistName: 'Artista Uno',
  albumName: null,
  artworkUrl: null,
  durationSeconds: 200,
  pageUrl: 'https://www.jamendo.com/track/4242',
  licenseUrl: null,
};

// Brani di prova (non brani reali): servono solo a verificare la scelta della fonte.
const featuredTrack = {
  id: 'evidenza/Artista Uno - Notte Chiara.mp3',
  title: 'Notte Chiara',
  artist: 'Artista Uno',
  streamUrl: 'https://store.public.blob.vercel-storage.com/evidenza/notte-chiara.mp3',
  durationSeconds: 200,
  artworkUrl: null,
};
/** Risposte delle due fonti: catalogo Solco (anche per il controllo ?q=test) e Jamendo. */
function respond(url: string, featured: unknown[], jamendo: unknown[] = []) {
  if (url.includes('/api/music/jamendo')) {
    // Il controllo di disponibilità (?q=test) dice solo se Jamendo è configurato.
    return jamendo.length
      ? { outcome: 'results', tracks: url.endsWith('?q=test') ? [] : jamendo }
      : { outcome: 'not_configured', tracks: [] };
  }
  return {
    featured: { status: featured.length ? 'results' : 'empty', tracks: featured, configured: true },
  };
}

/** Vero per la ricerca del brano nel catalogo Solco (non per il controllo ?q=test). */
function isSongSearch(url: string) {
  return url.includes('/api/music/background-sources') && !url.endsWith('?q=test');
}

const roots: ReturnType<typeof createRoot>[] = [];

async function mount(featured: unknown[], searchFails = false, jamendo: unknown[] = []) {
  vi.resetModules();
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      if (searchFails && isSongSearch(String(url))) throw new TypeError('Failed to fetch');
      return new Response(JSON.stringify(respond(String(url), featured, jamendo)));
    }),
  );
  const { BackgroundListenButton } = await import(
    '@/components/custom/music/background-listen-button'
  );
  const container = document.createElement('div');
  const root = createRoot(container);
  roots.push(root);
  await act(async () => root.render(<BackgroundListenButton video={video} />));
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  return container;
}

async function click(container: HTMLElement) {
  const button = container.querySelector('button');
  if (!button) throw new Error('pulsante mancante');
  await act(async () => {
    button.click();
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  mocks.playTrack.mockReset();
  mocks.replaceCurrentTrack.mockReset();
  mocks.current = 'youtube:abcdefghijk';
  mocks.toast.mockReset();
  mocks.success.mockReset();
});

afterEach(async () => {
  for (const root of roots.splice(0)) await act(async () => root.unmount());
  vi.unstubAllGlobals();
});

describe('pulsante Ascolta in background', () => {
  it('avvia lo stesso brano da Jamendo al posto del video, senza buttare la coda', async () => {
    const container = await mount([], false, [jamendoTrack]);
    await click(container);
    expect(mocks.replaceCurrentTrack).toHaveBeenCalledWith(
      expect.objectContaining({ qualifiedId: 'jamendo:4242', playbackMode: 'jamendo' }),
      '/api/music/jamendo/4242/stream',
    );
    expect(mocks.playTrack).not.toHaveBeenCalled();
  });

  it('non chiede mai nulla alla fonte rimossa: solo catalogo Solco e Jamendo', async () => {
    const container = await mount([featuredTrack], false, [jamendoTrack]);
    await click(container);
    const urls = (globalThis.fetch as ReturnType<typeof vi.fn>).mock.calls.map(([url]) =>
      String(url),
    );
    expect(urls.length).toBeGreaterThan(0);
    for (const url of urls) {
      expect(url).not.toMatch(/audius|source-status|\/api\/music\/search/);
    }
  });

  it('il catalogo in evidenza di Solco viene prima di Jamendo', async () => {
    const container = await mount([featuredTrack], false, [jamendoTrack]);
    await click(container);
    expect(mocks.replaceCurrentTrack).toHaveBeenCalledWith(
      expect.objectContaining({
        qualifiedId: `upload:${featuredTrack.id}`,
        playbackMode: 'upload',
      }),
      featuredTrack.streamUrl,
    );
  });

  it('un brano in evidenza con un altro artista non viene scambiato per quello del video', async () => {
    const container = await mount([{ ...featuredTrack, artist: 'Altro Nome' }]);
    await click(container);
    expect(mocks.replaceCurrentTrack).not.toHaveBeenCalled();
  });

  it('avvisa quando il brano non esiste in una versione ascoltabile in background', async () => {
    const container = await mount([]);
    await click(container);
    expect(mocks.playTrack).not.toHaveBeenCalled();
    expect(mocks.toast).toHaveBeenCalledWith(
      'Questo brano non è disponibile per l’ascolto in background.',
      expect.anything(),
    );
  });

  it('una ricerca fallita invita a riprovare, senza dire che il brano non esiste', async () => {
    const container = await mount([featuredTrack], true);
    await click(container);
    expect(mocks.playTrack).not.toHaveBeenCalled();
    expect(mocks.toast).toHaveBeenCalledTimes(1);
    expect(mocks.toast).toHaveBeenCalledWith(
      'Non riesco a cercare il brano adesso. Riprova tra poco.',
    );
  });

  it('se intanto il video è cambiato, non avvia nulla e non dice nulla', async () => {
    const container = await mount([featuredTrack]);
    mocks.current = 'youtube:zzzzzzzzzzz';
    await click(container);
    expect(mocks.playTrack).not.toHaveBeenCalled();
    expect(mocks.replaceCurrentTrack).not.toHaveBeenCalled();
    expect(mocks.toast).not.toHaveBeenCalled();
    expect(mocks.success).not.toHaveBeenCalled();
  });

  it('se la versione audio non parte, niente «In background»: lo dice e rimanda al player', async () => {
    mocks.replaceCurrentTrack.mockResolvedValue(false);
    const container = await mount([featuredTrack]);
    await click(container);
    expect(mocks.replaceCurrentTrack).toHaveBeenCalledTimes(1);
    expect(mocks.success).not.toHaveBeenCalled();
    expect(mocks.toast).toHaveBeenCalledWith(
      'Non riesco ad avviare la versione audio.',
      expect.anything(),
    );
  });

  it('se la versione audio parte, conferma l’ascolto in background', async () => {
    mocks.replaceCurrentTrack.mockResolvedValue(true);
    const container = await mount([featuredTrack]);
    await click(container);
    expect(mocks.success).toHaveBeenCalledWith('In background: Notte Chiara · In evidenza');
  });

  it('si mostra con il catalogo Solco O con Jamendo configurati; con nessuno dei due resta nascosto', async () => {
    const cases = [
      { featured: true, jamendo: false, shown: true },
      { featured: false, jamendo: true, shown: true },
      { featured: false, jamendo: false, shown: false },
    ];
    for (const { featured, jamendo, shown } of cases) {
      vi.resetModules();
      vi.stubGlobal(
        'fetch',
        vi.fn(async (url: string) =>
          String(url).includes('/api/music/jamendo')
            ? new Response(
                JSON.stringify({ outcome: jamendo ? 'no_results' : 'not_configured', tracks: [] }),
              )
            : new Response(
                JSON.stringify({
                  featured: { status: 'unavailable', tracks: [], configured: featured },
                }),
              ),
        ),
      );
      const { BackgroundListenButton } = await import(
        '@/components/custom/music/background-listen-button'
      );
      const container = document.createElement('div');
      const root = createRoot(container);
      roots.push(root);
      await act(async () => root.render(<BackgroundListenButton video={video} />));
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 0));
      });
      expect(
        container.querySelector('button') !== null,
        JSON.stringify({ featured, jamendo }),
      ).toBe(shown);
    }
  });

  it('un controllo fallito si ripete quando torna la rete, senza rimontare il pulsante', async () => {
    vi.resetModules();
    let failing = true;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (failing && String(url).includes('/api/music/background-sources')) {
          throw new TypeError('offline');
        }
        return new Response(JSON.stringify(respond(String(url), [featuredTrack])));
      }),
    );
    const { BackgroundListenButton } = await import(
      '@/components/custom/music/background-listen-button'
    );
    const container = document.createElement('div');
    const root = createRoot(container);
    roots.push(root);
    await act(async () => root.render(<BackgroundListenButton video={video} />));
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(container.querySelector('button')).toBeNull();

    failing = false;
    await act(async () => {
      window.dispatchEvent(new Event('online'));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(container.querySelector('button')).not.toBeNull();
  });

  it('un controllo dei cataloghi fallito non resta in memoria: il controllo successivo riprova', async () => {
    vi.resetModules();
    let failing = true;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (failing && String(url).includes('/api/music/background-sources')) {
          throw new TypeError('offline');
        }
        return new Response(JSON.stringify(respond(String(url), [featuredTrack])));
      }),
    );
    const { BackgroundListenButton } = await import(
      '@/components/custom/music/background-listen-button'
    );
    const first = document.createElement('div');
    const firstRoot = createRoot(first);
    roots.push(firstRoot);
    await act(async () => firstRoot.render(<BackgroundListenButton video={video} />));
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    // Disponibilità sconosciuta: il pulsante resta nascosto, ma non è "nessun catalogo".
    expect(first.querySelector('button')).toBeNull();

    failing = false;
    const second = document.createElement('div');
    const secondRoot = createRoot(second);
    roots.push(secondRoot);
    await act(async () => secondRoot.render(<BackgroundListenButton video={video} />));
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(second.querySelector('button')).not.toBeNull();
  });
});
