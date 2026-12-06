// @polsia:user-owned — pulsante «Abbonati» accanto all'icona del profilo (auth-nav.tsx).
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  session: { data: { user: { id: 'u1' } } as unknown, isPending: false },
  pathname: '/',
  player: { premium: false as boolean | null } as { premium: boolean | null } | null,
}));

vi.mock('@/lib/auth-client', () => ({ useSession: () => mocks.session }));
vi.mock('next/navigation', () => ({ usePathname: () => mocks.pathname }));
vi.mock('@/components/custom/music/music-player', () => ({
  useOptionalMusicPlayer: () => mocks.player,
}));
vi.mock('@/lib/music/player-session', () => ({
  SIGN_OUT_FAILED_MESSAGE: 'x',
  signOutAndStopMusic: vi.fn(),
}));

import { AuthNav } from '@/components/custom/auth-nav';

function render(node: React.ReactElement) {
  const doc = new DOMParser().parseFromString(renderToStaticMarkup(node), 'text/html');
  return { doc };
}
let current: Document;
const byLabel = (label: string) =>
  [...current.querySelectorAll('a')].find(
    (a) => (a.getAttribute('aria-label') ?? a.textContent?.trim()) === label,
  ) ?? null;
const screen = {
  getByRole: (_role: 'link', { name }: { name: string }) => {
    const found = byLabel(name);
    if (!found) throw new Error(`link «${name}» non trovato`);
    return found;
  },
  queryByRole: (_role: 'link', { name }: { name: string }) => byLabel(name),
};

afterEach(() => {
  mocks.session = { data: { user: { id: 'u1' } }, isPending: false };
  mocks.pathname = '/';
  mocks.player = { premium: false };
});

describe('AuthNav — pulsante «Abbonati» accanto al profilo', () => {
  it('account non Premium: «Abbonati» verso /piani, prima dell’icona del profilo', () => {
    current = render(<AuthNav />).doc;
    const subscribe = screen.getByRole('link', { name: 'Abbonati a Premium' });
    expect(subscribe.getAttribute('href')).toBe('/piani');
    const profile = screen.getByRole('link', { name: 'Profilo' });
    expect(subscribe.compareDocumentPosition(profile) & Node.DOCUMENT_POSITION_FOLLOWING).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
  });

  it('account Premium: niente pulsante, stellina sul profilo', () => {
    mocks.player = { premium: true };
    current = render(<AuthNav />).doc;
    expect(screen.queryByRole('link', { name: 'Abbonati a Premium' })).toBeNull();
    expect(screen.getByRole('link', { name: 'Profilo, account Premium' })).toBeTruthy();
  });

  it('stato Premium ancora in verifica o player assente: nessun pulsante', () => {
    mocks.player = { premium: null };
    current = render(<AuthNav />).doc;
    expect(screen.queryByRole('link', { name: 'Abbonati a Premium' })).toBeNull();
    mocks.player = null;
    current = render(<AuthNav />).doc;
    expect(screen.queryByRole('link', { name: 'Abbonati a Premium' })).toBeNull();
  });

  it('sulla pagina dei piani il pulsante non serve', () => {
    mocks.pathname = '/piani';
    current = render(<AuthNav />).doc;
    expect(screen.queryByRole('link', { name: 'Abbonati a Premium' })).toBeNull();
  });

  it('senza accesso: Accedi/Registrati come prima, niente «Abbonati»', () => {
    mocks.session = { data: null, isPending: false };
    current = render(<AuthNav />).doc;
    expect(screen.queryByRole('link', { name: 'Abbonati a Premium' })).toBeNull();
    expect(screen.getByRole('link', { name: 'Accedi' })).toBeTruthy();
  });

  it('«Esci» nell’header solo da md in su; profilo con area di tocco da 44px sul telefono', () => {
    current = render(<AuthNav />).doc;
    const signOut = [...current.querySelectorAll('button')].find((b) => b.textContent === 'Esci');
    expect(signOut?.className).toContain('hidden');
    expect(signOut?.className).toContain('md:inline-flex');
    expect(screen.getByRole('link', { name: 'Profilo' }).className).toContain('size-11');
  });
});
