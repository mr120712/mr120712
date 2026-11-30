// @polsia:user-owned — musica di sottofondo (/ascolta/sottofondo): sessioni, ritorno dopo l'accesso,
// HTML per ospiti e per chi ha l'account, stato vuoto, rotta pubblica e nella sitemap.
// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const session = vi.hoisted(() => ({ user: null as { id: string } | null }));
const playback = vi.hoisted(() => ({
  play: vi.fn(),
  isPlaying: vi.fn((_station: { id: string }) => false),
}));
const api = vi.hoisted(() => ({ apiFetch: vi.fn() }));

vi.mock('next/link', () => ({
  default: ({
    href,
    children,
    scroll: _scroll,
    ...rest
  }: {
    href: string;
    children: React.ReactNode;
    scroll?: boolean;
  }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock('@/lib/auth-client', () => ({
  useSession: () => ({ data: session.user ? { user: session.user } : null, isPending: false }),
}));
// Il player globale non si monta nei test: si verifica che «Ascolta» chiami lo stesso avvio di /radio.
vi.mock('@/components/custom/music/radio-station-tile', () => ({
  useStationPlayback: () => playback,
}));
vi.mock('@/lib/api-client', () => ({ apiFetch: api.apiFetch }));

import { BackgroundListening } from '@/components/custom/music/background-listening';
import { isPublicRoute } from '@/components/custom/require-login';
import { normalizeVisitPath } from '@/lib/admin/visitors';
import { isSafeAuthDestination } from '@/lib/business/auth-form';
import { campaignUrl, readCampaign } from '@/lib/campaign';
import type { RadioStation } from '@/lib/contracts/library';
import {
  BACKGROUND_PATH,
  BACKGROUND_SESSION_IDS,
  backgroundAuthHref,
  backgroundRadioApiPaths,
  backgroundSessionPath,
  backgroundSessions,
  mergeSessionStations,
  parseBackgroundSession,
} from '@/lib/music/background-sessions';
import { moodCatalog } from '@/lib/music/moods';
import { seoRoutes } from '@/lib/seo-routes';

function station(id: string, name: string, tags: string[] = ['lofi']): RadioStation {
  return {
    id,
    name,
    artworkUrl: null,
    country: 'Italy',
    countryCode: 'IT',
    tags,
    codec: 'MP3',
    bitrate: 128,
    homepage: 'https://example.com/',
    votes: 10,
  };
}

// Dati di prova (non stazioni reali): servono solo a verificare il rendering.
const STATIONS = [station('s1', 'Onda Studio Prova'), station('s2', 'Piano Test', ['piano'])];

const roots: Array<ReturnType<typeof createRoot>> = [];

async function mount(node: React.ReactNode) {
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);
  // act asincrono: lascia finire anche il caricamento avviato al montaggio.
  await act(async () => root.render(node));
  return container;
}

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  session.user = null;
  playback.play.mockReset();
  playback.isPlaying.mockReset().mockReturnValue(false);
  api.apiFetch.mockReset();
});
afterEach(async () => {
  for (const root of roots.splice(0)) await act(async () => root.unmount());
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

describe('sottofondo: sessioni', () => {
  it('legge la sessione dal parametro; assente o sconosciuta vale Studio', () => {
    expect(parseBackgroundSession('lettura')).toBe('lettura');
    expect(parseBackgroundSession(' RELAX ')).toBe('relax');
    expect(parseBackgroundSession(['lavoro', 'relax'])).toBe('lavoro');
    expect(parseBackgroundSession(undefined)).toBe('studio');
    expect(parseBackgroundSession('')).toBe('studio');
    expect(parseBackgroundSession('notte')).toBe('studio');
    expect(parseBackgroundSession('../admin')).toBe('studio');
    expect(parseBackgroundSession([])).toBe('studio');
  });

  it('quattro sessioni, ognuna con testi e soli tag radio già provati per i mood', () => {
    expect(backgroundSessions.map((item) => item.id)).toEqual([...BACKGROUND_SESSION_IDS]);
    const tested = new Set(
      moodCatalog
        .filter((mood) => ['relax', 'concentrazione', 'notte'].includes(mood.id))
        .flatMap((mood) => mood.radioTags),
    );
    for (const item of backgroundSessions) {
      expect(item.title.trim(), item.id).not.toBe('');
      expect(item.description.trim(), item.id).not.toBe('');
      expect(item.radioTags.length, item.id).toBeGreaterThan(0);
      for (const tag of item.radioTags) expect(tested.has(tag), `${item.id}: ${tag}`).toBe(true);
    }
  });

  it('il ritorno dopo l’accesso è sicuro, tiene la sessione e non porta utm', () => {
    for (const id of BACKGROUND_SESSION_IDS) {
      const path = backgroundSessionPath(id);
      expect(path).toBe(`/ascolta/sottofondo?sessione=${id}`);
      expect(isSafeAuthDestination(path)).toBe(true);
      expect(path).not.toContain('utm_');
      for (const flow of ['signup', 'login'] as const) {
        const href = backgroundAuthHref(flow, id);
        expect(href.startsWith(`/${flow}?callbackURL=`)).toBe(true);
        expect(new URLSearchParams(href.split('?')[1]).get('callbackURL')).toBe(path);
      }
      // Tornando, la pagina riapre la stessa sessione.
      expect(parseBackgroundSession(new URLSearchParams(path.split('?')[1]).get('sessione'))).toBe(
        id,
      );
    }
  });

  it('il link di campagna di un video porta sessione e utm; la sessione si legge lo stesso', () => {
    const url = new URL(
      campaignUrl('https://solco.example', BACKGROUND_PATH, 'abc123XYZ_-', { sessione: 'lettura' }),
    );
    expect(url.pathname).toBe(BACKGROUND_PATH);
    expect(parseBackgroundSession(url.searchParams.get('sessione'))).toBe('lettura');
    expect(readCampaign(url.search)).toEqual({
      source: 'youtube',
      medium: 'organic_video',
      campaign: 'musica-sottofondo',
      content: 'abc123XYZ_-',
    });
  });

  it('le richieste del client: una per tag, verso /api/music/radio', () => {
    expect(backgroundRadioApiPaths('relax')).toEqual([
      '/api/music/radio?tag=chillout&limit=12',
      '/api/music/radio?tag=lounge&limit=12',
      '/api/music/radio?tag=ambient&limit=12',
    ]);
  });

  it('unisce gli elenchi dei tag a turno, senza doppioni per id o nome, entro il massimo', () => {
    const merged = mergeSessionStations([
      [station('a1', 'Alfa'), station('a2', 'Beta'), station('a3', 'Gamma')],
      [station('b1', 'Delta'), station('a1', 'Alfa'), station('b3', ' beta ')],
      [],
    ]);
    expect(merged.map((item) => item.id)).toEqual(['a1', 'b1', 'a2', 'a3']);
    expect(mergeSessionStations([[station('a1', 'Alfa'), station('a2', 'Beta')]], 1)).toHaveLength(
      1,
    );
    expect(mergeSessionStations([])).toEqual([]);
  });
});

describe('sottofondo nell’HTML del server', () => {
  it('senza account: stazioni, requisito dichiarato prima del tocco, registrazione e accesso verso la sessione', () => {
    const html = renderToString(
      <BackgroundListening sessionId="lettura" initialStations={STATIONS} />,
    );
    const callback = encodeURIComponent('/ascolta/sottofondo?sessione=lettura');
    expect(html).toContain('<h1');
    expect(html).toContain('Musica di sottofondo per studiare, lavorare e leggere');
    expect(html).toContain('Per leggere');
    expect(html).toContain('Onda Studio Prova');
    expect(html).toContain('Piano Test');
    expect(html).toContain('Per ascoltare serve un account gratuito');
    expect(html).toContain(`href="/signup?callbackURL=${callback}"`);
    expect(html).toContain(`href="/login?callbackURL=${callback}"`);
    expect(html).toContain('Come funziona in background');
    expect(html).toContain('Il video resta su YouTube');
    expect(html).not.toContain('utm_');
    expect(html).not.toContain('<iframe');
    expect(html).not.toContain('<button');
  });

  it('il selettore è fatto di link (funziona senza JavaScript) e segna la sessione aperta', async () => {
    const view = await mount(<BackgroundListening sessionId="lavoro" initialStations={STATIONS} />);
    const nav = view.querySelector('nav[aria-label="Sessioni di ascolto"]');
    const links = Array.from(nav?.querySelectorAll('a') ?? []);
    expect(links.map((link) => link.getAttribute('href'))).toEqual(
      BACKGROUND_SESSION_IDS.map((id) => `/ascolta/sottofondo?sessione=${id}`),
    );
    const current = links.filter((link) => link.getAttribute('aria-current') === 'page');
    expect(current.map((link) => link.textContent)).toEqual(['Lavoro']);
    expect(view.querySelector('h2')?.textContent).toBe('Per lavorare');
  });

  it('con l’account: «Ascolta» avvia la stazione nel player globale, con la sessione come coda', async () => {
    session.user = { id: 'u1' };
    const view = await mount(<BackgroundListening sessionId="studio" initialStations={STATIONS} />);
    expect(view.innerHTML).not.toContain('/signup');
    expect(view.innerHTML).not.toContain('/login');
    expect(view.textContent).not.toContain('Per ascoltare serve un account');
    const button = view.querySelector('button[aria-label="Ascolta Piano Test in diretta"]');
    expect(button).not.toBeNull();
    await act(async () => (button as HTMLButtonElement).click());
    expect(playback.play).toHaveBeenCalledTimes(1);
    expect(playback.play).toHaveBeenCalledWith(STATIONS[1], STATIONS);
  });

  it('con l’account: la stazione che suona offre la pausa', async () => {
    session.user = { id: 'u1' };
    playback.isPlaying.mockImplementation((item: { id: string }) => item.id === 's1');
    const view = await mount(<BackgroundListening sessionId="studio" initialStations={STATIONS} />);
    expect(
      view.querySelector('button[aria-label="Metti in pausa Onda Studio Prova"]'),
    ).not.toBeNull();
    expect(view.querySelector('button[aria-label="Ascolta Piano Test in diretta"]')).not.toBeNull();
  });
});

describe('sottofondo: senza stazioni', () => {
  it('l’HTML del server mostra lo stato vuoto con il link alle radio, non una pagina vuota', () => {
    const html = renderToString(<BackgroundListening sessionId="relax" initialStations={[]} />);
    expect(html).toContain('Musica di sottofondo per studiare, lavorare e leggere');
    expect(html).toContain('non sono disponibili in questo momento');
    expect(html).toContain('href="/ascolta/radio"');
    expect(html).toContain('Riprova');
  });

  it('il browser riprova da /api/music/radio e mostra le stazioni arrivate', async () => {
    api.apiFetch.mockImplementation(async (path: string) => {
      if (path.includes('tag=lounge')) throw new Error('giù');
      return { outcome: 'results', stations: path.includes('tag=chillout') ? STATIONS : [] };
    });
    const view = await mount(<BackgroundListening sessionId="relax" initialStations={[]} />);
    expect(api.apiFetch.mock.calls.map((call) => call[0])).toEqual(
      backgroundRadioApiPaths('relax'),
    );
    expect(view.textContent).toContain('Piano Test');
    expect(view.textContent).not.toContain('non sono disponibili');
  });

  it('se anche il browser non trova nulla resta lo stato vuoto, e «Riprova» richiede di nuovo', async () => {
    api.apiFetch.mockResolvedValue({ outcome: 'unavailable', stations: [] });
    const view = await mount(<BackgroundListening sessionId="studio" initialStations={[]} />);
    expect(api.apiFetch).toHaveBeenCalledTimes(3);
    expect(view.textContent).toContain('non sono disponibili in questo momento');
    const radio = Array.from(view.querySelectorAll('a')).find(
      (link) => link.textContent === 'Vai alle radio italiane in diretta',
    );
    expect(radio?.getAttribute('href')).toBe('/ascolta/radio');
    api.apiFetch.mockResolvedValue({ outcome: 'results', stations: STATIONS });
    const retry = Array.from(view.querySelectorAll('button')).find((button) =>
      button.textContent?.includes('Riprova'),
    );
    await act(async () => retry?.click());
    expect(api.apiFetch).toHaveBeenCalledTimes(6);
    expect(view.textContent).toContain('Onda Studio Prova');
  });
});

describe('sottofondo: rotta', () => {
  it('è pubblica, nella sitemap senza parametri, e si conta per nome tra le visite', async () => {
    expect(isPublicRoute(BACKGROUND_PATH)).toBe(true);
    const routes = await seoRoutes();
    expect(routes.map((route) => route.path)).toContain(BACKGROUND_PATH);
    expect(routes.every((route) => !route.path.includes('?'))).toBe(true);
    expect(normalizeVisitPath(BACKGROUND_PATH)).toBe(BACKGROUND_PATH);
  });
});
