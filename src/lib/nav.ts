// @polsia:user-owned — app navigation rendered by SiteNav/SiteFooter and read by
// the sitemap. Edit it as pages are added or removed.
// This list is a convenience, not module registration.

import { publicUploadsEnabled } from '@/lib/features';

export type NavGroup = 'primary' | 'secondary' | 'footer';

export interface NavItem {
  /** Visible link text. */
  label: string;
  /** App route, e.g. '/' or '/dashboard'. */
  href: string;
  /** Where it renders: top-nav 'primary'/'secondary', or 'footer'. */
  group: NavGroup;
  /** Group `primary` items into a dropdown: items sharing a `menu` value collapse
   *  into one "<menu> ⌄" top-bar slot (e.g. `menu: 'Resources'` on Blog/Docs/
   *  Changelog). Keeps the bar short. Ignored for 'secondary'/'footer'. */
  menu?: string;
  /** When true, render only if a session exists (see site-nav.tsx). */
  requiresAuth?: boolean;
  /** Sort key within a group (ascending); unordered items fall to the end. */
  order?: number;
}

// Keep the bar short: ~3-5 primary slots, group the tail with `menu`, push the
// rest to 'footer' (SiteNav overflows extras into a "More" dropdown). Example:
//   { label: 'Pricing', href: '/pricing', group: 'primary' },
//   { label: 'Blog',    href: '/blog',    group: 'primary', menu: 'Resources' },
//   { label: 'Docs',    href: '/docs',    group: 'primary', menu: 'Resources' },
//   { label: 'Sign in', href: '/login',   group: 'secondary' },

/**
 * Libreria pubblica dei brani caricati (/pubblica): in menu solo se è attiva (src/lib/features.ts).
 * Da spenta sparisce anche dalla sitemap e da llms.txt, che leggono questo elenco.
 */
const PUBLIC_LIBRARY_ITEM: NavItem = {
  label: 'Pubblica',
  href: '/pubblica',
  group: 'primary',
  order: 3,
};

// `requiresAuth`: le pagine dietro il muro di login (require-login.tsx, rotte non pubbliche). Chi non
// ha la sessione non le vede nel menu (porterebbero solo al login) e la sitemap/llms.txt, che
// leggono questo elenco, propongono a Google solo le pagine che può davvero leggere.
export const navItems: NavItem[] = [
  { label: 'Cerca', href: '/search', group: 'primary', order: 0, requiresAuth: true },
  { label: 'Bot', href: '/bot', group: 'primary', order: 0 },
  { label: 'Generi', href: '/generi', group: 'primary', order: 1, requiresAuth: true },
  { label: 'Radio', href: '/radio', group: 'primary', order: 1, requiresAuth: true },
  { label: 'Podcast', href: '/podcasts', group: 'primary', order: 2, requiresAuth: true },
  { label: 'Libreria', href: '/library', group: 'primary', order: 3, requiresAuth: true },
  // «Crea playlist»: la creazione guidata (descrizione, brano di partenza o atmosfera). Solo con
  // l'accesso: la pagina salva nella Libreria.
  {
    label: 'Crea playlist',
    href: '/crea-playlist',
    group: 'primary',
    requiresAuth: true,
    order: 3,
  },
  { label: 'Record Pool', href: '/pool', group: 'primary', order: 2, requiresAuth: true },
  { label: 'Classici', href: '/classici', group: 'primary', order: 2, requiresAuth: true },
  ...(publicUploadsEnabled() ? [PUBLIC_LIBRARY_ITEM] : []),
  { label: 'Community', href: '/community', group: 'primary', order: 4, requiresAuth: true },
  { label: 'Piani', href: '/piani', group: 'primary', order: 5, requiresAuth: true },
  { label: 'Invita amici', href: '/premi', group: 'primary', order: 5, requiresAuth: true },
  { label: 'Messaggi', href: '/messages', group: 'secondary', requiresAuth: true, order: 0 },
  // Guida per chi inizia: in fondo al menu (su desktop dentro «Altro», nel menu del telefono) e nel
  // piè di pagina. Ordine alto: non occupa un posto nella barra in alto.
  { label: 'Guida', href: '/guida', group: 'primary', order: 8 },
  { label: 'Guida', href: '/guida', group: 'footer', order: -2 },
  { label: 'Apple Music', href: '/apple-music', group: 'footer', order: -1, requiresAuth: true },
  { label: 'Privacy', href: '/privacy', group: 'footer', order: 0 },
  { label: 'Termini', href: '/terms', group: 'footer', order: 1 },
  // Chi gestisce Solco e come scrivergli: pagina pubblica, in sitemap e in llms.txt.
  { label: 'Contatti', href: '/contatti', group: 'footer', order: 2 },
  { label: 'Stato', href: '/stato', group: 'footer', order: 3 },
  { label: 'Scarica da URL', href: '/scarica', group: 'footer', requiresAuth: true, order: 4 },
  { label: 'Impostazioni', href: '/impostazioni', group: 'footer', order: 5 },
  // Pagine secondarie spostate dal menu al piè di pagina: il menu (soprattutto sul telefono) resta
  // corto, le pagine restano raggiungibili e nella sitemap.
  { label: 'Statistiche', href: '/statistiche', group: 'footer', requiresAuth: true, order: 6 },
  { label: 'Flashcard', href: '/flashcards', group: 'footer', requiresAuth: true, order: 7 },
  { label: 'Installa l’app', href: '/app', group: 'footer', requiresAuth: true, order: 8 },
  { label: 'Confronto AI', href: '/compare', group: 'footer', order: 9 },
];

/** Schede della barra in basso (mobile), nello stile delle app di streaming. */
export type TabIcon = 'home' | 'search' | 'radio' | 'podcast' | 'library';

export interface TabItem {
  label: string;
  href: string;
  icon: TabIcon;
}

export const tabItems: TabItem[] = [
  { label: 'Home', href: '/', icon: 'home' },
  { label: 'Cerca', href: '/search', icon: 'search' },
  { label: 'Radio', href: '/radio', icon: 'radio' },
  { label: 'Podcast', href: '/podcasts', icon: 'podcast' },
  { label: 'Libreria', href: '/library', icon: 'library' },
];

/** Rotte con una propria navigazione: niente barra delle schede. */
export function hidesTabBar(pathname: string) {
  return (
    pathname === '/stato' ||
    pathname === '/admin' ||
    pathname.startsWith('/admin/') ||
    pathname === '/dashboard' ||
    pathname.startsWith('/dashboard/') ||
    pathname === '/login' ||
    pathname === '/signup' ||
    pathname === '/password-dimenticata' ||
    pathname === '/reimposta-password'
  );
}
