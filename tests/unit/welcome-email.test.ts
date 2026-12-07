// @polsia:user-owned
// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/site', () => ({ siteUrl: 'https://solco.test' }));

const mocks = vi.hoisted(() => ({
  sendEmail: vi.fn(),
  createMany: vi.fn(),
  deleteMany: vi.fn(),
}));
vi.mock('@/lib/email/send', () => ({ sendEmail: mocks.sendEmail }));
vi.mock('@/lib/db', () => ({
  prisma: { welcomeEmailLog: { createMany: mocks.createMany, deleteMany: mocks.deleteMany } },
}));

import { sendWelcomeEmailOnce } from '@/lib/business/welcome-email.server';
import { welcomeEmail } from '@/lib/email/templates';

afterEach(() => {
  mocks.sendEmail.mockReset();
  mocks.createMany.mockReset();
  mocks.deleteMany.mockReset();
});

describe('welcome email (contenuto)', () => {
  it('è in italiano, non contiene un nome e porta all’app', () => {
    const content = welcomeEmail({ appUrl: 'https://solco.test' });
    expect(content.subject).toContain('Benvenuto su Solco');
    expect(content.html).toContain('Benvenuto su Solco');
    expect(content.html).toContain('https://solco.test');
    // Nessun segnaposto di nome: come l'email di verifica, non si firma col nome di chi si registra.
    expect(content.html).not.toMatch(/\{name\}|undefined|null/);
  });
});

describe('sendWelcomeEmailOnce', () => {
  it('invia una volta quando l’email è reale e verificata', async () => {
    mocks.createMany.mockResolvedValue({ count: 1 });
    mocks.sendEmail.mockResolvedValue({ id: '42' });

    await sendWelcomeEmailOnce({ id: 'u1', email: 'a@example.test', emailVerified: true });

    expect(mocks.createMany).toHaveBeenCalledWith({
      data: [{ userId: 'u1' }],
      skipDuplicates: true,
    });
    expect(mocks.sendEmail).toHaveBeenCalledWith(
      expect.objectContaining({ to: 'a@example.test', subject: expect.stringContaining('Solco') }),
    );
    expect(mocks.deleteMany).not.toHaveBeenCalled();
  });

  it('non invia se l’email non è verificata', async () => {
    await sendWelcomeEmailOnce({ id: 'u1', email: 'a@example.test', emailVerified: false });
    expect(mocks.createMany).not.toHaveBeenCalled();
    expect(mocks.sendEmail).not.toHaveBeenCalled();
  });

  it('non invia all’indirizzo provvisorio di un account col telefono', async () => {
    await sendWelcomeEmailOnce({
      id: 'u1',
      email: '393331234567@telefono.solcomusic.invalid',
      emailVerified: true,
    });
    expect(mocks.createMany).not.toHaveBeenCalled();
    expect(mocks.sendEmail).not.toHaveBeenCalled();
  });

  it('non invia due volte: se il marcatore esiste già, esce', async () => {
    mocks.createMany.mockResolvedValue({ count: 0 });
    await sendWelcomeEmailOnce({ id: 'u1', email: 'a@example.test', emailVerified: true });
    expect(mocks.sendEmail).not.toHaveBeenCalled();
  });

  it('se l’invio fallisce, libera il marcatore per un retry futuro e non lancia', async () => {
    mocks.createMany.mockResolvedValue({ count: 1 });
    mocks.sendEmail.mockRejectedValue(new Error('email proxy send failed: 503'));
    mocks.deleteMany.mockResolvedValue({ count: 1 });

    await expect(
      sendWelcomeEmailOnce({ id: 'u1', email: 'a@example.test', emailVerified: true }),
    ).resolves.toBeUndefined();
    expect(mocks.deleteMany).toHaveBeenCalledWith({ where: { userId: 'u1' } });
  });

  it('destinatario soppresso (id vuoto): libera il marcatore', async () => {
    mocks.createMany.mockResolvedValue({ count: 1 });
    mocks.sendEmail.mockResolvedValue({ id: '' });
    mocks.deleteMany.mockResolvedValue({ count: 1 });

    await sendWelcomeEmailOnce({ id: 'u1', email: 'a@example.test', emailVerified: true });
    expect(mocks.deleteMany).toHaveBeenCalledWith({ where: { userId: 'u1' } });
  });
});
