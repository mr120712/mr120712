// @polsia:user-owned
// @vitest-environment jsdom
import { renderToString } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const session = vi.hoisted(() => ({ user: null as { id: string } | null }));
vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock('@/lib/auth-client', () => ({
  useSession: () => ({ data: session.user ? { user: session.user } : null, isPending: false }),
}));

import { PublicRadioDirectory } from '@/components/custom/music/public-radio-directory';
import type { RadioStation } from '@/lib/contracts/library';
import {
  filterStations,
  stationListenPath,
  stationSignupHref,
  topStationTags,
} from '@/lib/music/public-radio';

function station(id: string, name: string, tags: string[]): RadioStation {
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
const STATIONS = [
  station('s1', 'Radio Prova Uno', ['pop', 'news']),
  station('s2', 'Radio Prova & Due', ['pop', 'rock']),
  station('s3', 'Onda Test', ['jazz']),
];

beforeEach(() => {
  session.user = null;
});

describe('vetrina radio: funzioni', () => {
  it('la destinazione di ascolto è la ricerca radio col nome codificato', () => {
    expect(stationListenPath('Radio Prova & Due')).toBe('/radio?q=Radio%20Prova%20%26%20Due');
    expect(stationListenPath('   ')).toBe('/radio');
  });

  it('la registrazione riporta alla stazione scelta', () => {
    const href = stationSignupHref('Onda Test');
    expect(href.startsWith('/signup?callbackURL=')).toBe(true);
    expect(decodeURIComponent(href.split('callbackURL=')[1] ?? '')).toBe('/radio?q=Onda%20Test');
  });

  it('i filtri propongono solo i generi condivisi da più stazioni', () => {
    expect(topStationTags(STATIONS)).toEqual(['pop']);
  });

  it('filtra per testo (nome o genere) e per genere', () => {
    expect(filterStations(STATIONS, 'onda', null).map((s) => s.id)).toEqual(['s3']);
    expect(filterStations(STATIONS, 'rock', null).map((s) => s.id)).toEqual(['s2']);
    expect(filterStations(STATIONS, '', 'pop').map((s) => s.id)).toEqual(['s1', 's2']);
    expect(filterStations(STATIONS, 'uno', 'pop').map((s) => s.id)).toEqual(['s1']);
  });
});

describe('vetrina radio nell’HTML del server', () => {
  it('senza account: stazioni leggibili, requisito dichiarato, «Ascolta» verso la registrazione', () => {
    const html = renderToString(<PublicRadioDirectory initialStations={STATIONS} />);
    expect(html).toContain('<h1');
    expect(html).toContain('Radio italiane in diretta');
    expect(html).toContain('Radio Prova Uno');
    expect(html).toContain('Onda Test');
    expect(html).toContain('Per ascoltare serve un account Solco');
    expect(html).toContain(
      `href="/signup?callbackURL=${encodeURIComponent('/radio?q=Onda%20Test')}"`,
    );
    expect(html).not.toContain('href="/radio?q=');
  });

  it('con l’account: «Ascolta» apre la stazione, senza invito a registrarsi', () => {
    session.user = { id: 'u1' };
    const html = renderToString(<PublicRadioDirectory initialStations={STATIONS} />);
    expect(html).toContain('href="/radio?q=Onda%20Test"');
    expect(html).not.toContain('/signup');
    expect(html).not.toContain('Per ascoltare serve un account');
  });

  it('senza elenco dal server mostra il caricamento, non una pagina vuota', () => {
    const html = renderToString(<PublicRadioDirectory initialStations={[]} />);
    expect(html).toContain('Carico le stazioni');
    expect(html).toContain('Radio italiane in diretta');
  });
});
