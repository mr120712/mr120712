// @polsia:user-owned — relay applicativo, nessun accesso al webhook o al database.
import 'server-only';
import { timingSafeEqual } from 'node:crypto';
import type {
  RtpTelegramAlertInput,
  RtpTelegramSentOutput,
  RtpTelegramVerifiedOutput,
} from '@/lib/contracts/rtp-telegram';

type Environment = Record<string, string | undefined>;
type DeliveryStatus = 'not_sent' | 'uncertain';
type TelegramMethod = 'getMe' | 'getChat' | 'sendMessage';
type TelegramReply =
  | { kind: 'response'; httpStatus: number; body: Record<string, unknown> | null }
  | { kind: 'transport'; timeout: boolean };

type RelayConfig = { token: string; chatId: number; expectedUsername: string };

export const RTP_CONNECTION_TEST_TEXT =
  'Collegamento avvisi RTP demo verificato. Raccolta esiti non ancora attiva; nessun modello addestrato.';

export class RtpTelegramRelayError extends Error {
  constructor(
    readonly httpStatus: number,
    readonly code: string,
    readonly deliveryStatus: DeliveryStatus,
    description: string,
    readonly retryAfter?: number,
  ) {
    super(description);
    this.name = 'RtpTelegramRelayError';
  }
}

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function positiveInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

function username(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const cleaned = value.replace(/^@/, '');
  return /^[A-Za-z0-9_]{5,32}$/.test(cleaned) ? cleaned : null;
}

export function rtpTelegramAuthorized(request: Request, env: Environment = process.env): boolean {
  const secret = env.RTP_TELEGRAM_RELAY_SECRET;
  if (!secret || !/^[A-Za-z0-9_-]{32,}$/.test(secret)) return false;
  const expected = Buffer.from(`Bearer ${secret}`, 'utf8');
  const supplied = Buffer.from(request.headers.get('authorization') ?? '', 'utf8');
  return supplied.length === expected.length && timingSafeEqual(supplied, expected);
}

function configuration(env: Environment): RelayConfig {
  const token = env.TELEGRAM_BOT_TOKEN?.trim();
  const configuredChat = env.RTP_TELEGRAM_CHAT_ID?.trim();
  const expectedUsername = username(env.RTP_TELEGRAM_EXPECTED_BOT_USERNAME?.trim());
  const chatId = Number(configuredChat);
  if (
    !token ||
    !/^\d+:[A-Za-z0-9_-]+$/.test(token) ||
    !configuredChat ||
    !/^[1-9]\d*$/.test(configuredChat) ||
    !positiveInteger(chatId) ||
    !expectedUsername
  ) {
    throw new RtpTelegramRelayError(
      503,
      'relay_not_configured',
      'not_sent',
      'Il relay Telegram non è configurato correttamente.',
    );
  }
  return { token, chatId, expectedUsername };
}

/** Fixed origin/methods, bounded calls, no redirects and no retries. Never log request URLs. */
async function telegramCall(
  config: RelayConfig,
  method: TelegramMethod,
  payload: Record<string, unknown>,
  fetchImpl: typeof fetch,
): Promise<TelegramReply> {
  try {
    const response = await fetchImpl(`https://api.telegram.org/bot${config.token}/${method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      redirect: 'error',
      cache: 'no-store',
      signal: AbortSignal.timeout(method === 'sendMessage' ? 8000 : 4000),
    });
    const body: unknown = await response.json();
    return { kind: 'response', httpStatus: response.status, body: record(body) ? body : null };
  } catch (error) {
    // Error messages may contain the Bot API URL/token: inspect only the error name.
    const timeout =
      error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError');
    return { kind: 'transport', timeout };
  }
}

function verifiedResult(reply: TelegramReply): Record<string, unknown> {
  if (
    reply.kind !== 'response' ||
    reply.httpStatus < 200 ||
    reply.httpStatus >= 300 ||
    reply.body?.ok !== true ||
    !record(reply.body.result)
  ) {
    throw new RtpTelegramRelayError(
      reply.kind === 'transport' && reply.timeout ? 504 : 502,
      'verification_unavailable',
      'not_sent',
      'Verifica Telegram non completata. Nessun messaggio inviato.',
    );
  }
  return reply.body.result;
}

async function verifyTarget(
  config: RelayConfig,
  fetchImpl: typeof fetch,
): Promise<RtpTelegramVerifiedOutput> {
  const bot = verifiedResult(await telegramCall(config, 'getMe', {}, fetchImpl));
  const candidates = [
    bot.username,
    ...(Array.isArray(bot.active_usernames) ? bot.active_usernames : []),
  ];
  const matchedUsername = candidates
    .map(username)
    .find((candidate) => candidate?.toLowerCase() === config.expectedUsername.toLowerCase());
  if (bot.is_bot !== true || !positiveInteger(bot.id) || !matchedUsername) {
    throw new RtpTelegramRelayError(
      503,
      'bot_identity_mismatch',
      'not_sent',
      'L’identità del bot non corrisponde a quella configurata. Nessun messaggio inviato.',
    );
  }
  const chat = verifiedResult(
    await telegramCall(config, 'getChat', { chat_id: config.chatId }, fetchImpl),
  );
  if (chat.type !== 'private' || chat.id !== config.chatId) {
    throw new RtpTelegramRelayError(
      503,
      'private_recipient_mismatch',
      'not_sent',
      'La chat privata configurata non è stata verificata. Nessun messaggio inviato.',
    );
  }
  return {
    ok: true,
    bot: { id: bot.id, username: matchedUsername },
    chat: { id: config.chatId, type: 'private' },
    read_only: true,
  };
}

export async function verifyRtpTelegramRelay(
  env: Environment = process.env,
  fetchImpl: typeof fetch = globalThis.fetch,
): Promise<RtpTelegramVerifiedOutput> {
  return verifyTarget(configuration(env), fetchImpl);
}

/**
 * One send attempt per call. The caller must persist an at-most-once outbox before POST.
 * The event ID is a correlation key, not server-side durable idempotency.
 */
export async function sendRtpTelegramAlert(
  alert: RtpTelegramAlertInput,
  env: Environment = process.env,
  fetchImpl: typeof fetch = globalThis.fetch,
): Promise<RtpTelegramSentOutput> {
  const config = configuration(env);
  await verifyTarget(config, fetchImpl);
  const text =
    alert.type === 'CONNECTION_TEST'
      ? RTP_CONNECTION_TEST_TEXT
      : `[${alert.type}]\n${alert.message}`;
  const reply = await telegramCall(
    config,
    'sendMessage',
    { chat_id: config.chatId, text, link_preview_options: { is_disabled: true } },
    fetchImpl,
  );

  if (reply.kind === 'response') {
    const body = reply.body;
    if (
      reply.httpStatus >= 200 &&
      reply.httpStatus < 300 &&
      body?.ok === true &&
      record(body.result) &&
      positiveInteger(body.result.message_id)
    ) {
      return { ok: true, result: { message_id: body.result.message_id } };
    }
    if (body?.ok === false && body.error_code === 429 && record(body.parameters)) {
      const retryAfter = body.parameters.retry_after;
      if (positiveInteger(retryAfter)) {
        throw new RtpTelegramRelayError(
          429,
          'telegram_rate_limited',
          'not_sent',
          'Telegram ha rifiutato temporaneamente l’invio per limite di frequenza.',
          retryAfter,
        );
      }
    }
    if (
      body?.ok === false &&
      positiveInteger(body.error_code) &&
      body.error_code >= 400 &&
      body.error_code < 500 &&
      body.error_code !== 429
    ) {
      throw new RtpTelegramRelayError(
        502,
        'telegram_send_rejected',
        'not_sent',
        'Telegram ha rifiutato l’invio. Nessun nuovo tentativo automatico.',
      );
    }
  }
  throw new RtpTelegramRelayError(
    reply.kind === 'transport' && reply.timeout ? 504 : 502,
    'delivery_uncertain',
    'uncertain',
    'Esito dell’invio non confermato. Il messaggio potrebbe essere stato consegnato; non ripetere automaticamente la richiesta.',
  );
}
