// @polsia:user-owned — campagne (link con utm_*): lettura e link dei video, campagna salvata con la
// visita, primo ascolto attribuito (dalla scheda o dalla stessa impronta del giorno) e mai scritto
// per chi non arriva da una campagna.
// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/db', () => ({ prisma: {} }));
vi.mock('@/lib/site', () => ({ siteUrl: 'https://www.solcomusic.online' }));
vi.mock('@/lib/business/rate-limit.server', () => ({
  getRateLimitIdentity: (_user: string | null, headers: Headers) => {
    const ip = headers.get('x-real-ip');
    return ip ? `ip:${ip}` : null;
  },
}));

import { recordListenStart, recordVisit } from '@/lib/admin/visitors.server';
import { campaignUrl, readCampaign } from '@/lib/campaign';
import { ListenStartBeaconSchema, SiteVisitBeaconSchema } from '@/lib/contracts/site-visit';

const NOW = new Date('2026-11-16T10:00:00.000Z');
const UTM = {
  source: 'youtube',
  medium: 'organic_video',
  campaign: 'musica-sottofondo',
  content: 'abcDEF12345',
};

function headers(extra: Record<string, string> = {}) {
  return new Headers({
    'x-real-ip': '203.0.113.7',
    'user-agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Safari/605.1',
    host: 'www.solcomusic.online',
    ...extra,
  });
}

describe('campagne: link e lettura', () => {
  it('il link di un video porta le quattro etichette e i parametri della pagina', () => {
    const url = campaignUrl('https://www.solcomusic.online', '/ascolta/sottofondo', 'abcDEF12345', {
      sessione: 'concentrazione',
    });
    expect(url).toBe(
      'https://www.solcomusic.online/ascolta/sottofondo?sessione=concentrazione&utm_source=youtube&utm_medium=organic_video&utm_campaign=musica-sottofondo&utm_content=abcDEF12345',
    );
    expect(readCampaign(new URL(url).search)).toEqual(UTM);
    expect(() => campaignUrl('https://www.solcomusic.online', '/', 'id con spazi')).toThrow();
  });

  it('senza sorgente valida non c’è campagna; i valori strani vengono scartati', () => {
    expect(readCampaign('')).toBeNull();
    expect(readCampaign('?utm_medium=organic_video')).toBeNull();
    expect(readCampaign('?utm_source=<script>')).toBeNull();
    expect(readCampaign('?utm_source=YouTube&utm_content=a%20b')).toEqual({ source: 'youtube' });
  });

  it('i contratti rifiutano etichette non valide e chiavi in più', () => {
    expect(SiteVisitBeaconSchema.safeParse({ path: '/', utm: UTM }).success).toBe(true);
    expect(SiteVisitBeaconSchema.safeParse({ path: '/', utm: { source: 'a b' } }).success).toBe(
      false,
    );
    expect(ListenStartBeaconSchema.safeParse({ source: 'radio', utm: UTM }).success).toBe(true);
    expect(ListenStartBeaconSchema.safeParse({ source: 'radio', userId: 'u1' }).success).toBe(
      false,
    );
    expect(ListenStartBeaconSchema.safeParse({ source: 'altro' }).success).toBe(false);
  });
});

describe('campagne: registrazione', () => {
  it('la visita salva le etichette; senza campagna le colonne restano vuote', async () => {
    const create = vi.fn(async (_args: { data: Record<string, unknown> }) => ({ id: 'v1' }));
    const db = { siteVisit: { create }, siteListenStart: {}, $queryRaw: vi.fn() } as never;
    await recordVisit({ path: '/ascolta/sottofondo', utm: UTM, headers: headers(), now: NOW }, db);
    await recordVisit({ path: '/', headers: headers(), now: NOW }, db);
    expect(create.mock.calls[0]?.[0].data).toMatchObject({
      path: '/ascolta/sottofondo',
      utmSource: 'youtube',
      utmMedium: 'organic_video',
      utmCampaign: 'musica-sottofondo',
      utmContent: 'abcDEF12345',
    });
    expect(create.mock.calls[1]?.[0].data).not.toHaveProperty('utmSource');
  });

  it('l’ascolto con la campagna della scheda viene scritto una volta, senza utente né indirizzo', async () => {
    const createMany = vi.fn(
      async (_args: { data: Array<Record<string, unknown>>; skipDuplicates: boolean }) => ({
        count: 1,
      }),
    );
    const findFirst = vi.fn();
    const db = {
      siteVisit: { findFirst },
      siteListenStart: { createMany },
      $queryRaw: vi.fn(),
    } as never;
    expect(
      await recordListenStart({ source: 'radio', utm: UTM, headers: headers(), now: NOW }, db),
    ).toBe('recorded');
    expect(findFirst).not.toHaveBeenCalled();
    const args = createMany.mock.calls[0]?.[0];
    expect(args?.skipDuplicates).toBe(true);
    expect(args?.data[0]).toMatchObject({
      day: '2026-11-16',
      source: 'radio',
      utmSource: 'youtube',
      utmContent: 'abcDEF12345',
    });
    expect(JSON.stringify(args)).not.toContain('203.0.113.7');
    // Secondo ascolto dello stesso visitatore nello stesso giorno: riga già presente.
    createMany.mockResolvedValueOnce({ count: 0 });
    expect(
      await recordListenStart({ source: 'radio', utm: UTM, headers: headers(), now: NOW }, db),
    ).toBe('ignored');
  });

  it('senza campagna nella scheda usa la visita di oggi con la stessa impronta; altrimenti non scrive', async () => {
    const createMany = vi.fn(async (_args: { data: Array<Record<string, unknown>> }) => ({
      count: 1,
    }));
    const findFirst = vi
      .fn()
      .mockResolvedValueOnce({
        utmSource: 'youtube',
        utmMedium: null,
        utmCampaign: null,
        utmContent: 'abcDEF12345',
      })
      .mockResolvedValueOnce(null);
    const db = {
      siteVisit: { findFirst },
      siteListenStart: { createMany },
      $queryRaw: vi.fn(),
    } as never;
    expect(await recordListenStart({ source: 'upload', headers: headers(), now: NOW }, db)).toBe(
      'recorded',
    );
    expect(createMany.mock.calls[0]?.[0].data[0]).toMatchObject({
      utmSource: 'youtube',
      utmContent: 'abcDEF12345',
    });
    expect(await recordListenStart({ source: 'upload', headers: headers(), now: NOW }, db)).toBe(
      'ignored',
    );
    expect(createMany).toHaveBeenCalledTimes(1);
  });

  it('robot e browser che chiedono di non essere tracciati non vengono scritti', async () => {
    const createMany = vi.fn();
    const db = {
      siteVisit: { findFirst: vi.fn() },
      siteListenStart: { createMany },
      $queryRaw: vi.fn(),
    } as never;
    expect(
      await recordListenStart(
        { source: 'radio', utm: UTM, headers: headers({ dnt: '1' }), now: NOW },
        db,
      ),
    ).toBe('ignored');
    expect(
      await recordListenStart(
        { source: 'radio', utm: UTM, headers: headers({ 'user-agent': 'curl/8.0' }), now: NOW },
        db,
      ),
    ).toBe('ignored');
    expect(createMany).not.toHaveBeenCalled();
  });
});
