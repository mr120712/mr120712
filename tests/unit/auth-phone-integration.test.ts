// @polsia:user-owned
// @vitest-environment node
//
// Integrazione con better-auth VERO (database in memoria, Twilio simulato): verifica che i guardiani
// scattino sugli endpoint reali e che l'accesso col telefono crei l'account come previsto.
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { type BetterAuthOptions, betterAuth } from 'better-auth';
import { memoryAdapter } from 'better-auth/adapters/memory';
import { decryptOAuthToken, setTokenUtil } from 'better-auth/oauth2';
import { admin } from 'better-auth/plugins';
import { genericOAuth } from 'better-auth/plugins/generic-oauth';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

const mocks = vi.hoisted(() => ({
  start: vi.fn(async (_phone: string) => true),
  check: vi.fn(async (_phone: string, code: string) => code === '424242'),
  configured: true,
  consume: vi.fn(async (_action: string, _identity: string | null) => ({ allowed: true })),
  resetEmail: vi.fn(async (_input: { user: { email: string }; url: string }) => undefined),
}));

vi.mock('@/lib/business/twilio-verify.server', () => ({
  startSmsVerification: mocks.start,
  checkSmsVerification: mocks.check,
  isPhoneLoginConfigured: () => mocks.configured,
}));
vi.mock('@/lib/business/rate-limit.server', () => ({
  consumeRateLimit: mocks.consume,
  getRateLimitIdentity: (_user: string | null, headers: Headers) => {
    const ip = headers.get('x-real-ip');
    return ip ? `ip:${ip}` : null;
  },
}));
vi.mock('@/lib/business/reset-password-email.server', () => ({
  sendResetPasswordEmail: mocks.resetEmail,
}));
vi.mock('@/lib/business/verification-email.server', () => ({
  sendVerificationEmail: vi.fn(async () => undefined),
}));
vi.mock('@/lib/db', () => ({
  prisma: { user: { updateMany: vi.fn(async () => ({ count: 0 })) } },
}));
vi.mock('next/server', () => ({ after: (promise: Promise<unknown>) => promise }));

import { authConfig } from '@/lib/auth-config';
import { appleOAuthCredentials, isAppleOAuthCallback } from '@/lib/business/social-auth';

const BASE = 'http://localhost:3000';
let db: Record<string, Record<string, unknown>[]>;
let auth: ReturnType<typeof makeAuth>;

function makeAuth(
  extra: Pick<BetterAuthOptions, 'socialProviders' | 'plugins' | 'trustedOrigins'> = {},
) {
  // La configurazione vera di Solco (plugin, reset, hook), su un database in memoria.
  const { advanced: _advanced, ...config } = authConfig;
  return betterAuth({
    ...config,
    ...extra,
    // Come in src/lib/auth.ts: admin() prima dei plugin di Solco (definisce role/ban).
    plugins: [
      admin({ defaultRole: 'user', adminRoles: ['admin'] }),
      ...(config.plugins ?? []),
      ...(extra.plugins ?? []),
    ],
    database: memoryAdapter(db),
    secret: 'segreto-di-prova-lungo-almeno-32-caratteri!!',
    baseURL: BASE,
    rateLimit: { enabled: false },
  });
}

function post(path: string, body: unknown, extra: Record<string, string> = {}) {
  return auth.handler(
    new Request(`${BASE}/api/auth${path}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin: BASE,
        'x-real-ip': '203.0.113.9',
        ...extra,
      },
      body: JSON.stringify(body),
    }),
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.configured = true;
  mocks.consume.mockResolvedValue({ allowed: true });
  mocks.check.mockImplementation(async (_phone, code) => code === '424242');
  db = { user: [], session: [], account: [], verification: [] };
  auth = makeAuth();
});

afterEach(() => vi.restoreAllMocks());

describe('accesso col telefono (better-auth reale)', () => {
  it('nuovo numero: SMS via Twilio, poi account creato senza esporre il numero nel nome', async () => {
    const sent = await post('/phone-number/send-otp', { phoneNumber: '+393331234567' });
    expect(sent.status).toBe(200);
    expect(mocks.start).toHaveBeenCalledWith('+393331234567');
    expect(mocks.consume.mock.calls.map(([action]) => action)).toEqual([
      'auth.phone_otp.ip',
      'auth.phone_otp',
      'auth.phone_otp.global',
    ]);

    const verified = await post('/phone-number/verify', {
      phoneNumber: '+393331234567',
      code: '424242',
    });
    expect(verified.status).toBe(200);
    expect(verified.headers.get('set-cookie')).toMatch(/session_token=/);
    const user = db.user?.[0] as Record<string, unknown>;
    expect(user.phoneNumber).toBe('+393331234567');
    expect(user.phoneNumberVerified).toBe(true);
    expect(user.email).toBe('393331234567@telefono.solcomusic.invalid');
    expect(user.emailVerified).toBe(false);
    expect(String(user.name)).not.toMatch(/\d/);
    expect(user.role).toBe('user');

    // Secondo accesso con lo stesso numero: stesso account, nessun duplicato.
    await post('/phone-number/send-otp', { phoneNumber: '+393331234567' });
    const again = await post('/phone-number/verify', {
      phoneNumber: '+393331234567',
      code: '424242',
    });
    expect(again.status).toBe(200);
    expect(db.user).toHaveLength(1);
  });

  it('nessuno può occupare l’email provvisoria di un numero altrui', async () => {
    const squat = await post('/sign-up/email', {
      email: '393331234567@telefono.solcomusic.invalid',
      password: 'occupoIlNumero1',
      name: 'Intruso',
    });
    expect(squat.status).toBe(400);
    expect(db.user).toHaveLength(0);

    // Il titolare del numero entra normalmente.
    await post('/phone-number/send-otp', { phoneNumber: '+393331234567' });
    const owner = await post('/phone-number/verify', {
      phoneNumber: '+393331234567',
      code: '424242',
    });
    expect(owner.status).toBe(200);
    expect(db.user).toHaveLength(1);
    expect(db.user?.[0]?.phoneNumber).toBe('+393331234567');
  });

  it('nessuno può prenotare il numero di un altro registrandosi con email e password', async () => {
    // Senza il guardiano better-auth salverebbe phoneNumber dal corpo di /sign-up/email: il
    // titolare del numero, entrando col telefono, finirebbe nell'account dell'attaccante.
    const squat = await post('/sign-up/email', {
      email: 'attaccante@example.com',
      password: 'prenotoIlNumero1',
      name: 'Intruso',
      phoneNumber: '+393331234567',
    });
    expect(squat.status).toBe(400);
    expect(db.user).toHaveLength(0);

    // Né lo si aggiunge dopo, a un account già aperto.
    const signup = await post('/sign-up/email', {
      email: 'attaccante@example.com',
      password: 'prenotoIlNumero1',
      name: 'Intruso',
    });
    expect(signup.status).toBe(200);
    const cookie = (signup.headers.get('set-cookie') ?? '').split(';')[0] ?? '';
    const update = await post('/update-user', { phoneNumber: '+393331234567' }, { cookie });
    expect(update.status).toBe(400);
    expect(db.user?.[0]?.phoneNumber ?? null).toBeNull();

    // Il titolare entra col telefono in un account suo, nuovo.
    await post('/phone-number/send-otp', { phoneNumber: '+393331234567' });
    const owner = await post('/phone-number/verify', {
      phoneNumber: '+393331234567',
      code: '424242',
    });
    expect(owner.status).toBe(200);
    expect(db.user).toHaveLength(2);
    const phoneUser = db.user?.find((user) => user.phoneNumber === '+393331234567');
    expect(phoneUser?.email).toBe('393331234567@telefono.solcomusic.invalid');
  });

  it('SMS non partito: errore subito, nessun "codice inviato"', async () => {
    mocks.start.mockResolvedValueOnce(false);
    const res = await post('/phone-number/send-otp', { phoneNumber: '+393331234567' });
    expect(res.status).toBe(502);
    expect(((await res.json()) as { code?: string }).code).toBe('SMS_NOT_SENT');
  });

  it('codice sbagliato: nessun account, nessuna sessione', async () => {
    const res = await post('/phone-number/verify', {
      phoneNumber: '+393331234567',
      code: '000000',
    });
    expect(res.status).toBe(400);
    expect(res.headers.get('set-cookie') ?? '').not.toMatch(/session_token=/);
    expect(db.user).toHaveLength(0);
    expect(db.session).toHaveLength(0);
  });

  it('numero non E.164: rifiutato prima di Twilio e dei limiti', async () => {
    const res = await post('/phone-number/send-otp', { phoneNumber: '3331234567' });
    expect(res.status).toBe(400);
    expect(mocks.start).not.toHaveBeenCalled();
    expect(mocks.consume).not.toHaveBeenCalled();
  });

  it('oltre il limite: 429 e nessun SMS', async () => {
    mocks.consume.mockResolvedValueOnce({
      allowed: false,
      retryAfterSeconds: 60,
      status: 429,
      error: 'rate_limited',
      message: 'Hai raggiunto il limite per questa azione. Riprova tra 60 secondi.',
    } as never);
    const res = await post('/phone-number/send-otp', { phoneNumber: '+393331234567' });
    expect(res.status).toBe(429);
    expect(mocks.start).not.toHaveBeenCalled();
  });

  it('Twilio non configurato: endpoint del telefono chiusi', async () => {
    mocks.configured = false;
    expect((await post('/phone-number/send-otp', { phoneNumber: '+393331234567' })).status).toBe(
      404,
    );
    expect(mocks.start).not.toHaveBeenCalled();
  });

  it('endpoint non usati chiusi: reset password via SMS, login telefono+password, collegamento', async () => {
    const victim = { phoneNumber: '+393331234567' };
    expect((await post('/phone-number/request-password-reset', victim)).status).toBe(404);
    expect(
      (
        await post('/phone-number/reset-password', {
          ...victim,
          otp: '123456',
          newPassword: 'presaDiPossesso1',
        })
      ).status,
    ).toBe(404);
    expect((await post('/sign-in/phone-number', { ...victim, password: 'x' })).status).toBe(404);
    expect(
      (await post('/phone-number/verify', { ...victim, code: '424242', updatePhoneNumber: true }))
        .status,
    ).toBe(404);
    // Nessun codice di reset generato e conservato.
    expect(db.verification).toHaveLength(0);
  });
});

describe('recupero password (better-auth reale)', () => {
  it('email esistente: link inviato; email sconosciuta: stessa risposta, nessun invio', async () => {
    const signup = await post('/sign-up/email', {
      email: 'mario@example.com',
      password: 'vecchiaPassword1',
      name: 'Mario',
    });
    expect(signup.status).toBe(200);

    const known = await post('/request-password-reset', {
      email: 'mario@example.com',
      redirectTo: '/reimposta-password',
    });
    const unknown = await post('/request-password-reset', {
      email: 'nessuno@example.com',
      redirectTo: '/reimposta-password',
    });
    expect(known.status).toBe(200);
    expect(unknown.status).toBe(200);
    expect(await known.json()).toEqual(await unknown.json());
    expect(mocks.resetEmail).toHaveBeenCalledTimes(1);
    const url = mocks.resetEmail.mock.calls[0]?.[0].url ?? '';
    expect(url).toContain('/reset-password/');
    expect(url).toContain('callbackURL=%2Freimposta-password');
  });

  it('il token cambia la password una sola volta e chiude le sessioni', async () => {
    await post('/sign-up/email', {
      email: 'mario@example.com',
      password: 'vecchiaPassword1',
      name: 'Mario',
    });
    expect(db.session?.length ?? 0).toBeGreaterThan(0);
    await post('/request-password-reset', { email: 'mario@example.com', redirectTo: '/' });
    const token = /reset-password\/([^?]+)/.exec(
      mocks.resetEmail.mock.calls[0]?.[0].url ?? '',
    )?.[1];
    expect(token).toBeTruthy();

    const reset = await post('/reset-password', { token, newPassword: 'nuovaPassword1' });
    expect(reset.status).toBe(200);
    expect(db.session).toHaveLength(0); // revokeSessionsOnPasswordReset
    const reuse = await post('/reset-password', { token, newPassword: 'altraPassword2' });
    expect(reuse.status).toBe(400);

    expect(
      (await post('/sign-in/email', { email: 'mario@example.com', password: 'nuovaPassword1' }))
        .status,
    ).toBe(200);
    expect(
      (await post('/sign-in/email', { email: 'mario@example.com', password: 'vecchiaPassword1' }))
        .status,
    ).toBe(401);
  });

  it('il token del link non è leggibile nel database: si salva solo il suo hash', async () => {
    await post('/sign-up/email', {
      email: 'mario@example.com',
      password: 'vecchiaPassword1',
      name: 'Mario',
    });
    await post('/request-password-reset', { email: 'mario@example.com', redirectTo: '/' });
    const token =
      /reset-password\/([^?]+)/.exec(mocks.resetEmail.mock.calls[0]?.[0].url ?? '')?.[1] ?? '';
    expect(token).toBeTruthy();

    const identifiers = (db.verification ?? []).map((row) => String(row.identifier));
    const hashed = createHash('sha256').update(`reset-password:${token}`).digest('base64url');
    expect(identifiers).toContain(hashed);
    expect(identifiers.some((identifier) => identifier.includes(token))).toBe(false);

    expect((await post('/reset-password', { token, newPassword: 'nuovaPassword1' })).status).toBe(
      200,
    );
  });

  it('link inviato prima dell’hash (token in chiaro nel database): vale ancora, una volta sola', async () => {
    await post('/sign-up/email', {
      email: 'mario@example.com',
      password: 'vecchiaPassword1',
      name: 'Mario',
    });
    const userId = String(db.user?.[0]?.id ?? '');
    expect(userId).toBeTruthy();
    const now = Date.now();
    db.verification?.push({
      id: 'vecchio-link',
      identifier: 'reset-password:tokenDiPrimaInChiaro',
      value: userId,
      expiresAt: new Date(now + 60 * 60 * 1000),
      createdAt: new Date(now),
      updatedAt: new Date(now),
    });

    const reset = await post('/reset-password', {
      token: 'tokenDiPrimaInChiaro',
      newPassword: 'nuovaPassword1',
    });
    expect(reset.status).toBe(200);
    const reuse = await post('/reset-password', {
      token: 'tokenDiPrimaInChiaro',
      newPassword: 'altraPassword2',
    });
    expect(reuse.status).toBe(400);
  });

  it('redirect esterno nel link di reset: rifiutato', async () => {
    const res = await post('/request-password-reset', {
      email: 'mario@example.com',
      redirectTo: 'https://evil.example/rubare',
    });
    expect(res.status).toBeGreaterThanOrEqual(400);
    expect(mocks.resetEmail).not.toHaveBeenCalled();
  });

  it('troppe richieste dallo stesso IP: 429', async () => {
    mocks.consume.mockResolvedValueOnce({
      allowed: false,
      retryAfterSeconds: 60,
      status: 429,
      error: 'rate_limited',
      message: 'Hai raggiunto il limite per questa azione. Riprova tra 60 secondi.',
    } as never);
    const res = await post('/request-password-reset', { email: 'a@b.it', redirectTo: '/' });
    expect(res.status).toBe(429);
  });
});

describe('token OAuth nel database (better-auth reale)', () => {
  /** Il contesto vero dell'istanza, col tipo che chiedono le utilità sui token. */
  async function tokenContext() {
    return (await auth.$context) as unknown as Parameters<typeof setTokenUtil>[1];
  }

  it('Google/Apple: i token si salvano cifrati e si rileggono uguali', async () => {
    const context = await tokenContext();
    const stored = await setTokenUtil('ya29.token-di-prova', context);
    expect(typeof stored).toBe('string');
    expect(stored).not.toContain('ya29');
    expect(await decryptOAuthToken(stored as string, context)).toBe('ya29.token-di-prova');
  });

  it('Google usa il nuovo endpoint di accesso e conserva il callback registrato', async () => {
    const callback = `${BASE}/api/auth/oauth2/callback/google`;
    auth = makeAuth({
      plugins: [
        genericOAuth({
          config: [
            {
              providerId: 'google',
              clientId: 'test-client',
              clientSecret: 'test-secret',
              authorizationUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
              tokenUrl: 'https://oauth2.googleapis.com/token',
              redirectURI: callback,
              scopes: ['openid', 'email', 'profile'],
              pkce: true,
            },
          ],
        }),
      ],
    });

    const response = await post('/sign-in/social', { provider: 'google', callbackURL: '/' });
    expect(response.status).toBe(200);
    const { url } = await response.json();
    const authorization = new URL(url);
    expect(authorization.origin).toBe('https://accounts.google.com');
    expect(authorization.searchParams.get('redirect_uri')).toBe(callback);
    expect(authorization.searchParams.get('code_challenge')).toBeTruthy();
  });

  it('Apple completa il callback form_post e apre la sessione dopo lo scambio del codice', async () => {
    const clientId = 'online.solcomusic.web';
    const appleOrigin = 'https://appleid.apple.com';
    auth = makeAuth({
      socialProviders: { apple: appleOAuthCredentials(clientId, 'test-apple-secret') },
      trustedOrigins: (request) => (isAppleOAuthCallback(request) ? [appleOrigin] : []),
    });

    const start = await post('/sign-in/social', { provider: 'apple', callbackURL: '/' });
    expect(start.status).toBe(200);
    const authorization = new URL((await start.json()).url);
    expect(authorization.origin).toBe(appleOrigin);
    expect(authorization.searchParams.get('client_id')).toBe(clientId);
    expect(authorization.searchParams.get('response_mode')).toBe('form_post');
    const callback = authorization.searchParams.get('redirect_uri');
    const state = authorization.searchParams.get('state');
    expect(callback).toBe(`${BASE}/api/auth/callback/apple`);
    expect(state).toBeTruthy();

    const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
    const kid = 'apple-test-key';
    const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
    const now = Math.floor(Date.now() / 1000);
    const unsigned = `${encode({ alg: 'RS256', kid })}.${encode({
      iss: appleOrigin,
      aud: clientId,
      sub: 'apple-member-test',
      email: 'apple@example.test',
      email_verified: 'true',
      iat: now,
      exp: now + 300,
    })}`;
    const token = `${unsigned}.${sign('RSA-SHA256', Buffer.from(unsigned), privateKey).toString('base64url')}`;
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url === `${appleOrigin}/auth/token`) {
        return Response.json({
          id_token: token,
          access_token: 'test-access-token',
          token_type: 'Bearer',
        });
      }
      if (url === `${appleOrigin}/auth/keys`) {
        return Response.json({
          keys: [{ ...publicKey.export({ format: 'jwk' }), kid, alg: 'RS256' }],
        });
      }
      throw new Error('Unexpected network request in Apple sign-in test');
    });
    const form = await auth.handler(
      new Request(callback!, {
        method: 'POST',
        headers: { origin: appleOrigin, 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ code: 'test-apple-code', state: state! }),
      }),
    );
    expect(form.status).toBe(302);
    const redirect = form.headers.get('location')!;
    expect(new URL(redirect).pathname).toBe('/api/auth/callback/apple');
    const cookies = start.headers
      .getSetCookie()
      .map((cookie) => cookie.split(';')[0])
      .join('; ');
    const completed = await auth.handler(new Request(redirect, { headers: { cookie: cookies } }));
    expect(completed.status).toBe(302);
    expect(new URL(completed.headers.get('location')!, BASE).pathname).toBe('/');
    expect(completed.headers.get('set-cookie')).toMatch(/session_token=/);
    expect(db.user?.[0]).toMatchObject({ email: 'apple@example.test', emailVerified: true });
    expect(db.account?.[0]).toMatchObject({ providerId: 'apple', accountId: 'apple-member-test' });
    expect(fetchSpy.mock.calls.map(([input]) => String(input))).toContain(
      `${appleOrigin}/auth/token`,
    );
  });

  it('Apple: nessun accesso «portando» un id token, solo il flusso con redirect', async () => {
    auth = makeAuth({
      socialProviders: { apple: appleOAuthCredentials('online.solcomusic.web', 'segreto-apple') },
    });
    const fetchSpy = vi.spyOn(globalThis, 'fetch');

    const res = await post('/sign-in/social', {
      provider: 'apple',
      idToken: { token: 'intestazione.contenuto.firma' },
    });

    expect(res.status).toBe(404);
    expect(db.session ?? []).toHaveLength(0);
    expect(db.user ?? []).toHaveLength(0);
    // Rifiutato prima di scaricare le chiavi di Apple: il percorso è proprio chiuso.
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('righe salvate prima della cifratura: il token in chiaro si legge così com’è', async () => {
    const context = await tokenContext();
    expect(await decryptOAuthToken('ya29.vecchio-in-chiaro', context)).toBe(
      'ya29.vecchio-in-chiaro',
    );
    expect(await decryptOAuthToken('1//refresh-vecchio-in-chiaro', context)).toBe(
      '1//refresh-vecchio-in-chiaro',
    );
  });
});
