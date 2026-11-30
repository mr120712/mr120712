// @polsia:user-owned — passaggio senza silenzio: due elementi <audio> (attivo + riserva) nel
// player condiviso. La riserva serve solo ai file del dispositivo (provata in
// music-player-local.test.tsx): gli stream del server (Jamendo, podcast, brani in evidenza) e i
// video restano sul percorso a un solo elemento, che qui si verifica.
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  apiFetch: vi.fn(async (_path: string, _init?: unknown): Promise<unknown> => ({ allowed: true })),
  loadYouTubeIframeApi: vi.fn(),
}));
vi.mock('@/lib/api-client', () => ({ apiFetch: mocks.apiFetch }));
vi.mock('next/navigation', () => ({ usePathname: () => '/search' }));
vi.mock('@/components/custom/music/youtube-queue-player', () => ({
  loadYouTubeIframeApi: mocks.loadYouTubeIframeApi,
}));

import {
  MusicPlayerProvider,
  type MusicPlayerTrack,
  trackStreamPath,
  useMusicPlayer,
  useMusicPlayerElapsed,
} from '@/components/custom/music/music-player';

const trackA: MusicPlayerTrack = {
  qualifiedId: 'jamendo:101',
  title: 'Alba',
  artistName: 'Artista Uno',
  sourceLabel: 'Jamendo',
  sourceUrl: null,
  durationSeconds: 200,
  playbackMode: 'jamendo',
};
const trackB: MusicPlayerTrack = { ...trackA, qualifiedId: 'jamendo:102', title: 'Brezza' };
const trackC: MusicPlayerTrack = { ...trackA, qualifiedId: 'jamendo:103', title: 'Cielo' };
const episode1: MusicPlayerTrack = {
  qualifiedId: 'podcast:123~ep1',
  title: 'Episodio 1',
  artistName: 'Show',
  sourceLabel: 'Podcast',
  sourceUrl: null,
  durationSeconds: 200,
  playbackMode: 'podcast',
};
const episode2: MusicPlayerTrack = { ...episode1, qualifiedId: 'podcast:123~ep2', title: 'Ep 2' };
const video: MusicPlayerTrack = {
  qualifiedId: 'youtube:aaaaaaaaaaa',
  title: 'Video in coda',
  artistName: 'Canale',
  sourceLabel: 'YouTube',
  sourceUrl: 'https://www.youtube.com/watch?v=aaaaaaaaaaa',
  playbackMode: 'youtube',
};

const STREAM_A = '/api/music/jamendo/101/stream';
const STREAM_B = '/api/music/jamendo/102/stream';
const STREAM_C = '/api/music/jamendo/103/stream';

const queues: Record<string, MusicPlayerTrack[]> = {
  'Avvia brani': [trackA, trackB],
  'Avvia tre': [trackA, trackB, trackC],
  'Avvia poi podcast': [trackA, episode1],
  'Avvia poi video': [trackA, video],
  'Avvia podcast': [episode1, episode2],
};

function Probe() {
  const player = useMusicPlayer();
  const elapsed = useMusicPlayerElapsed();
  return (
    <>
      {Object.entries(queues).map(([label, queue]) => {
        const first = queue[0] as MusicPlayerTrack;
        return (
          <button
            key={label}
            type="button"
            onClick={() => void player.playTrack(first, trackStreamPath(first) ?? '', queue)}
          >
            {label}
          </button>
        );
      })}
      <output data-testid="status">{player.status}</output>
      <output data-testid="elapsed">{Math.floor(elapsed)}</output>
    </>
  );
}

type Handler = ((details: MediaSessionActionDetails) => void) | null;
type MediaState = {
  currentTime: number;
  duration: number;
  paused: boolean;
  ended: boolean;
  playbackRate: number;
  readyState: number;
  error: MediaError | null;
};

const roots: Array<ReturnType<typeof createRoot>> = [];
const states = new WeakMap<HTMLMediaElement, MediaState>();
let access = { premium: false, signedIn: true, playsUsed: 3, playsLimit: 40 };
let playsResponse: () => Promise<Response>;
let fetchMock: ReturnType<typeof vi.fn>;
let handlers: Map<string, Handler>;
let session: {
  metadata: { title?: string } | null;
  playbackState: MediaSessionPlaybackState;
  setActionHandler: ReturnType<typeof vi.fn>;
  setPositionState: ReturnType<typeof vi.fn>;
};
let audioSession: { type: string };

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status });
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

function fakeMedia(audio: HTMLAudioElement): MediaState {
  const state: MediaState = {
    currentTime: 0,
    duration: Number.NaN,
    paused: true,
    ended: false,
    playbackRate: 1,
    readyState: 0,
    error: null,
  };
  for (const key of Object.keys(state) as Array<keyof MediaState>) {
    Object.defineProperty(audio, key, {
      configurable: true,
      get: () => state[key],
      set: (value: never) => {
        state[key] = value;
      },
    });
  }
  states.set(audio, state);
  return state;
}

const play = () => vi.mocked(HTMLMediaElement.prototype.play);
const load = () => vi.mocked(HTMLMediaElement.prototype.load);

function button(container: HTMLElement, label: string) {
  const found = [...container.querySelectorAll<HTMLButtonElement>('button')].find(
    (item) => item.textContent?.trim() === label || item.getAttribute('aria-label') === label,
  );
  if (!found) throw new Error(`Pulsante ${label} non trovato.`);
  return found;
}

async function mountPlayer() {
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);
  await act(async () =>
    root.render(
      <MusicPlayerProvider>
        <Probe />
      </MusicPlayerProvider>,
    ),
  );
  await act(flush);
  const decks = [...container.querySelectorAll('audio')];
  expect(decks).toHaveLength(2);
  const [first, second] = decks as [HTMLAudioElement, HTMLAudioElement];
  return { container, first, second, a: fakeMedia(first), b: fakeMedia(second) };
}

async function start(container: HTMLElement, label: string) {
  await act(async () => {
    button(container, label).click();
    await flush();
  });
}

async function fire(audio: HTMLAudioElement, type: string) {
  await act(async () => {
    audio.dispatchEvent(new Event(type));
    await flush();
  });
}

/** `left` seconds before the end of the active deck: the next item is prepared (and preloaded). */
async function nearEnd(audio: HTMLAudioElement, state: MediaState, left = 15, duration = 200) {
  state.duration = duration;
  state.currentTime = duration - left;
  state.paused = false;
  await fire(audio, 'timeupdate');
  await act(flush);
}

/** HTML order at the end of a resource: 'pause' then 'ended', in one task. */
function endTrack(audio: HTMLAudioElement, state: MediaState) {
  state.currentTime = state.duration;
  state.paused = true;
  state.ended = true;
  audio.dispatchEvent(new Event('pause'));
  audio.dispatchEvent(new Event('ended'));
}

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  access = { premium: false, signedIn: true, playsUsed: 3, playsLimit: 40 };
  playsResponse = async () => json({ allowed: true, used: 4, limit: 40 });
  fetchMock = vi.fn(async (url: string) => {
    const path = String(url);
    if (path.startsWith('/api/music/access')) return json(access);
    if (path.startsWith('/api/music/plays')) return playsResponse();
    if (path.startsWith('/api/rewards')) return json({ counted: true });
    return json({});
  });
  vi.stubGlobal('fetch', fetchMock);
  mocks.apiFetch.mockReset().mockResolvedValue({ allowed: true });
  mocks.loadYouTubeIframeApi.mockReset().mockResolvedValue({
    Player: function Player() {
      return {
        loadVideoById: vi.fn(),
        playVideo: vi.fn(),
        pauseVideo: vi.fn(),
        seekTo: vi.fn(),
        getCurrentTime: () => 0,
        getDuration: () => 0,
        destroy: vi.fn(),
      };
    },
  });
  handlers = new Map();
  session = {
    metadata: null,
    playbackState: 'none',
    setActionHandler: vi.fn((action: string, handler: Handler) => {
      handlers.set(action, handler);
    }),
    setPositionState: vi.fn(),
  };
  audioSession = { type: 'auto' };
  Object.defineProperty(navigator, 'mediaSession', { configurable: true, value: session });
  Object.defineProperty(navigator, 'audioSession', { configurable: true, value: audioSession });
  vi.stubGlobal(
    'MediaMetadata',
    class {
      constructor(init: Record<string, unknown>) {
        Object.assign(this, init);
      }
    },
  );
  // Fake engine: play() makes the element audible, pause() and load() silence it (HTML load
  // algorithm), load() also drops the buffered data.
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(function (
    this: HTMLMediaElement,
  ) {
    const state = states.get(this);
    if (state) {
      state.paused = false;
      state.ended = false;
    }
    return Promise.resolve();
  });
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(function (
    this: HTMLMediaElement,
  ) {
    const state = states.get(this);
    if (state) state.paused = true;
  });
  vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(function (
    this: HTMLMediaElement,
  ) {
    const state = states.get(this);
    if (state) {
      state.paused = true;
      state.readyState = 0;
      state.currentTime = 0;
    }
  });
});

afterEach(async () => {
  vi.useRealTimers();
  for (const root of roots.splice(0)) await act(async () => root.unmount());
  Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
  Reflect.deleteProperty(navigator, 'mediaSession');
  Reflect.deleteProperty(navigator, 'audioSession');
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

describe('precaricamento sulla riserva', () => {
  it.each([
    ['un podcast', 'Avvia poi podcast', '/api/music/podcasts/123/episodes/ep1/stream'],
    ['un video YouTube', 'Avvia poi video', null],
  ])(
    'se il successivo è %s non precarica e resta sul percorso a un elemento',
    async (_label, queue, nextSrc) => {
      const { container, first, second, a } = await mountPlayer();
      await start(container, queue);
      await nearEnd(first, a);
      expect(second.getAttribute('src')).toBeNull();
      play().mockClear();
      await act(async () => {
        endTrack(first, a);
        await flush();
      });
      expect(play().mock.contexts).not.toContain(second);
      expect(second.getAttribute('src')).toBeNull();
      expect(first.getAttribute('src')).toBe(nextSrc);
    },
  );

  it('gli stream del server non usano mai la riserva: a fine brano cambia src sullo stesso elemento', async () => {
    const { container, first, second, a } = await mountPlayer();
    await start(container, 'Avvia tre');
    expect(first.getAttribute('src')).toBe(STREAM_A);
    await nearEnd(first, a);
    expect(second.getAttribute('src')).toBeNull();
    play().mockClear();
    await act(async () => {
      endTrack(first, a);
      await flush();
    });
    expect(play().mock.contexts).not.toContain(second);
    expect(second.getAttribute('src')).toBeNull();
    expect(first.getAttribute('src')).toBe(STREAM_B);
    expect(STREAM_C).toBe('/api/music/jamendo/103/stream');
  });

  it('i podcast non usano mai la riserva', async () => {
    const { container, first, second, a } = await mountPlayer();
    await start(container, 'Avvia podcast');
    await nearEnd(first, a);
    expect(second.getAttribute('src')).toBeNull();
    await act(async () => {
      endTrack(first, a);
      await flush();
    });
    expect(first.getAttribute('src')).toBe('/api/music/podcasts/123/episodes/ep2/stream');
    expect(second.getAttribute('src')).toBeNull();
  });

  it('niente precaricamento quando il limite Free fermerebbe il successivo', async () => {
    const { container, first, second, a } = await mountPlayer();
    await start(container, 'Avvia brani');
    access = { premium: false, signedIn: true, playsUsed: 40, playsLimit: 40 };
    await nearEnd(first, a);
    expect(second.getAttribute('src')).toBeNull();
  });
});

describe('sblocco iOS nel primo tocco', () => {
  it('entrambi gli elementi ricevono load() dentro il tocco, prima di qualsiasi attesa', async () => {
    // The permit never answers: anything after the first await cannot have run.
    playsResponse = () => new Promise(() => undefined);
    const { container, first, second } = await mountPlayer();
    load().mockClear();
    act(() => {
      button(container, 'Avvia brani').click();
    });
    expect(new Set(load().mock.contexts)).toEqual(new Set([first, second]));
    // Uno stream aperto parte dentro il tocco, sull'elemento attivo.
    expect(play().mock.contexts).toEqual([first]);
  });

  it('play da schermata di blocco su una coda in pausa sblocca anche la riserva', async () => {
    const { container, first, second } = await mountPlayer();
    await start(container, 'Avvia brani');
    await act(async () => handlers.get('pause')?.({ action: 'pause' }));
    load().mockClear();
    act(() => {
      handlers.get('play')?.({ action: 'play' });
    });
    // The playing deck keeps its source (already unlocked); the idle spare gets its load().
    expect(load().mock.contexts).toEqual([second]);
    expect(play().mock.contexts.at(-1)).toBe(first);
    await act(flush);
  });
});
