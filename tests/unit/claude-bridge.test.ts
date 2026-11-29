// @polsia:user-owned
// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { bridgeChat, claudeBridgeConfig, replyText } from '@/lib/business/claude-bridge.server';
import { BridgeChatRequestSchema } from '@/lib/contracts/claude-bridge';

vi.mock('server-only', () => ({}));

const ENV = { CLAUDE_BRIDGE_URL: 'https://bridge.example.com/', CLAUDE_BRIDGE_KEY: 'k' };

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

function stubEnv(env: Record<string, string>) {
  for (const [k, v] of Object.entries(env)) vi.stubEnv(k, v);
}

describe('claudeBridgeConfig', () => {
  it('needs an https URL and a key', () => {
    expect(claudeBridgeConfig({})).toBeNull();
    expect(claudeBridgeConfig({ CLAUDE_BRIDGE_URL: 'https://b.example.com' })).toBeNull();
    expect(claudeBridgeConfig({ ...ENV, CLAUDE_BRIDGE_URL: 'http://b.example.com' })).toBeNull();
    expect(claudeBridgeConfig(ENV)).toEqual({
      url: 'https://bridge.example.com',
      key: 'k',
      model: 'claude-haiku-4-5',
    });
  });
});

describe('replyText', () => {
  it('joins the text blocks', () => {
    expect(
      replyText({
        content: [
          { type: 'text', text: 'Ciao' },
          { type: 'tool_use' },
          { type: 'text', text: '!' },
        ],
      }),
    ).toBe('Ciao!');
    expect(replyText({ content: [] })).toBeNull();
    expect(replyText(null)).toBeNull();
  });
});

describe('bridgeChat', () => {
  const messages = [{ role: 'user' as const, content: 'Ciao' }];

  it('is not configured without env', async () => {
    stubEnv({ CLAUDE_BRIDGE_URL: '', CLAUDE_BRIDGE_KEY: '' });
    const fetchImpl = vi.fn();
    expect(await bridgeChat(messages, fetchImpl)).toEqual({ ok: false, error: 'not_configured' });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('posts an Anthropic Messages request with the key and returns the reply', async () => {
    stubEnv(ENV);
    const fetchImpl = vi.fn(async () =>
      Response.json({ content: [{ type: 'text', text: 'Salve' }] }),
    );
    expect(await bridgeChat(messages, fetchImpl)).toEqual({ ok: true, reply: 'Salve' });
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://bridge.example.com/v1/messages');
    expect((init.headers as Record<string, string>)['x-api-key']).toBe('k');
    expect(JSON.parse(String(init.body)).messages).toEqual(messages);
  });

  it('maps upstream failures', async () => {
    stubEnv(ENV);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const status = (s: number) => vi.fn(async () => new Response('x', { status: s }));
    expect(await bridgeChat(messages, status(401))).toEqual({ ok: false, error: 'not_configured' });
    expect(await bridgeChat(messages, status(429))).toEqual({ ok: false, error: 'busy' });
    expect(await bridgeChat(messages, status(500))).toEqual({ ok: false, error: 'failed' });
    const boom = vi.fn(async () => {
      throw new TypeError('network');
    });
    expect(await bridgeChat(messages, boom)).toEqual({ ok: false, error: 'failed' });
  });
});

describe('BridgeChatRequestSchema', () => {
  it('requires the last turn to be the user', () => {
    expect(
      BridgeChatRequestSchema.safeParse({ messages: [{ role: 'user', content: 'a' }] }).success,
    ).toBe(true);
    expect(
      BridgeChatRequestSchema.safeParse({ messages: [{ role: 'assistant', content: 'a' }] })
        .success,
    ).toBe(false);
    expect(BridgeChatRequestSchema.safeParse({ messages: [] }).success).toBe(false);
  });
});
