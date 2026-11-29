// @polsia:user-owned — client del Claude bridge (ops/artex/claude-bridge) per «Solco AI».
// Il bridge parla l'API Messages di Anthropic e risponde con l'abbonamento Claude del proprietario;
// dall'esterno si raggiunge solo da CLAUDE_BRIDGE_URL (Caddy sul VPS) con la chiave
// CLAUDE_BRIDGE_KEY (= BRIDGE_PUBLIC_API_KEY sul VPS). Non logga mai la chiave, le domande o le
// risposte.
import 'server-only';
import type { BridgeMessage } from '@/lib/contracts/claude-bridge';

/** The bridge maps every model to its own tier (BRIDGE_MODEL_OVERRIDE); this is the request's. */
const DEFAULT_MODEL = 'claude-haiku-4-5';
const MAX_TOKENS = 1_500;
// Under the route's 120 s limit; the CLI backend can be slow on a cold start.
const TIMEOUT_MS = 100_000;

const SYSTEM_PROMPT = [
  'Sei Solco AI, l’assistente degli abbonati Premium di Solco (solcomusic.online), un servizio',
  'di musica. Rispondi nella lingua dell’utente (di solito l’italiano), in modo chiaro e conciso.',
  'Puoi parlare di musica, artisti, generi, storia della musica, playlist e di qualsiasi altro',
  'argomento utile. Non inventare fatti: se non sei sicuro, dillo. Non hai accesso a strumenti,',
  'file o Internet.',
].join(' ');

type BridgeConfig = { url: string; key: string; model: string };

export function claudeBridgeConfig(
  env: Record<string, string | undefined> = process.env,
): BridgeConfig | null {
  const url = env.CLAUDE_BRIDGE_URL?.trim().replace(/\/+$/, '');
  const key = env.CLAUDE_BRIDGE_KEY?.trim();
  if (!url || !key || !/^https:\/\//.test(url)) return null;
  return { url, key, model: env.CLAUDE_BRIDGE_MODEL?.trim() || DEFAULT_MODEL };
}

export type BridgeError = 'not_configured' | 'busy' | 'failed';
export type BridgeResult = { ok: true; reply: string } | { ok: false; error: BridgeError };

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** The text blocks of an Anthropic Messages response, joined. */
export function replyText(body: unknown): string | null {
  if (!isRecord(body) || !Array.isArray(body.content)) return null;
  const text = body.content
    .filter((b): b is { type: 'text'; text: string } => isRecord(b) && b.type === 'text')
    .map((b) => (typeof b.text === 'string' ? b.text : ''))
    .join('')
    .trim();
  return text || null;
}

export async function bridgeChat(
  messages: BridgeMessage[],
  fetchImpl: typeof fetch = fetch,
): Promise<BridgeResult> {
  const config = claudeBridgeConfig();
  if (!config) return { ok: false, error: 'not_configured' };
  let res: Response;
  try {
    res = await fetchImpl(`${config.url}/v1/messages`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': config.key,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: config.model,
        max_tokens: MAX_TOKENS,
        system: SYSTEM_PROMPT,
        messages,
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: 'no-store',
    });
  } catch (err) {
    // biome-ignore lint/suspicious/noConsole: server log of the failure kind only.
    console.error('claude-bridge: request failed', {
      kind: err instanceof Error ? err.name : 'unknown',
    });
    return { ok: false, error: 'failed' };
  }
  if (!res.ok) {
    // biome-ignore lint/suspicious/noConsole: server log of the status only (no body, no key).
    console.error('claude-bridge: upstream status', { status: res.status });
    if (res.status === 401 || res.status === 403) return { ok: false, error: 'not_configured' };
    if (res.status === 429 || res.status === 529 || res.status === 503) {
      return { ok: false, error: 'busy' };
    }
    return { ok: false, error: 'failed' };
  }
  const reply = replyText(await res.json().catch(() => null));
  return reply ? { ok: true, reply } : { ok: false, error: 'failed' };
}
