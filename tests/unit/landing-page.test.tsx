// @polsia:user-owned
// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock('next/link', () => ({
  default: ({ href, children }: { href: string; children: React.ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));

type LandingModule = typeof import('@/components/custom/landing-page');
// Modulo ricaricato a ogni test: la lingua scelta durante una visita resta in memoria al suo interno.
let LandingPage: LandingModule['LandingPage'];

const roots: Array<ReturnType<typeof createRoot>> = [];
let container: HTMLDivElement;

function render() {
  container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  roots.push(root);
  act(() => root.render(<LandingPage />));
  return container;
}

const languages = vi.spyOn(window.navigator, 'languages', 'get');

beforeEach(async () => {
  vi.resetModules();
  ({ LandingPage } = await import('@/components/custom/landing-page'));
  vi.resetAllMocks();
  languages.mockReturnValue(['it-IT']);
  window.localStorage.clear();
  window.history.replaceState(null, '', '/');
  document.documentElement.setAttribute('lang', 'it');
});
afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  container?.remove();
  vi.unstubAllGlobals();
});

/** Pulsante del menu «Lingua» (tendina animata, landing/language-menu.tsx). */
function trigger() {
  const element = container.querySelector<HTMLButtonElement>('button[aria-haspopup="listbox"]');
  if (!element) throw new Error('menu lingua mancante');
  return element;
}

/** Lingua mostrata dal menu. */
function current() {
  return trigger().dataset.value;
}

function open() {
  if (trigger().getAttribute('aria-expanded') !== 'true') act(() => trigger().click());
  const list = container.querySelector<HTMLElement>('[role="listbox"]');
  if (!list) throw new Error('elenco lingue non aperto');
  return list;
}

function choose(value: string) {
  const list = open();
  const option = list.querySelector<HTMLElement>(`[role="option"][data-value="${value}"]`);
  if (!option) throw new Error(`lingua ${value} mancante`);
  act(() => option.click());
}

describe('LandingPage', () => {
  it('mostra un pulsante di accesso ben visibile verso /login', () => {
    render();
    const loginLinks = Array.from(container.querySelectorAll('a[href="/login"]'));
    expect(loginLinks.length).toBeGreaterThan(0);
    expect(loginLinks.some((a) => /accedi/i.test(a.textContent ?? ''))).toBe(true);
  });

  it('è compatta: nessun video', () => {
    render();
    expect(container.querySelector('video')).toBeNull();
    expect(container.textContent).toContain('Tutta la musica.');
  });

  it('offre accesso e link legali, senza registrazione né «Inizia gratis»', () => {
    render();
    expect(container.querySelector('a[href="/login"]')).toBeTruthy();
    expect(container.querySelector('a[href="/terms"]')).toBeTruthy();
    expect(container.querySelector('a[href="/privacy"]')).toBeTruthy();
    // Il pulsante hero «Inizia gratis» verso /signup è stato rimosso dalla landing.
    expect(container.querySelector('a[href="/signup"]')).toBeNull();
  });

  it('menu lingua: sei lingue, il cambio traduce la pagina, aggiorna <html lang> e si ricorda', () => {
    render();
    expect(trigger().getAttribute('aria-label')).toBe('Lingua');
    const list = open();
    expect(
      [...list.querySelectorAll<HTMLElement>('[role="option"]')].map((o) => o.dataset.value),
    ).toEqual(['it', 'en', 'es', 'fr', 'de', 'pt']);
    expect(list.querySelector('[aria-selected="true"]')?.getAttribute('data-value')).toBe('it');
    choose('en');
    // Dopo la scelta la tendina si chiude.
    expect(container.querySelector('[role="listbox"]')).toBeNull();
    expect(container.textContent).toContain('All the music.');
    expect(container.textContent).toContain('Choose your plan');
    expect(container.textContent).not.toContain('Tutta la musica.');
    expect(trigger().getAttribute('aria-label')).toBe('Language');
    expect(document.documentElement.getAttribute('lang')).toBe('en');
    expect(window.localStorage.getItem('solco:lang')).toBe('en');
    // I link restano gli stessi (accesso e pagine legali).
    expect(container.querySelector('a[href="/terms"]')?.textContent).toBe('Terms');

    choose('de');
    expect(container.textContent).toContain('Die ganze Musik.');
    expect(container.textContent).toContain('/Monat');
  });

  it('lingua iniziale: ?lang= nel link, poi quella salvata, poi il browser', () => {
    window.history.replaceState(null, '', '/?lang=fr');
    window.localStorage.setItem('solco:lang', 'es');
    render();
    expect(current()).toBe('fr');
    expect(container.textContent).toContain('Toute la musique.');
    act(() => roots.pop()?.unmount());
    container.remove();

    window.history.replaceState(null, '', '/');
    render();
    expect(current()).toBe('es');
    act(() => roots.pop()?.unmount());
    container.remove();

    window.localStorage.clear();
    languages.mockReturnValue(['pt-BR', 'en-US']);
    render();
    expect(current()).toBe('pt');
    expect(container.textContent).toContain('Toda a música.');
  });

  it('uscendo dalla landing (accesso) <html lang> torna quello dell’app', () => {
    render();
    choose('es');
    expect(document.documentElement.getAttribute('lang')).toBe('es');
    act(() => roots.pop()?.unmount());
    expect(document.documentElement.getAttribute('lang')).toBe('it');
  });

  it('la lingua scelta resta anche se la landing viene rimontata e vince su ?lang=', () => {
    window.history.replaceState(null, '', '/?lang=fr');
    render();
    expect(current()).toBe('fr');
    choose('de');
    expect(window.location.search).toBe('?lang=de');
    act(() => roots.pop()?.unmount());
    container.remove();
    window.localStorage.clear(); // es. navigazione privata: niente storage
    render();
    expect(current()).toBe('de');
  });

  it('nelle altre lingue avvisa che l’app, dopo l’accesso, è in italiano', () => {
    render();
    expect(container.textContent).not.toContain('in Italian');
    choose('en');
    expect(container.textContent).toContain('The app itself is in Italian for now.');
  });
});

describe('LandingPage: menu lingua da tastiera', () => {
  function key(target: Element, name: string) {
    act(() => {
      target.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true }));
    });
  }

  it('frecce e Invio scelgono una lingua, Esc chiude senza cambiare', () => {
    render();
    key(trigger(), 'ArrowDown');
    let list = container.querySelector('[role="listbox"]') as HTMLElement;
    expect(list).toBeTruthy();
    expect(trigger().getAttribute('aria-expanded')).toBe('true');
    key(list, 'ArrowDown'); // da Italiano a English
    key(list, 'Enter');
    expect(current()).toBe('en');
    expect(container.textContent).toContain('All the music.');

    key(trigger(), 'ArrowDown');
    list = container.querySelector('[role="listbox"]') as HTMLElement;
    key(list, 'End');
    key(list, 'Escape');
    expect(container.querySelector('[role="listbox"]')).toBeNull();
    expect(current()).toBe('en');
  });

  it('un clic fuori chiude la tendina', () => {
    render();
    open();
    act(() => {
      document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    });
    expect(container.querySelector('[role="listbox"]')).toBeNull();
  });
});

describe('LandingPage nell’HTML del server (Google, nessun JavaScript)', () => {
  it('il primo disegno è sempre in italiano, anche con un browser in inglese', () => {
    languages.mockReturnValue(['en-US']);
    window.history.replaceState(null, '', '/?lang=en');
    const html = renderToString(<LandingPage />);
    expect(html).toContain('Tutta la musica.');
    expect(html).toContain('<h1');
    expect(html).toContain('href="/login"');
  });

  it('dopo l’idratazione arriva la lingua del visitatore', () => {
    languages.mockReturnValue(['en-US']);
    render();
    expect(current()).toBe('en');
  });
});
