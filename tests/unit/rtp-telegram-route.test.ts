// @polsia:user-owned
// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/env', () => ({ env: { NEXT_PUBLIC_APP_URL: 'https://www.solcomusic.online' } }));

import { GET, maxDuration, POST } from '@/app/api/rtp/telegram/route';
import { RTP_CONNECTION_TEST_TEXT } from '@/lib/business/rtp-telegram-relay.server';
import { RtpTelegramSent, RtpTelegramVerified } from '@/lib/contracts/rtp-telegram';

const SECRET = 'test_only_RtpRelaySecret_0123456789abcdef';
const TOKEN = '123456789:test_only_TelegramBotToken';
const ORIGIN = 'https://www.solcomusic.online';
const EXPECTED_USERNAME = 'Solcomusic_boT';
const CHAT_ID = 7654321;
const BOT_ID = 123456789;
const fetchMock = vi.fn<typeof fetch>();

function alert(overrides: Record<string, unknown> = {}) {
  return {
    mode: 'demo',
    id: 'a'.repeat(64),
    type: 'ML_REVIEW',
    created_at: '2026-12-08T16:30:00+01:00',
    message: 'Segnale esplorativo da verificare.',
    ...overrides,
  };
}

function request(
  method: 'GET' | 'POST',
  body: unknown = alert(),
  headers: Record<string, string> = {},
) {
  return new Request('http://internal-host/api/rtp/telegram', {
    method,
    headers: {
      authorization: `Bearer ${SECRET}`,
      origin: ORIGIN,
      'content-type': 'application/json',
      ...headers,
    },
    ...(method === 'POST' ? { body: JSON.stringify(body) } : {}),
  });
}

function verifiedBot(overrides: Record<string, unknown> = {}) {
  return Response.json({
    ok: true,
    result: { id: BOT_ID, is_bot: true, username: EXPECTED_USERNAME, ...overrides },
  });
}

function verifiedChat(overrides: Record<string, unknown> = {}) {
  return Response.json({
    ok: true,
    result: { id: CHAT_ID, type: 'private', first_name: 'Private data not returned', ...overrides },
  });
}

function queueVerification() {
  fetchMock.mockResolvedValueOnce(verifiedBot()).mockResolvedValueOnce(verifiedChat());
}

function sentBody() {
  const call = fetchMock.mock.calls.find(([url]) => String(url).endsWith('/sendMessage'));
  expect(call).toBeDefined();
  const body = call?.[1]?.body;
  expect(typeof body).toBe('string');
  return JSON.parse(typeof body === 'string' ? body : '{}');
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal('fetch', fetchMock);
  vi.stubEnv('RTP_TELEGRAM_RELAY_SECRET', SECRET);
  vi.stubEnv('RTP_TELEGRAM_CHAT_ID', String(CHAT_ID));
  vi.stubEnv('RTP_TELEGRAM_EXPECTED_BOT_USERNAME', EXPECTED_USERNAME);
  vi.stubEnv('TELEGRAM_BOT_TOKEN', TOKEN);
  vi.stubEnv('BETTER_AUTH_TRUSTED_ORIGINS', '');
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('RTP relay guards and contract', () => {
  it('requires an exact bearer secret and refuses a short or non URL-safe configured secret', async () => {
    for (const authorization of ['', 'Bearer wrong', `Basic ${SECRET}`, `Bearer ${SECRET}extra`]) {
      expect((await GET(request('GET', undefined, { authorization }))).status).toBe(401);
    }
    for (const badSecret of ['short', 'x'.repeat(31), `${'x'.repeat(32)}+`]) {
      vi.stubEnv('RTP_TELEGRAM_RELAY_SECRET', badSecret);
      expect(
        (await GET(request('GET', undefined, { authorization: `Bearer ${badSecret}` }))).status,
      ).toBe(401);
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('checks the existing same-origin guard before auth or body consumption', async () => {
    for (const origin of ['', 'https://attacker.example', 'https://solcomusic.online']) {
      const req = request('POST', alert(), { origin, authorization: '' });
      const response = await POST(req);
      expect(response.status).toBe(403);
      expect((await response.json()).error).toBe('forbidden_origin');
      expect(req.bodyUsed).toBe(false);
    }
    const req = request('POST', alert(), { authorization: '' });
    expect((await POST(req)).status).toBe(401);
    expect(req.bodyUsed).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('rejects a caller recipient, real mode, malformed metadata, unknown type and oversized messages', async () => {
    for (const overrides of [
      { chat_id: 999 },
      { recipient: 999 },
      { token: 'injected-token' },
      { mode: 'real' },
      { id: 'not-a-digest' },
      { created_at: '2026-12-08T16:30:00' },
      { type: 'PLAY_NOW' },
      { message: '' },
      { message: 'x'.repeat(3001) },
    ]) {
      const response = await POST(request('POST', alert(overrides)));
      expect(response.status).toBe(400);
      expect((await response.json()).status).toBe('not_sent');
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('uses the 16 KiB streaming and declared body limit before any Telegram call', async () => {
    expect((await POST(request('POST', { extra: 'x'.repeat(16 * 1024) }))).status).toBe(413);
    expect(
      (await POST(request('POST', alert(), { 'content-length': String(16 * 1024 + 1) }))).status,
    ).toBe(413);
    const invalid = new Request(`${ORIGIN}/api/rtp/telegram`, {
      method: 'POST',
      headers: { origin: ORIGIN, authorization: `Bearer ${SECRET}` },
      body: '{',
    });
    expect((await POST(invalid)).status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('refuses invalid server configuration without calling Telegram', async () => {
    for (const chatId of ['-100123', '0', '@someone', '7.1', '99999999999999999999999']) {
      vi.stubEnv('RTP_TELEGRAM_CHAT_ID', chatId);
      expect((await GET(request('GET'))).status).toBe(503);
    }
    vi.stubEnv('RTP_TELEGRAM_CHAT_ID', String(CHAT_ID));
    vi.stubEnv('TELEGRAM_BOT_TOKEN', 'token/../../elsewhere');
    expect((await GET(request('GET'))).status).toBe(503);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('RTP relay identity and read-only verification', () => {
  it('GET verifies bot and private recipient, returns only identity and never sends', async () => {
    queueVerification();
    const response = await GET(request('GET'));
    expect(response.status).toBe(200);
    expect(RtpTelegramVerified.parse(await response.json())).toEqual({
      ok: true,
      bot: { id: BOT_ID, username: EXPECTED_USERNAME },
      chat: { id: CHAT_ID, type: 'private' },
      read_only: true,
    });
    expect(response.headers.get('cache-control')).toContain('no-store');
    expect(fetchMock.mock.calls.map(([url]) => String(url))).toEqual([
      `https://api.telegram.org/bot${TOKEN}/getMe`,
      `https://api.telegram.org/bot${TOKEN}/getChat`,
    ]);
    expect(JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body))).toEqual({ chat_id: CHAT_ID });
    for (const [, options] of fetchMock.mock.calls) {
      expect(options?.redirect).toBe('error');
      expect(options?.cache).toBe('no-store');
      expect(options?.signal).toBeInstanceOf(AbortSignal);
    }
    expect(maxDuration).toBe(25);
  });

  it('accepts a verified active bot username case-insensitively', async () => {
    fetchMock
      .mockResolvedValueOnce(
        verifiedBot({ username: 'other_primary_bot', active_usernames: ['solcomusic_bot'] }),
      )
      .mockResolvedValueOnce(verifiedChat());
    const response = await GET(request('GET'));
    expect(response.status).toBe(200);
    expect((await response.json()).bot.username).toBe('solcomusic_bot');
  });

  it('does not send with wrong bot identity or a non-bot account', async () => {
    for (const identity of [{ username: 'another_bot' }, { is_bot: false }]) {
      fetchMock.mockResolvedValueOnce(verifiedBot(identity));
      const response = await POST(request('POST'));
      expect(response.status).toBe(503);
      expect((await response.json()).error).toBe('bot_identity_mismatch');
    }
    expect(fetchMock.mock.calls.every(([url]) => String(url).endsWith('/getMe'))).toBe(true);
  });

  it('does not send to a channel/group or a different private chat', async () => {
    for (const chat of [{ type: 'channel' }, { type: 'group' }, { id: CHAT_ID + 1 }]) {
      fetchMock.mockResolvedValueOnce(verifiedBot()).mockResolvedValueOnce(verifiedChat(chat));
      const response = await POST(request('POST'));
      expect(response.status).toBe(503);
      expect((await response.json()).error).toBe('private_recipient_mismatch');
    }
    expect(fetchMock.mock.calls.some(([url]) => String(url).endsWith('/sendMessage'))).toBe(false);
  });

  it('does not offer retry_after when verification, rather than send, is rate-limited', async () => {
    fetchMock.mockResolvedValueOnce(
      Response.json(
        { ok: false, error_code: 429, parameters: { retry_after: 12 } },
        { status: 429 },
      ),
    );
    const response = await POST(request('POST'));
    expect(response.status).toBe(502);
    const body = await response.json();
    expect(body.status).toBe('not_sent');
    expect(body.parameters).toBeUndefined();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe('RTP relay delivery', () => {
  it('sends one plain-text alert to the configured recipient after both checks', async () => {
    queueVerification();
    fetchMock.mockResolvedValueOnce(
      Response.json({ ok: true, result: { message_id: 42, extra: 'discard' } }),
    );
    const response = await POST(
      request('POST', alert({ message: '<b>Review</b> [link](https://example.test)' })),
    );
    expect(response.status).toBe(200);
    expect(RtpTelegramSent.parse(await response.json())).toEqual({
      ok: true,
      result: { message_id: 42 },
    });
    expect(sentBody()).toEqual({
      chat_id: CHAT_ID,
      text: '[ML_REVIEW]\n<b>Review</b> [link](https://example.test)',
      link_preview_options: { is_disabled: true },
    });
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('CONNECTION_TEST uses the fixed truthful message and ignores caller text', async () => {
    queueVerification();
    fetchMock.mockResolvedValueOnce(Response.json({ ok: true, result: { message_id: 43 } }));
    const response = await POST(
      request('POST', alert({ type: 'CONNECTION_TEST', message: 'Invented trained model claim' })),
    );
    expect(response.status).toBe(200);
    expect(sentBody().text).toBe(RTP_CONNECTION_TEST_TEXT);
    expect(sentBody().text).not.toContain('Invented');
  });

  it('propagates only an explicit send rate limit and performs no retry', async () => {
    queueVerification();
    fetchMock.mockResolvedValueOnce(
      Response.json(
        {
          ok: false,
          error_code: 429,
          description: `${TOKEN} ${SECRET}`,
          parameters: { retry_after: 17 },
        },
        { status: 429 },
      ),
    );
    const response = await POST(request('POST'));
    expect(response.status).toBe(429);
    const body = await response.json();
    expect(body).toMatchObject({
      ok: false,
      error_code: 429,
      status: 'not_sent',
      parameters: { retry_after: 17 },
    });
    expect(JSON.stringify(body)).not.toContain(TOKEN);
    expect(JSON.stringify(body)).not.toContain(SECRET);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('marks send timeout uncertain without leaking the token or repeating delivery', async () => {
    queueVerification();
    const timeout = new Error(`Timeout https://api.telegram.org/bot${TOKEN}/sendMessage ${SECRET}`);
    timeout.name = 'TimeoutError';
    fetchMock.mockRejectedValueOnce(timeout);
    const response = await POST(request('POST'));
    expect(response.status).toBe(504);
    const body = await response.json();
    expect(body).toMatchObject({ ok: false, error: 'delivery_uncertain', status: 'uncertain' });
    expect(body.parameters).toBeUndefined();
    expect(JSON.stringify(body)).not.toContain(TOKEN);
    expect(JSON.stringify(body)).not.toContain(SECRET);
    expect(JSON.stringify(body)).not.toContain('api.telegram.org');
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('treats a malformed acknowledgement or upstream 5xx as uncertain', async () => {
    for (const reply of [new Response('not json'), Response.json({ ok: false }, { status: 502 })]) {
      queueVerification();
      fetchMock.mockResolvedValueOnce(reply);
      const response = await POST(request('POST'));
      expect(response.status).toBe(502);
      expect((await response.json()).status).toBe('uncertain');
    }
    expect(
      fetchMock.mock.calls.filter(([url]) => String(url).endsWith('/sendMessage')),
    ).toHaveLength(2);
  });

  it('a pre-send timeout is explicitly not_sent and exposes no secret', async () => {
    const timeout = new Error(`Connection timeout ${TOKEN}`);
    timeout.name = 'TimeoutError';
    fetchMock.mockRejectedValueOnce(timeout);
    const response = await POST(request('POST'));
    expect(response.status).toBe(504);
    const body = await response.json();
    expect(body.status).toBe('not_sent');
    expect(JSON.stringify(body)).not.toContain(TOKEN);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
