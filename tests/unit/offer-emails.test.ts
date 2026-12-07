// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

type Row = Record<string, unknown>;
const db = vi.hoisted(() => ({
  campaigns: [] as Row[],
  deliveries: [] as Row[],
  users: [] as Row[],
  optOuts: [] as Row[],
  premium: new Set<string>(),
}));

vi.mock('server-only', () => ({}));
vi.mock('@/lib/site', () => ({ siteUrl: 'https://solco.test' }));
vi.mock('@/lib/email/send', () => ({ sendEmail: vi.fn() }));
vi.mock('@/lib/admin/signups.server', () => ({
  activePremiumUserIds: async () => db.premium,
}));
vi.mock('@/lib/db', () => {
  function matchValue(value: unknown, cond: unknown): boolean {
    if (cond && typeof cond === 'object' && !(cond instanceof Date)) {
      const c = cond as Record<string, unknown>;
      if ('in' in c) return (c.in as unknown[]).includes(value);
      if ('lte' in c) return value instanceof Date && value <= (c.lte as Date);
      if ('lt' in c) return value instanceof Date && value < (c.lt as Date);
      if ('gte' in c) return value instanceof Date && value >= (c.gte as Date);
    }
    return value === cond;
  }
  function matches(row: Row, where: Row = {}): boolean {
    return Object.entries(where).every(([key, cond]) => {
      if (key === 'OR') return (cond as Row[]).some((sub) => matches(row, sub));
      if (key === 'campaignId_userId') return matches(row, cond as Row);
      return matchValue(row[key], cond);
    });
  }
  function table(rows: () => Row[], keyOf: (row: Row) => string) {
    return {
      findMany: async ({ where, take }: { where?: Row; take?: number } = {}) => {
        const found = rows().filter((row) => matches(row, where));
        return take ? found.slice(0, take) : found;
      },
      findUnique: async ({ where }: { where: Row }) =>
        rows().find((row) => matches(row, where)) ?? null,
      count: async ({ where }: { where?: Row } = {}) =>
        rows().filter((row) => matches(row, where)).length,
      updateMany: async ({ where, data }: { where: Row; data: Row }) => {
        const found = rows().filter((row) => matches(row, where));
        for (const row of found) Object.assign(row, data);
        return { count: found.length };
      },
      update: async ({ where, data }: { where: Row; data: Row }) => {
        const row = rows().find((r) => matches(r, where));
        if (!row) throw new Error('not found');
        return Object.assign(row, data);
      },
      createMany: async ({ data }: { data: Row[] }) => {
        let count = 0;
        for (const item of data) {
          if (rows().some((row) => keyOf(row) === keyOf(item))) continue;
          rows().push({ status: 'pending', attemptedAt: null, sentAt: null, ...item });
          count += 1;
        }
        return { count };
      },
      deleteMany: async ({ where }: { where: Row }) => {
        const keep = rows().filter((row) => !matches(row, where));
        const count = rows().length - keep.length;
        rows().splice(0, rows().length, ...keep);
        return { count };
      },
      create: async ({ data }: { data: Row }) => {
        const row = {
          id: `c${rows().length + 1}`,
          startedAt: null,
          completedAt: null,
          createdAt: new Date(),
          updatedAt: new Date(),
          ...data,
        };
        rows().push(row);
        return row;
      },
      groupBy: async () => [],
    };
  }
  return {
    prisma: {
      offerEmailCampaign: table(
        () => db.campaigns,
        (row) => String(row.id),
      ),
      offerEmailDelivery: table(
        () => db.deliveries,
        (row) => `${row.campaignId}:${row.userId}`,
      ),
      user: table(
        () => db.users,
        (row) => String(row.id),
      ),
      marketingEmailOptOut: table(
        () => db.optOuts,
        (row) => String(row.userId),
      ),
    },
  };
});

import {
  checkSchedule,
  dateToRomeLocal,
  romeLocalToDate,
  romeMidnight,
} from '@/lib/business/offer-emails';
import {
  cancelOfferCampaign,
  createOfferCampaign,
  filterAudience,
  processDueOfferEmails,
  unsubscribeToken,
  verifyUnsubscribeToken,
} from '@/lib/business/offer-emails.server';
import { OfferEmailInputSchema } from '@/lib/contracts/offer-emails';
import { offerEmail, offerParagraphs } from '@/lib/email/templates';

const ENV = { BETTER_AUTH_SECRET: 'segreto-di-prova-abbastanza-lungo' };
const NOW = new Date('2026-12-07T10:00:00Z');

function user(id: string, extra: Row = {}): Row {
  return {
    id,
    email: `${id}@example.com`,
    emailVerified: true,
    banned: false,
    banExpires: null,
    ...extra,
  };
}

function campaign(extra: Row = {}): Row {
  return {
    id: 'camp1',
    title: 'Black Friday',
    subject: 'Premium a metà prezzo',
    heading: 'Solo per te',
    body: 'Primo paragrafo.\n\nSecondo paragrafo.',
    ctaLabel: 'Scopri',
    ctaUrl: 'https://solco.test/piani',
    audience: 'all',
    status: 'scheduled',
    scheduledAt: new Date('2026-12-07T09:00:00Z'),
    startedAt: null,
    completedAt: null,
    createdAt: NOW,
    updatedAt: NOW,
    ...extra,
  };
}

beforeEach(() => {
  db.campaigns.length = 0;
  db.deliveries.length = 0;
  db.users.length = 0;
  db.optOuts.length = 0;
  db.premium = new Set();
});

describe('ora italiana', () => {
  it('converte inverno (+1) ed estate (+2)', () => {
    expect(romeLocalToDate('2026-12-10T18:00')?.toISOString()).toBe('2026-12-10T17:00:00.000Z');
    expect(romeLocalToDate('2026-07-10T18:00')?.toISOString()).toBe('2026-07-10T16:00:00.000Z');
  });

  it('fa andata e ritorno e rifiuta date impossibili', () => {
    const at = romeLocalToDate('2026-03-29T12:30');
    expect(at && dateToRomeLocal(at)).toBe('2026-03-29T12:30');
    expect(romeLocalToDate('2026-02-30T10:00')).toBeNull();
    expect(romeLocalToDate('domani')).toBeNull();
  });

  it('calcola la mezzanotte italiana', () => {
    expect(romeMidnight(new Date('2026-12-07T23:30:00Z')).toISOString()).toBe(
      '2026-12-07T23:00:00.000Z',
    );
  });

  it('vuole una data futura per programmare, non per la bozza', () => {
    expect(checkSchedule('', 'draft', NOW)).toEqual({ ok: true, at: null });
    expect(checkSchedule('', 'schedule', NOW).ok).toBe(false);
    expect(checkSchedule('2026-12-01T10:00', 'schedule', NOW).ok).toBe(false);
    expect(checkSchedule('2026-12-01T10:00', 'draft', NOW).ok).toBe(true);
    expect(checkSchedule('2026-12-08T10:00', 'schedule', NOW).ok).toBe(true);
  });
});

describe('modulo e template', () => {
  it('accetta solo link https e bottone completo', () => {
    const base = {
      title: 'a',
      subject: 'b',
      heading: 'c',
      body: 'd',
      ctaLabel: '',
      ctaUrl: '',
      audience: 'all',
      scheduledAt: '',
    };
    expect(OfferEmailInputSchema.safeParse(base).success).toBe(true);
    expect(
      OfferEmailInputSchema.safeParse({ ...base, ctaLabel: 'Vai', ctaUrl: 'javascript:alert(1)' })
        .success,
    ).toBe(false);
    expect(OfferEmailInputSchema.safeParse({ ...base, ctaLabel: 'Vai' }).success).toBe(false);
  });

  it('divide i paragrafi e mette sempre il link di disiscrizione', () => {
    expect(offerParagraphs('Uno\nriga\n\n\nDue')).toEqual(['Uno riga', 'Due']);
    const mail = offerEmail({
      subject: 'S',
      heading: '<b>Ciao</b>',
      body: 'Testo',
      unsubscribeUrl: 'https://solco.test/disiscrizione?u=1&t=x',
    });
    expect(mail.html).toContain('&lt;b&gt;Ciao&lt;/b&gt;');
    expect(mail.html).toContain('href="https://solco.test/disiscrizione?u=1&amp;t=x"');
    expect(mail.text).toContain('Disiscriviti: https://solco.test/disiscrizione?u=1&t=x');
  });
});

describe('disiscrizione', () => {
  it('accetta solo il token giusto per quell’utente', () => {
    const token = unsubscribeToken('u1', ENV.BETTER_AUTH_SECRET);
    expect(verifyUnsubscribeToken('u1', token, ENV)).toBe(true);
    expect(verifyUnsubscribeToken('u2', token, ENV)).toBe(false);
    expect(verifyUnsubscribeToken('u1', token, {})).toBe(false);
  });
});

describe('destinatari', () => {
  it('separa Free e Premium', () => {
    const users = [
      { id: 'a', email: 'a@x.it' },
      { id: 'b', email: 'b@x.it' },
    ];
    const premium = new Set(['b']);
    expect(filterAudience(users, 'free', premium).map((u) => u.id)).toEqual(['a']);
    expect(filterAudience(users, 'premium', premium).map((u) => u.id)).toEqual(['b']);
    expect(filterAudience(users, 'all', premium)).toHaveLength(2);
  });
});

describe('programmazione', () => {
  it('rifiuta di programmare nel passato', async () => {
    const result = await createOfferCampaign(
      {
        title: 'a',
        subject: 'b',
        heading: 'c',
        body: 'd',
        ctaLabel: '',
        ctaUrl: '',
        audience: 'all',
        scheduledAt: '2026-12-01T10:00',
      },
      'schedule',
      NOW,
    );
    expect(result.ok).toBe(false);
    expect(db.campaigns).toHaveLength(0);
  });
});

describe('giro di invio', () => {
  const fast = { now: NOW, env: ENV, sleep: async () => {}, deadline: Date.now() + 60_000 };

  it('invia una volta sola agli utenti giusti e chiude la campagna', async () => {
    db.users.push(
      user('u1'),
      user('u2'),
      user('nonverificato', { emailVerified: false }),
      user('bloccato', { banned: true }),
      user('telefono', { email: '393331112222@telefono.solcomusic.invalid' }),
      user('disiscritto'),
    );
    db.optOuts.push({ userId: 'disiscritto' });
    db.campaigns.push(campaign());
    const send = vi.fn(async () => ({ id: '1' }));

    const first = await processDueOfferEmails({ ...fast, send });
    expect(first.started).toBe(1);
    expect(first.sent).toBe(2);
    expect(first.completed).toBe(1);
    expect(
      send.mock.calls.map((call) => (call as unknown as [{ to: string }])[0].to).sort(),
    ).toEqual(['u1@example.com', 'u2@example.com']);
    const firstCall = (send.mock.calls[0] as unknown as [{ html: string }])[0];
    expect(firstCall.html).toContain('https://solco.test/disiscrizione?u=');
    expect(db.campaigns[0]?.status).toBe('sent');

    const second = await processDueOfferEmails({ ...fast, send });
    expect(second.sent).toBe(0);
    expect(send).toHaveBeenCalledTimes(2);
  });

  it('rispetta il limite giornaliero e continua al giro dopo', async () => {
    db.users.push(user('u1'), user('u2'), user('u3'));
    db.campaigns.push(campaign());
    const send = vi.fn(async () => ({ id: '1' }));
    const env = { ...ENV, OFFER_EMAIL_DAILY_LIMIT: '2' };

    const first = await processDueOfferEmails({ ...fast, env, send });
    expect(first.sent).toBe(2);
    expect(db.campaigns[0]?.status).toBe('sending');

    const tomorrow = new Date('2026-12-08T10:00:00Z');
    const second = await processDueOfferEmails({ ...fast, now: tomorrow, env, send });
    expect(second.sent).toBe(1);
    expect(db.campaigns[0]?.status).toBe('sent');
  });

  it('salta chi si disiscrive dopo la partenza e chi il servizio sopprime', async () => {
    db.users.push(user('u1'), user('u2'), user('u3'));
    db.campaigns.push(campaign());
    const env = { ...ENV, OFFER_EMAIL_DAILY_LIMIT: '1' };
    const send = vi.fn(async ({ to }: { to: string }) => ({ id: to.startsWith('u3') ? '' : '1' }));
    await processDueOfferEmails({ ...fast, env, send });
    db.optOuts.push({ userId: 'u2' });
    const later = await processDueOfferEmails({
      ...fast,
      now: new Date('2026-12-08T10:00:00Z'),
      env,
      send,
    });
    expect(later.skipped).toBe(2);
    expect(db.deliveries.find((d) => d.userId === 'u2')?.status).toBe('skipped');
    expect(db.campaigns[0]?.status).toBe('sent');
  });

  it('non parte prima dell’orario, né senza segreto, né se annullata', async () => {
    db.users.push(user('u1'));
    db.campaigns.push(campaign({ scheduledAt: new Date('2026-12-07T12:00:00Z') }));
    const send = vi.fn(async () => ({ id: '1' }));
    expect((await processDueOfferEmails({ ...fast, send })).started).toBe(0);
    expect((await processDueOfferEmails({ ...fast, env: {}, send })).configured).toBe(false);

    await cancelOfferCampaign('camp1', NOW);
    const later = await processDueOfferEmails({
      ...fast,
      now: new Date('2026-12-07T13:00:00Z'),
      send,
    });
    expect(later.started).toBe(0);
    expect(send).not.toHaveBeenCalled();
  });
});
