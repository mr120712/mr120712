// @polsia:user-owned
// @vitest-environment node
import { afterEach, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/env', () => ({ env: { TELEGRAM_BOT_TOKEN: 'test-token' } }));

import { sendTelegramAudio } from '@/lib/business/telegram-bot.server';

afterEach(() => vi.unstubAllGlobals());

it('carica il file MP3 con sendAudio in multipart', async () => {
  const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ ok: true }));
  vi.stubGlobal('fetch', fetchMock);
  const file = new File([new Uint8Array([0x49, 0x44, 0x33])], 'brano.mp3', { type: 'audio/mpeg' });

  await expect(sendTelegramAudio('123', file, { title: 'Brano' })).resolves.toBe(true);
  const [url, options] = fetchMock.mock.calls[0] ?? [];
  expect(url).toBe('https://api.telegram.org/bottest-token/sendAudio');
  expect(options?.headers).toBeUndefined();
  const body = options?.body as FormData;
  expect(body.get('chat_id')).toBe('123');
  expect(body.get('title')).toBe('Brano');
  expect(body.get('audio')).toBe(file);
});

it('continua a inviare gli URL audio in JSON e rispetta il rifiuto di Telegram', async () => {
  const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ ok: false }));
  vi.stubGlobal('fetch', fetchMock);

  await expect(sendTelegramAudio('123', 'https://files.test/brano.mp3')).resolves.toBe(false);
  const options = fetchMock.mock.calls[0]?.[1];
  expect(options?.headers).toEqual({ 'content-type': 'application/json' });
  expect(JSON.parse(String(options?.body))).toEqual({
    chat_id: '123',
    audio: 'https://files.test/brano.mp3',
  });
});
