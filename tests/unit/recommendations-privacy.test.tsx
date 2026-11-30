// @polsia:user-owned — informativa privacy: i brani consigliati («Potrebbe piacerti») non sono più
// attivi; il testo dice che cosa resta salvato e per quanto.
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('next/link', () => ({
  // biome-ignore lint/suspicious/noExplicitAny: test stub forwards whatever the page passes.
  default: ({ href, children, ...rest }: any) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

import PrivacyPage from '@/app/(custom)/privacy/page';

const text = () => {
  const root = document.createElement('div');
  root.innerHTML = renderToStaticMarkup(<PrivacyPage />);
  return (root.textContent ?? '').replace(/\s+/g, ' ');
};

describe('/privacy: brani consigliati', () => {
  it('dice che la funzione non è più attiva e che cosa resta salvato', () => {
    const content = text();
    expect(content).toContain('Brani consigliati («Potrebbe piacerti»)');
    expect(content).toContain('la funzione non è più attiva e Solco non prepara più consigli');
    expect(content).toContain('vengono cancellati entro 2 giorni, o quando cancelli la cronologia');
    expect(content).toContain('restano salvati (al massimo 300) finché non elimini l’account');
    // Nessuna promessa su funzioni rimosse.
    expect(content).not.toContain('Consigli personalizzati');
    expect(content).not.toContain('preparare i tuoi brani consigliati');
    expect(content).not.toMatch(/audius/i);
  });
});
