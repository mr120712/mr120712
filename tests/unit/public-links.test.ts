// @polsia:user-owned
// @vitest-environment node
import { afterEach, describe, expect, it } from 'vitest';
import { publicSiteUrl } from '@/lib/public-links';

const KEY = 'NEXT_PUBLIC_INVITE_BASE_URL';
const original = process.env[KEY];

afterEach(() => {
  if (original === undefined) Reflect.deleteProperty(process.env, KEY);
  else process.env[KEY] = original;
});

describe('indirizzo pubblico del sito', () => {
  it('di default punta a www.solcomusic.online (niente redirect dal dominio nudo)', () => {
    Reflect.deleteProperty(process.env, KEY);
    expect(publicSiteUrl()).toBe('https://www.solcomusic.online');
  });

  it('accetta un override https valido (ne usa solo l’origine)', () => {
    process.env[KEY] = 'https://solco.example/qualcosa/';
    expect(publicSiteUrl()).toBe('https://solco.example');
  });

  it('ignora override non https, con credenziali o malformati', () => {
    for (const bad of ['http://solco.example', 'https://u:p@solco.example', 'non-un-url']) {
      process.env[KEY] = bad;
      expect(publicSiteUrl()).toBe('https://www.solcomusic.online');
    }
  });
});
