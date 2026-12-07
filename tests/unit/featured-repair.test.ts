// @polsia:user-owned — pulizia dei brani in evidenza: doppioni, titoli, diritti.json riparato.
// Dati ispirati allo store reale (doppioni «(2)», «(3)», titoli dei video, campi in più).
// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/db', () => ({ prisma: {} }));
vi.mock('@/lib/env', () => ({ env: {} }));
vi.mock('@/lib/admin/featured-catalog-refresh.server', () => ({
  refreshFeaturedCatalogNow: vi.fn(),
}));
vi.mock('@/lib/music/public-uploads.server', () => ({
  BOT_MP3_PREFIX: 'public-uploads/telegram/',
}));

import { appendRightsEntry } from '@/lib/business/bot-featured.server';
import {
  cleanTrackTitle,
  computeRepairPlan,
  duplicateCopies,
  repairRightsText,
  repairTitlesText,
  type StoreAudio,
} from '@/lib/business/featured-repair.server';
import { parseRightsManifest } from '@/lib/music/featured-rights.server';
import { parseHomeTrackNames } from '@/lib/music/home-track-names';

const at = new Date('2026-12-01T10:00:00Z');
const audio = (pathname: string): StoreAudio => ({
  pathname,
  url: `https://s.private.blob.vercel-storage.com/${encodeURI(pathname)}`,
  size: 1000,
  uploadedAt: at,
});

const STORE = [
  audio('Chief Keef - I Don’t Like f Lil Reese.mp3'),
  audio('Chief Keef - I Don’t Like f Lil Reese (2).mp3'),
  audio('Chief Keef - I Don’t Like f Lil Reese (3).mp3'),
  audio('ESDEEKID - MIST but its the version we all wanted (2).mp3'),
  audio('ESDEEKID - MIST but its the version we all wanted.mp3'),
  audio('Simba La Rue - TARANTELLE (Official Video).mp3'),
  audio('300+Thousand%20[6xnKHg0T2rA].mp3'),
  audio('Pop/Canzone (2).mp3'),
];

describe('doppioni', () => {
  it('cancella le copie «(n)» e tiene l’originale (o la copia più bassa)', () => {
    expect(duplicateCopies(STORE).map((d) => d.pathname)).toEqual([
      'Chief Keef - I Don’t Like f Lil Reese (2).mp3',
      'Chief Keef - I Don’t Like f Lil Reese (3).mp3',
      'ESDEEKID - MIST but its the version we all wanted (2).mp3',
    ]);
  });

  it('una sola copia «(2)» senza originale resta', () => {
    expect(duplicateCopies([audio('Pop/Canzone (2).mp3')])).toEqual([]);
  });
});

describe('titoli', () => {
  it('toglie il rumore dei video', () => {
    expect(cleanTrackTitle('TARANTELLE (Official Video)')).toBe('TARANTELLE');
    expect(cleanTrackTitle('Hot ft. Gunna (Official Audio)')).toBe('Hot ft. Gunna');
    expect(cleanTrackTitle('2 Hot 4 U (Music Video)')).toBe('2 Hot 4 U');
    expect(cleanTrackTitle('THE LIGHT (Lyric Video)')).toBe('THE LIGHT');
    expect(cleanTrackTitle('300+Thousand%20[6xnKHg0T2rA]')).toBe('300+Thousand');
    expect(cleanTrackTitle('Higuain')).toBe('Higuain');
    expect(cleanTrackTitle('Dammi solo un minuto (2014 Remaster)')).toBe(
      'Dammi solo un minuto (2014 Remaster)',
    );
  });

  it('titoli.json: voci nuove per i titoli ripuliti, via quelle dei doppioni', () => {
    const removed = new Set(['ESDEEKID - MIST but its the version we all wanted (2).mp3']);
    const before = JSON.stringify({
      versione: 1,
      brani: [
        { file: 'ESDEEKID - MIST but its the version we all wanted (2).mp3', titolo: 'MIST' },
      ],
    });
    const out = repairTitlesText(
      before,
      STORE.filter((s) => !removed.has(s.pathname)),
      removed,
    );
    const parsed = parseHomeTrackNames(out.json ?? '');
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.names.has('ESDEEKID - MIST but its the version we all wanted (2).mp3')).toBe(
      false,
    );
    expect(parsed.names.get('Simba La Rue - TARANTELLE (Official Video).mp3')).toEqual({
      title: 'TARANTELLE',
      artist: 'Simba La Rue',
    });
    expect(parsed.names.get('300+Thousand%20[6xnKHg0T2rA].mp3')?.title).toBe('300+Thousand');
  });
});

describe('diritti.json', () => {
  it('campo in più in cima (invalida TUTTO): tolto, le voci tornano valide', () => {
    const text = JSON.stringify({
      versione: 1,
      aggiornato: '2026-12-01',
      brani: [{ file: 'a.mp3', licenza: 'propria', titolare: 'Io', titolo: 'campo sbagliato' }],
    });
    expect(parseRightsManifest(text).ok).toBe(false);
    const out = repairRightsText(text, new Set());
    expect(out.status).toBe('ok');
    if (out.status !== 'ok') return;
    expect(out.changes.join(' ')).toContain('aggiornato');
    const parsed = parseRightsManifest(out.json);
    expect(parsed).toMatchObject({ ok: true, skipped: 0 });
    expect(parsed.ok && parsed.entries[0]).toEqual({
      file: 'a.mp3',
      licenza: 'propria',
      titolare: 'Io',
    });
  });

  it('toglie voci ripetute e quelle dei doppioni; non inventa mai licenza o titolare', () => {
    const text = JSON.stringify({
      versione: 1,
      brani: [
        { file: 'a.mp3', licenza: 'cc0', titolare: 'A' },
        { file: 'a.mp3', licenza: 'propria', titolare: 'B' },
        { file: 'b (2).mp3', licenza: 'cc0', titolare: 'A' },
        { file: 'c.mp3' },
      ],
    });
    const out = repairRightsText(text, new Set(['b (2).mp3']));
    expect(out.status).toBe('ok');
    if (out.status !== 'ok') return;
    expect(JSON.parse(out.json).brani).toEqual([
      { file: 'a.mp3', licenza: 'cc0', titolare: 'A' },
      { file: 'c.mp3' },
    ]);
    expect(out.incomplete).toEqual(['c.mp3']);
  });

  it('JSON rotto: non lo tocca', () => {
    expect(repairRightsText('{rotto', new Set())).toMatchObject({ status: 'unrepairable' });
  });

  it('file già a posto: nessuna modifica', () => {
    const text = JSON.stringify({
      versione: 1,
      brani: [{ file: 'a.mp3', licenza: 'cc0', titolare: 'A' }],
    });
    expect(repairRightsText(text, new Set()).status).toBe('unchanged');
  });

  it('/evidenza non porta più in avanti un campo in più in cima', () => {
    const r = appendRightsEntry(JSON.stringify({ versione: 1, nota: 'x', brani: [] }), {
      file: 'n.mp3',
      licenza: 'cc0',
      titolare: 'N',
    });
    expect(r.ok && JSON.parse(r.json)).toEqual({
      versione: 1,
      brani: [{ file: 'n.mp3', licenza: 'cc0', titolare: 'N' }],
    });
  });
});

describe('piano completo', () => {
  it('conta i dichiarati prima e dopo e chi resta senza diritti', () => {
    const plan = computeRepairPlan({
      audio: STORE,
      rightsText: JSON.stringify({
        versione: 1,
        extra: true,
        brani: [
          {
            file: 'Simba La Rue - TARANTELLE (Official Video).mp3',
            licenza: 'licenza',
            titolare: 'X',
          },
          {
            file: 'Chief Keef - I Don’t Like f Lil Reese (2).mp3',
            licenza: 'licenza',
            titolare: 'X',
          },
        ],
      }),
      titlesText: null,
    });
    expect(plan.rightsStatus).toBe('invalid');
    expect(plan.declaredBefore).toBe(0);
    expect(plan.declaredAfter).toBe(1);
    expect(plan.duplicates).toHaveLength(3);
    expect(plan.titles.map((t) => t.to)).toContain('TARANTELLE');
    expect(plan.undeclared).toHaveLength(4);
  });
});
