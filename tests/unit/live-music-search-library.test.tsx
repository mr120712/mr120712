// @polsia:user-owned — ricerca veloce della Home: il gruppo «Dalla tua Libreria», l'unica fonte dei
// suggerimenti. Solo chi ha fatto l'accesso fa la richiesta PRIVATA (/api/music/library/search),
// dopo il debounce; una risposta vecchia viene ignorata (e la richiesta annullata), un errore
// nasconde il gruppo, il gruppo resta a schermo finché non arriva la risposta nuova. Le raccolte
// aprono la Libreria con il link diretto e i brani suonano con lo STESSO avvio della Libreria;
// tastiera (frecce, Invio, Esc, voce evidenziata seguita per id) e conteggi per i lettori di
// schermo coprono tutte le voci. Un prefisso già senza risultati non richiede di nuovo la Libreria.
// Nessuna richiesta, mai, alla fonte rimossa (/api/music/search?source=audius).
// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ZodType } from 'zod';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mocks = vi.hoisted(() => ({
  apiFetch: vi.fn(),
  push: vi.fn(),
  playTrack: vi.fn(),
  togglePlayback: vi.fn(),
  currentTrack: null as { qualifiedId: string } | null,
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
    status: 'idle',
    playTrack: mocks.playTrack,
    togglePlayback: mocks.togglePlayback,
  }),
  trackStreamPath: (track: { qualifiedId: string }) => `/stream/${track.qualifiedId}`,
}));
vi.mock('@/components/custom/music/library-context', () => ({
  useLibrary: () => ({ signedIn: mocks.signedIn }),
}));

import { collectionQueue } from '@/components/custom/music/collection-tracks';
import { LiveMusicSearch, libraryKnownEmpty } from '@/components/custom/music/live-music-search';
import type { LibrarySearchResponse, LibrarySearchTrack } from '@/lib/contracts/library-search';
import { LibrarySearchResponseSchema } from '@/lib/contracts/library-search';

/** Id di un brano importato (32 caratteri esadecimali). */
const songId = (n: number) => String(n).repeat(32).slice(0, 32);

/** Un brano importato salvato in una playlist: parte (lo si cerca su YouTube all'ascolto). */
function savedTrack(n: number, overrides: Partial<LibrarySearchTrack> = {}): LibrarySearchTrack {
  return {
    id: `item-${n}`,
    source: 'song',
    sourceId: songId(n),
    title: `Notte salvata ${n}`,
    creatorName: `Autore ${n}`,
    artworkUrl: null,
    sourceUrl: null,
    artistUrl: null,
    durationSeconds: 200,
    collectionId: 'pl-2',
    collectionName: 'Notte in città',
    collectionKind: 'playlist',
    otherCollectionCount: 0,
    ...overrides,
  };
}

const covers = [1, 2, 3, 4].map((index) => `https://covers.example/images/cover-${index}.jpg`);

/**
 * 3 raccolte (il menù ne mostra 2) e 5 brani: il primo è di una fonte rimossa (resta nella
 * Libreria ma non parte, quindi non diventa un suggerimento).
 */
const library: LibrarySearchResponse = {
  query: 'notte',
  collections: [
    {
      id: 'pl-2',
      name: 'Notte in città',
      kind: 'playlist',
      description: null,
      itemCount: 12,
      covers,
    },
    {
      id: 'fav-1',
      name: 'I miei cuori',
      kind: 'favorites',
      description: null,
      itemCount: 1,
      covers,
    },
    { id: 'pl-9', name: 'Notte terza', kind: 'playlist', description: null, itemCount: 3, covers },
  ],
  tracks: [
    savedTrack(1, { source: 'audius', sourceId: 'trk-old', title: 'Notte rimossa' }),
    savedTrack(2),
    savedTrack(3, {
      collectionId: 'fav-1',
      collectionName: 'I miei cuori',
      collectionKind: 'favorites',
    }),
    savedTrack(4),
    savedTrack(5, { title: 'Notte quinta' }),
  ],
};

type Handler = (url: string, init?: RequestInit) => unknown;

/** La risposta della Libreria passa dallo schema che chiede il client: fixture fedeli al contratto. */
function serve(handler: Handler) {
  mocks.apiFetch.mockImplementation(
    async (url: string, init?: RequestInit & { schema?: ZodType<unknown> }) => {
      const value = await handler(url, init);
      return url.startsWith('/api/music/library/search') && init?.schema
        ? init.schema.parse(value)
        : value;
    },
  );
}

function defaultHandler(url: string) {
  if (url.startsWith('/api/music/library/search')) return library;
  throw new Error(`richiesta inattesa: ${url}`);
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((onResolve, onReject) => {
    resolve = onResolve;
    reject = onReject;
  });
  return { promise, resolve, reject };
}

const roots: Array<ReturnType<typeof createRoot>> = [];
let container: HTMLDivElement;

function render() {
  container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  roots.push(root);
  act(() => root.render(<LiveMusicSearch />));
  return { container, root };
}

function input() {
  return container.querySelector('input') as HTMLInputElement;
}

function type(value: string) {
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set;
  setter?.call(input(), value);
  act(() => {
    input().dispatchEvent(new Event('input', { bubbles: true }));
  });
}

function key(name: string) {
  act(() => {
    input().dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true }));
  });
}

async function settle() {
  await act(async () => {
    for (let index = 0; index < 6; index += 1) await Promise.resolve();
  });
}

/** Fa scattare il debounce (250 ms) e lascia risolvere le richieste. */
async function flush() {
  await act(async () => {
    vi.advanceTimersByTime(300);
  });
  await settle();
}

function libraryCalls() {
  return mocks.apiFetch.mock.calls.filter(([url]) =>
    String(url).startsWith('/api/music/library/search'),
  );
}

/** Ogni richiesta che non è quella privata della Libreria (non deve essercene nessuna). */
function otherCalls() {
  return mocks.apiFetch.mock.calls
    .map(([url]) => String(url))
    .filter((url) => !url.startsWith('/api/music/library/search'));
}

function options() {
  return [...container.querySelectorAll<HTMLElement>('[role="listbox"] [role="option"]')];
}

function group(label: string) {
  return [...container.querySelectorAll<HTMLElement>('[role="group"]')].find((element) => {
    const labelId = element.getAttribute('aria-labelledby') ?? '';
    return document.getElementById(labelId)?.textContent === label;
  });
}

function status() {
  return container.querySelector('output')?.textContent ?? '';
}

function seeAllButton() {
  return [...container.querySelectorAll('button')].find(
    (button) =>
      button.textContent?.startsWith('Vedi tutti') || button.textContent?.startsWith('Cerca “'),
  ) as HTMLButtonElement | undefined;
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.currentTrack = null;
  mocks.signedIn = true;
  serve(defaultHandler);
  vi.useFakeTimers();
});

afterEach(() => {
  // In nessun test parte una richiesta diversa da quella della Libreria.
  expect(otherCalls()).toEqual([]);
  for (const root of roots.splice(0)) act(() => root.unmount());
  container?.remove();
  vi.useRealTimers();
});

describe('LiveMusicSearch: «Dalla tua Libreria»', () => {
  it('senza accesso nessuna richiesta e nessun gruppo: resta l’azione che apre la ricerca completa', async () => {
    mocks.signedIn = false;
    render();
    type('notte');
    await flush();

    expect(mocks.apiFetch).not.toHaveBeenCalled();
    expect(container.textContent).not.toContain('Dalla tua Libreria');
    expect(container.textContent).not.toMatch(/audius/i);
    expect(container.querySelector('[role="group"]')).toBeNull();
    expect(options()).toEqual([]);
    expect(status()).toBe('Nessun suggerimento. Premi Invio per la ricerca completa.');
    const seeAll = seeAllButton();
    expect(seeAll?.textContent).toBe('Cerca “notte” su Solco');
    act(() => {
      seeAll?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    });
    expect(mocks.push).toHaveBeenCalledWith('/search?q=notte');
  });

  it('con l’accesso una sola richiesta, privata e mai in cache, dopo il debounce', async () => {
    const mine = deferred<unknown>();
    serve(() => mine.promise);
    render();
    type('notte');

    // Prima del debounce nessuna richiesta.
    await act(async () => {
      vi.advanceTimersByTime(200);
    });
    expect(mocks.apiFetch).not.toHaveBeenCalled();

    await act(async () => {
      vi.advanceTimersByTime(100);
    });
    expect(mocks.apiFetch).toHaveBeenCalledTimes(1);
    expect(libraryCalls().map(([url]) => url)).toEqual(['/api/music/library/search?q=notte']);
    const [, libraryInit] = libraryCalls()[0] ?? [];
    expect(libraryInit.signal).toBeInstanceOf(AbortSignal);
    expect(libraryInit.cache).toBe('no-store');
    expect(libraryInit.schema).toBe(LibrarySearchResponseSchema);
    // In volo: lo spinner al posto della lente.
    expect(container.querySelector('.lucide-search')).toBeNull();

    await act(async () => mine.resolve(library));
    await settle();
    expect(group('Dalla tua Libreria')).toBeTruthy();
    expect(input().getAttribute('aria-expanded')).toBe('true');
    expect(container.querySelector('.lucide-search')).toBeTruthy();
  });

  it('mostra al massimo 2 raccolte e 3 brani che possono partire', async () => {
    render();
    type('notte');
    await flush();

    const libraryGroup = group('Dalla tua Libreria') as HTMLElement;
    expect(libraryGroup).toBeTruthy();
    // Un solo gruppo: nessun altro elenco di suggerimenti.
    expect(container.querySelectorAll('[role="group"]')).toHaveLength(1);

    const collections = libraryGroup.querySelectorAll<HTMLElement>('[data-kind="collection"]');
    expect([...collections].map((option) => option.textContent)).toEqual([
      'Notte in cittàPlaylist · 12 brani',
      'I miei cuoriPreferiti · 1 brano',
    ]);
    // Copertina a mosaico della Libreria (4 copertine diverse → griglia 2×2).
    expect(collections[0]?.querySelector('[data-layout="grid"]')).toBeTruthy();
    expect(container.textContent).not.toContain('Notte terza');

    const tracks = libraryGroup.querySelectorAll<HTMLElement>('[data-kind="library-track"]');
    expect([...tracks].map((option) => option.textContent)).toEqual([
      'N2Notte salvata 2Autore 2 · in Notte in città',
      'N3Notte salvata 3Autore 3 · in I miei cuori',
      'N4Notte salvata 4Autore 4 · in Notte in città',
    ]);
    // Il brano di una fonte rimossa non diventa una voce che non fa nulla.
    expect(container.textContent).not.toContain('Notte rimossa');
    expect(container.textContent).not.toContain('Notte quinta');
    expect(options()).toHaveLength(5);

    expect(status()).toBe(
      '5 risultati dalla tua Libreria. Usa le frecce su e giù per sceglierne uno.',
    );
    // «Vedi tutti» resta in fondo e porta alla ricerca completa (con la sezione della Libreria).
    const seeAll = seeAllButton();
    expect(seeAll?.textContent).toBe('Vedi tutti i risultati per “notte”');
    act(() => {
      seeAll?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    });
    expect(mocks.push).toHaveBeenCalledWith('/search?q=notte');
  });

  it('una raccolta apre la Libreria con il link diretto, un brano suona come nella Libreria', async () => {
    render();
    type('notte');
    await flush();

    const collection = container.querySelector('[data-kind="collection"]') as HTMLElement;
    act(() => {
      collection.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    });
    expect(mocks.push).toHaveBeenCalledWith('/library?playlist=pl-2');
    expect(container.querySelector('[role="listbox"]')).toBeNull();

    // Riapre il menù e sceglie il secondo brano salvato.
    act(() => {
      input().dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    });
    const track = container.querySelectorAll<HTMLElement>('[data-kind="library-track"]')[1];
    expect(track).toBeTruthy();
    act(() => {
      track?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    });
    expect(mocks.playTrack).toHaveBeenCalledTimes(1);
    const [played, path, queue] = mocks.playTrack.mock.calls[0] ?? [];
    expect(played.qualifiedId).toBe(`song:${songId(3)}`);
    expect(path).toBe(`/stream/song:${songId(3)}`);
    // Stessa conversione e stessa coda della Libreria: i brani mostrati, nell'ordine mostrato.
    expect(queue).toEqual(collectionQueue(library.tracks.slice(1, 4)));
  });

  it('sul brano già in riproduzione mette in pausa o riprende, come nella Libreria', async () => {
    mocks.currentTrack = { qualifiedId: `song:${songId(2)}` };
    render();
    type('notte');
    await flush();

    const track = container.querySelector('[data-kind="library-track"]') as HTMLElement;
    act(() => {
      track.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    });
    expect(mocks.togglePlayback).toHaveBeenCalledTimes(1);
    expect(mocks.playTrack).not.toHaveBeenCalled();
  });

  it('ignora le risposte vecchie, annulla la richiesta precedente e non fa sfarfallare il gruppo', async () => {
    const rounds = new Map(
      ['notte', 'notturno', 'notturna'].map((term) => [term, deferred<unknown>()]),
    );
    serve((url) => {
      const term = new URL(url, 'https://solco.test').searchParams.get('q') ?? '';
      const round = rounds.get(term);
      if (!round) throw new Error(`ricerca inattesa: ${term}`);
      return round.promise;
    });
    const round = (term: string) => rounds.get(term) as NonNullable<ReturnType<typeof rounds.get>>;
    render();

    type('notte');
    await act(async () => {
      vi.advanceTimersByTime(300);
    });
    await act(async () => round('notte').resolve(library));
    await settle();
    expect(group('Dalla tua Libreria')).toBeTruthy();

    // Seconda ricerca: finché la risposta nuova non arriva, il gruppo già a schermo resta.
    type('notturno');
    expect(group('Dalla tua Libreria')).toBeTruthy();
    await act(async () => {
      vi.advanceTimersByTime(300);
    });
    expect(group('Dalla tua Libreria')).toBeTruthy();
    expect(container.textContent).toContain('Notte in città');

    // Terza ricerca mentre la seconda è ancora in volo: la richiesta privata precedente è annullata.
    type('notturna');
    await act(async () => {
      vi.advanceTimersByTime(300);
    });
    expect(libraryCalls().map(([url]) => url)).toEqual([
      '/api/music/library/search?q=notte',
      '/api/music/library/search?q=notturno',
      '/api/music/library/search?q=notturna',
    ]);
    const signals = libraryCalls().map(([, init]) => init.signal as AbortSignal);
    expect(signals.map((signal) => signal.aborted)).toEqual([false, true, false]);
    expect(group('Dalla tua Libreria')).toBeTruthy();
    // Spinner acceso finché la richiesta della ricerca attuale è in volo.
    expect(container.querySelector('.lucide-search')).toBeNull();

    // La risposta nuova sostituisce il gruppo…
    const fresh: LibrarySearchResponse = {
      query: 'notturna',
      collections: [
        {
          id: 'pl-7',
          name: 'Notturna',
          kind: 'playlist',
          description: null,
          itemCount: 2,
          covers: [],
        },
      ],
      tracks: [],
    };
    await act(async () => round('notturna').resolve(fresh));
    await settle();
    // …e quella vecchia, arrivata dopo, viene ignorata.
    await act(async () => round('notturno').resolve(library));
    await settle();

    expect(options().map((option) => option.textContent)).toEqual(['NNotturnaPlaylist · 2 brani']);
    expect(container.textContent).not.toContain('Notte in città');
    // La risposta è arrivata: niente spinner rimasto acceso.
    expect(container.querySelector('.lucide-search')).toBeTruthy();
  });

  it('un errore della Libreria (401/429) nasconde il gruppo in silenzio', async () => {
    serve(() => {
      throw new Error('apiFetch /api/music/library/search failed (429)');
    });
    render();
    type('notte');
    await flush();

    expect(libraryCalls()).toHaveLength(1);
    expect(container.textContent).not.toContain('Dalla tua Libreria');
    expect(options()).toEqual([]);
    expect(status()).toBe('Nessun suggerimento. Premi Invio per la ricerca completa.');
    expect(container.querySelector('.lucide-search')).toBeTruthy();
  });

  it('un errore dopo una risposta riuscita toglie il gruppo vecchio', async () => {
    let failLibrary = false;
    serve(() => {
      if (failLibrary) throw new Error('apiFetch /api/music/library/search failed (401)');
      return library;
    });
    render();
    type('notte');
    await flush();
    expect(group('Dalla tua Libreria')).toBeTruthy();

    failLibrary = true;
    type('notti');
    await flush();
    expect(group('Dalla tua Libreria')).toBeUndefined();
    expect(options()).toEqual([]);
  });

  it('le frecce percorrono le voci nell’ordine visivo (aria-activedescendant)', async () => {
    render();
    type('notte');
    await flush();

    const ids = options().map((option) => option.id);
    expect(options().map((option) => option.dataset.kind)).toEqual([
      'collection',
      'collection',
      'library-track',
      'library-track',
      'library-track',
    ]);
    // Il combobox controlla il listbox; le voci non entrano nel giro del Tab.
    const listbox = container.querySelector('[role="listbox"]') as HTMLElement;
    expect(input().getAttribute('aria-controls')).toBe(listbox.id);
    expect(options().every((option) => option.tabIndex === -1)).toBe(true);

    const visited: string[] = [];
    for (let step = 0; step < ids.length; step += 1) {
      key('ArrowDown');
      visited.push(input().getAttribute('aria-activedescendant') ?? '');
    }
    expect(visited).toEqual(ids);
    const selected = options().filter((option) => option.getAttribute('aria-selected') === 'true');
    expect(selected.map((option) => option.id)).toEqual([ids[ids.length - 1]]);

    // Dall'ultima voce si torna alla prima, e con la freccia su di nuovo all'ultima.
    key('ArrowDown');
    expect(input().getAttribute('aria-activedescendant')).toBe(ids[0]);
    key('ArrowUp');
    expect(input().getAttribute('aria-activedescendant')).toBe(ids[ids.length - 1]);
  });

  it('da tastiera la voce evidenziata scorre in vista, col mouse no', async () => {
    const scrollIntoView = vi.fn();
    Object.defineProperty(Element.prototype, 'scrollIntoView', {
      configurable: true,
      value: scrollIntoView,
    });
    try {
      render();
      type('notte');
      await flush();

      const last = options().at(-1) as HTMLElement;
      act(() => {
        last.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
      });
      expect(input().getAttribute('aria-activedescendant')).toBe(last.id);
      expect(scrollIntoView).not.toHaveBeenCalled();

      key('ArrowDown');
      expect(scrollIntoView).toHaveBeenCalledWith({ block: 'nearest' });
      expect(scrollIntoView.mock.contexts.at(-1)).toBe(options()[0]);
    } finally {
      Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
    }
  });

  it('Invio su una raccolta apre la Libreria', async () => {
    render();
    type('notte');
    await flush();

    key('ArrowDown');
    key('ArrowDown');
    key('Enter');
    expect(mocks.push).toHaveBeenCalledWith('/library?playlist=fav-1');
    expect(mocks.push).toHaveBeenCalledTimes(1);
    expect(mocks.playTrack).not.toHaveBeenCalled();
    expect(input().getAttribute('aria-expanded')).toBe('false');
  });

  it('Invio su un brano salvato lo riproduce dalla Libreria', async () => {
    render();
    type('notte');
    await flush();

    for (let step = 0; step < 3; step += 1) key('ArrowDown');
    key('Enter');
    expect(mocks.playTrack).toHaveBeenCalledTimes(1);
    expect(mocks.playTrack.mock.calls[0]?.[0].qualifiedId).toBe(`song:${songId(2)}`);
    expect(mocks.push).not.toHaveBeenCalled();
  });

  it('Invio senza voce evidenziata apre la ricerca completa', async () => {
    render();
    type('notte');
    await flush();

    key('Enter');
    act(() => {
      container
        .querySelector('form')
        ?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    expect(mocks.push).toHaveBeenCalledWith('/search?q=notte');
    expect(mocks.playTrack).not.toHaveBeenCalled();
  });

  it('Esc chiude il menù', async () => {
    render();
    type('notte');
    await flush();
    expect(container.querySelector('[role="listbox"]')).toBeTruthy();

    key('ArrowDown');
    key('Escape');
    expect(container.querySelector('[role="listbox"]')).toBeNull();
    expect(input().hasAttribute('aria-activedescendant')).toBe(false);
  });

  it('svuotando il campo il gruppo sparisce e una risposta in volo viene annullata', async () => {
    const mine = deferred<unknown>();
    serve(() => mine.promise);
    render();
    type('notte');
    await act(async () => {
      vi.advanceTimersByTime(300);
    });
    const signal = libraryCalls()[0]?.[1].signal as AbortSignal;
    expect(signal.aborted).toBe(false);

    type('n');
    expect(signal.aborted).toBe(true);
    await act(async () => mine.resolve(library));
    await settle();
    expect(container.textContent).not.toContain('Dalla tua Libreria');
    expect(container.querySelector('[role="listbox"]')).toBeNull();
  });

  it('uscendo dall’account il gruppo della Libreria sparisce, con la voce evidenziata', async () => {
    const { root } = render();
    type('notte');
    await flush();
    key('ArrowDown');
    expect(input().getAttribute('aria-activedescendant')).toMatch(/-col-pl-2$/);

    mocks.signedIn = false;
    act(() => root.render(<LiveMusicSearch />));
    expect(group('Dalla tua Libreria')).toBeUndefined();
    expect(options()).toEqual([]);
    expect(input().hasAttribute('aria-activedescendant')).toBe(false);
    key('Enter');
    expect(mocks.playTrack).not.toHaveBeenCalled();

    // Una nuova ricerca, senza sessione, non chiede più nulla.
    const before = mocks.apiFetch.mock.calls.length;
    type('notti');
    await flush();
    expect(mocks.apiFetch.mock.calls.length).toBe(before);
  });

  it('una voce che sparisce con la risposta nuova non resta evidenziata', async () => {
    let answer: LibrarySearchResponse = library;
    serve(() => answer);
    render();
    type('notte');
    await flush();
    key('ArrowDown');
    expect(input().getAttribute('aria-activedescendant')).toMatch(/-col-pl-2$/);

    answer = { query: 'notti', collections: [library.collections[1] as never], tracks: [] };
    type('notti');
    await flush();
    expect(options().map((option) => option.textContent)).toEqual([
      'I miei cuoriPreferiti · 1 brano',
    ]);
    expect(input().hasAttribute('aria-activedescendant')).toBe(false);
  });

  describe('un prefisso già senza risultati non richiede di nuovo la Libreria', () => {
    it('libraryKnownEmpty: solo estensioni di un termine vuoto, mai con il separatore', () => {
      expect(libraryKnownEmpty('notturno', 'nott')).toBe(true);
      expect(libraryKnownEmpty('nott', 'nott')).toBe(true);
      expect(libraryKnownEmpty('not', 'nott')).toBe(false);
      expect(libraryKnownEmpty('nott', null)).toBe(false);
      // «Artista - Titolo» si confronta anche senza separatore: «artista -» vuoto non dice nulla.
      expect(libraryKnownEmpty('artista - titolo', 'artista -')).toBe(false);
      expect(libraryKnownEmpty('artista – titolo', 'artista –')).toBe(false);
    });

    it('niente richiesta per le estensioni, di nuovo per un termine diverso o dopo aver svuotato', async () => {
      serve((url) => {
        const q = new URL(url, 'https://solco.test').searchParams.get('q') ?? '';
        return q === 'xy' ? library : { query: q, collections: [], tracks: [] };
      });
      const libraryTerms = () =>
        libraryCalls().map(([url]) =>
          new URL(String(url), 'https://solco.test').searchParams.get('q'),
        );
      render();

      type('xyz');
      await flush();
      expect(libraryTerms()).toEqual(['xyz']);

      // «xyzw» contiene «xyz»: la Libreria non può avere risultati, nessuna richiesta.
      type('xyzw');
      await flush();
      expect(libraryTerms()).toEqual(['xyz']);
      expect(options()).toEqual([]);

      // Un termine che non è un'estensione si richiede (e qui ha risultati).
      type('xy');
      await flush();
      expect(libraryTerms()).toEqual(['xyz', 'xy']);
      expect(group('Dalla tua Libreria')).toBeTruthy();

      // Di nuovo un'estensione di «xyz»: niente richiesta e il gruppo di «xy» sparisce.
      type('xyzw');
      await flush();
      expect(libraryTerms()).toEqual(['xyz', 'xy']);
      expect(group('Dalla tua Libreria')).toBeUndefined();

      // Svuotando il campo si ricomincia da capo.
      type('x');
      type('xyzw');
      await flush();
      expect(libraryTerms()).toEqual(['xyz', 'xy', 'xyzw']);
    });

    it('un prefisso con risultati o con errore non salta la richiesta', async () => {
      let fail = true;
      serve(() => {
        if (fail) throw new Error('apiFetch /api/music/library/search failed (429)');
        return library;
      });
      render();
      type('notte');
      await flush();
      fail = false;
      type('notte c');
      await flush();
      type('notte ci');
      await flush();
      expect(libraryCalls()).toHaveLength(3);
      expect(group('Dalla tua Libreria')).toBeTruthy();
    });
  });
});
