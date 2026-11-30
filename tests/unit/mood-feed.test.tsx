// @polsia:user-owned — feed per mood della Home: sezioni, scheletri, stati di errore e vuoto,
// annuncio aria-live. Nessuna sezione di brani: solo radio, podcast e playlist collegate.
import { act, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MoodFeedResponse } from '@/lib/contracts/moods';

const mocks = vi.hoisted(() => ({
  apiFetch: vi.fn(),
  isHidden: vi.fn((_kind: string, _id: string) => false),
  player: {
    currentTrack: null as null | { qualifiedId: string },
    status: 'idle' as 'idle' | 'loading' | 'paused' | 'playing',
    togglePlayback: vi.fn(),
    playTrack: vi.fn(),
  },
}));

vi.mock('@/lib/api-client', () => ({ apiFetch: mocks.apiFetch }));
vi.mock('@/components/custom/music/music-player', () => ({
  useMusicPlayer: () => mocks.player,
  trackStreamPath: (track: { qualifiedId: string }) =>
    `/api/music/radio/${track.qualifiedId.slice('radio:'.length)}/stream`,
}));
vi.mock('next/navigation', () => ({
  usePathname: () => '/',
  useRouter: () => ({ replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock('next/image', () => ({ default: ({ alt }: { alt: string }) => <span>{alt}</span> }));
// The real (empty) Library, with items the listener chose to hide.
vi.mock('@/components/custom/music/library-context', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/components/custom/music/library-context')>();
  return {
    ...actual,
    useLibrary: () => ({ ...actual.useLibrary(), isHidden: mocks.isHidden }),
  };
});

import { MoodFeed, moodAnnouncement } from '@/components/custom/music/mood-feed';
import { findMood } from '@/lib/music/moods';

const relax = findMood('relax');
if (!relax) throw new Error('relax missing');

function feed(overrides: Partial<MoodFeedResponse> = {}): MoodFeedResponse {
  return {
    mood: { id: 'relax', label: 'Relax', description: relax?.description ?? '' },
    stations: {
      status: 'results',
      items: [
        {
          id: 'station-1',
          name: 'Radio Calma',
          artworkUrl: null,
          country: 'Italy',
          countryCode: 'IT',
          tags: ['chillout'],
          codec: 'MP3',
          bitrate: 128,
          homepage: null,
          votes: 30,
        },
        {
          id: 'station-2',
          name: 'Lounge FM',
          artworkUrl: null,
          country: null,
          countryCode: null,
          tags: ['lounge'],
          codec: null,
          bitrate: null,
          homepage: null,
          votes: 12,
        },
      ],
    },
    podcasts: {
      status: 'results',
      items: [
        { id: '101', title: 'Respira', author: 'Autrice', artworkUrl: null, genre: 'Salute' },
      ],
    },
    genres: {
      status: 'results',
      items: [{ slug: 'lofi-studio', name: 'Lo-fi per studiare', href: '/generi/lofi-studio' }],
    },
    ...overrides,
  };
}

const roots: Array<ReturnType<typeof createRoot>> = [];

async function mount(node: React.ReactNode) {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);
  await act(async () => root.render(node));
  await act(async () => {
    await Promise.resolve();
  });
  return container;
}

function button(container: HTMLElement, name: string) {
  const found = [...container.querySelectorAll('button')].find(
    (candidate) =>
      candidate.getAttribute('aria-label') === name || candidate.textContent?.trim() === name,
  );
  if (!found) throw new Error(`button ${name} missing`);
  return found;
}

function sectionByHeading(container: HTMLElement, heading: string) {
  const title = [...container.querySelectorAll('h3')].find((node) => node.textContent === heading);
  return title?.closest('section') ?? null;
}

beforeEach(() => {
  mocks.apiFetch.mockReset();
  mocks.isHidden.mockReset().mockReturnValue(false);
  mocks.player.currentTrack = null;
  mocks.player.status = 'idle';
  mocks.player.playTrack.mockReset();
  mocks.player.togglePlayback.mockReset();
});

afterEach(async () => {
  for (const root of roots.splice(0)) await act(async () => root.unmount());
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
});

describe('MoodFeed', () => {
  it('mostra titolo, descrizione e scheletri mentre carica', async () => {
    mocks.apiFetch.mockReturnValue(new Promise(() => undefined));
    const container = await mount(<MoodFeed mood={relax} onBack={vi.fn()} />);

    expect(container.querySelector('h2')?.textContent).toBe('Relax');
    expect(container.textContent).toContain(relax.description);
    expect(container.querySelectorAll('[data-testid="mood-skeleton"]')).toHaveLength(2);
    expect(
      container.querySelector('[data-testid="mood-skeleton"]')?.getAttribute('aria-hidden'),
    ).toBe('true');
    expect(sectionByHeading(container, 'Radio dal vivo')?.getAttribute('aria-busy')).toBe('true');
    expect(mocks.apiFetch).toHaveBeenCalledWith(
      '/api/music/moods/relax',
      expect.objectContaining({ schema: expect.anything() }),
    );
  });

  it('mostra radio, podcast e playlist collegate, senza una sezione di brani', async () => {
    mocks.apiFetch.mockResolvedValue(feed());
    const onAnnounce = vi.fn();
    const container = await mount(
      <MoodFeed mood={relax} onBack={vi.fn()} onAnnounce={onAnnounce} />,
    );

    expect(sectionByHeading(container, 'Brani da Audius')).toBeNull();
    expect(container.textContent).not.toMatch(/audius/i);

    const radio = sectionByHeading(container, 'Radio dal vivo');
    expect(radio?.querySelectorAll('article')).toHaveLength(2);
    expect(radio?.textContent).toContain('Radio Calma');
    expect(radio?.textContent).toContain('non contano negli ascolti del piano Free');

    const podcasts = sectionByHeading(container, 'Podcast');
    expect(podcasts?.querySelector('a[href="/podcasts/101"]')).not.toBeNull();

    const genres = sectionByHeading(container, 'Playlist Solco a tema');
    expect(genres?.querySelector('a[href="/generi/lofi-studio"]')?.textContent).toBe(
      'Lo-fi per studiare',
    );
    expect(container.querySelector('[data-testid="mood-skeleton"]')).toBeNull();
    expect(onAnnounce).toHaveBeenLastCalledWith('Mood Relax: 2 radio e 1 podcast.');
  });

  it('mostra errore o vuoto per sezione senza toccare le altre', async () => {
    mocks.apiFetch.mockResolvedValue(
      feed({
        stations: { status: 'results', items: [] },
        podcasts: { status: 'unavailable', items: [] },
        genres: { status: 'results', items: [] },
      }),
    );
    const onAnnounce = vi.fn();
    const container = await mount(
      <MoodFeed mood={relax} onBack={vi.fn()} onAnnounce={onAnnounce} />,
    );

    expect(sectionByHeading(container, 'Radio dal vivo')?.textContent).toContain(
      'Nessuna radio per questo mood, per ora.',
    );
    expect(sectionByHeading(container, 'Podcast')?.textContent).toContain(
      'I podcast non sono raggiungibili in questo momento.',
    );
    expect(sectionByHeading(container, 'Playlist Solco a tema')).toBeNull();
    // An unreachable source is not "0": the announcement says so, like the section on screen.
    expect(onAnnounce).toHaveBeenLastCalledWith('Mood Relax: 0 radio e podcast non disponibili.');
  });

  it('se la richiesta fallisce offre "Riprova" e lo annuncia', async () => {
    mocks.apiFetch.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(feed());
    const onAnnounce = vi.fn();
    const container = await mount(
      <MoodFeed mood={relax} onBack={vi.fn()} onAnnounce={onAnnounce} />,
    );

    expect(container.textContent).toContain('Non riusciamo a caricare il mood Relax');
    expect(onAnnounce).toHaveBeenLastCalledWith('Non è stato possibile caricare il mood Relax.');

    const retry = button(container, 'Riprova');
    retry.focus();
    await act(async () => retry.click());
    // The button is gone while reloading: focus stays on the mood heading, not on <body>.
    expect(retry.isConnected).toBe(false);
    expect(document.activeElement).toBe(container.querySelector('h2'));
    await act(async () => {
      await Promise.resolve();
    });
    expect(mocks.apiFetch).toHaveBeenCalledTimes(2);
    expect(sectionByHeading(container, 'Radio dal vivo')?.querySelectorAll('article')).toHaveLength(
      2,
    );
    expect(document.activeElement).toBe(container.querySelector('h2'));
  });

  it('se anche "Riprova" fallisce lo annuncia di nuovo (la regione si svuota e si riempie)', async () => {
    let failRetry: (error: Error) => void = () => undefined;
    mocks.apiFetch.mockRejectedValueOnce(new Error('offline')).mockReturnValueOnce(
      new Promise((_resolve, reject) => {
        failRetry = reject;
      }),
    );
    // The page's live region (HomeMoodSwitch keeps the message in state the same way).
    const Page = () => {
      const [message, setMessage] = useState('');
      return (
        <>
          <output aria-live="polite">{message}</output>
          <MoodFeed mood={relax} onBack={vi.fn()} onAnnounce={setMessage} />
        </>
      );
    };
    const container = await mount(<Page />);
    const region = () => container.querySelector('output')?.textContent;
    const failure = 'Non è stato possibile caricare il mood Relax.';
    expect(region()).toBe(failure);

    await act(async () => button(container, 'Riprova').click());
    // Emptied while reloading: re-inserting the same text is a change screen readers announce.
    expect(region()).toBe('');
    await act(async () => failRetry(new Error('ancora offline')));

    expect(mocks.apiFetch).toHaveBeenCalledTimes(2);
    expect(container.textContent).toContain('Non riusciamo a caricare il mood Relax');
    expect(region()).toBe(failure);
  });

  it('annuncia le radio e i podcast mostrati, senza quelli nascosti nella Libreria', async () => {
    mocks.isHidden.mockImplementation(
      (kind: string, id: string) =>
        (kind === 'station' && id === 'station-1') || (kind === 'podcast' && id === '101'),
    );
    mocks.apiFetch.mockResolvedValue(feed());
    const onAnnounce = vi.fn();
    const container = await mount(
      <MoodFeed mood={relax} onBack={vi.fn()} onAnnounce={onAnnounce} />,
    );

    expect(sectionByHeading(container, 'Radio dal vivo')?.querySelectorAll('article')).toHaveLength(
      1,
    );
    expect(sectionByHeading(container, 'Podcast')?.textContent).toContain(
      'Nessun podcast per questo mood, per ora.',
    );
    expect(onAnnounce).toHaveBeenLastCalledWith('Mood Relax: 1 radio e 0 podcast.');
  });

  it('"Torna a Tutto" chiama onBack', async () => {
    mocks.apiFetch.mockResolvedValue(feed());
    const onBack = vi.fn();
    const container = await mount(<MoodFeed mood={relax} onBack={onBack} />);

    await act(async () => button(container, 'Torna a Tutto').click());
    expect(onBack).toHaveBeenCalledTimes(1);
  });
});

describe('moodAnnouncement', () => {
  it('usa il singolare per un solo elemento', () => {
    expect(
      moodAnnouncement(
        { label: 'Notte' },
        {
          stations: { status: 'results', count: 1 },
          podcasts: { status: 'results', count: 1 },
        },
      ),
    ).toBe('Mood Notte: 1 radio e 1 podcast.');
  });

  it('dice "non disponibili" per le fonti che non hanno risposto', () => {
    expect(
      moodAnnouncement(
        { label: 'Festa' },
        {
          stations: { status: 'unavailable', count: 0 },
          podcasts: { status: 'results', count: 3 },
        },
      ),
    ).toBe('Mood Festa: radio non disponibili e 3 podcast.');
  });
});
