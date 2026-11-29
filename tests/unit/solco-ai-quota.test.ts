// @polsia:user-owned
// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  user: null as null | { id: string; email: string; emailVerified: boolean },
  premium: false,
  identities: new Map<string, string>(), // userId -> digest
  uses: new Set<string>(),
}));

vi.mock('server-only', () => ({}));
vi.mock('@/lib/require-auth', () => ({ getSessionUser: async () => state.user }));
vi.mock('@/lib/business/premium-access.server', () => ({
  hasPremiumAccess: async () => state.premium,
}));
vi.mock('@/lib/db', () => {
  const byDigest = (digest: string) =>
    [...state.identities].find(([, d]) => d === digest)?.[0] ?? null;
  const tx = {
    solcoAiIdentity: {
      findUnique: async ({ where }: { where: { userId?: string; identityDigest?: string } }) => {
        if (where.userId) {
          const d = state.identities.get(where.userId);
          return d ? { userId: where.userId, identityDigest: d } : null;
        }
        const owner = byDigest(where.identityDigest ?? '');
        return owner ? { userId: owner, identityDigest: where.identityDigest } : null;
      },
      createMany: async ({ data }: { data: Array<{ userId: string; identityDigest: string }> }) => {
        const [row] = data;
        if (!row || state.identities.has(row.userId) || byDigest(row.identityDigest)) {
          return { count: 0 };
        }
        state.identities.set(row.userId, row.identityDigest);
        return { count: 1 };
      },
      update: async ({
        where,
        data,
      }: {
        where: { userId: string };
        data: { identityDigest: string };
      }) => {
        if (byDigest(data.identityDigest))
          throw Object.assign(new Error('unique'), { code: 'P2002' });
        state.identities.set(where.userId, data.identityDigest);
        return {};
      },
    },
    solcoAiUse: {
      createMany: async ({
        data,
      }: {
        data: Array<{ userId: string; month: string; slot: number }>;
      }) => {
        const [row] = data;
        const key = `${row?.userId}:${row?.month}:${row?.slot}`;
        if (state.uses.has(key)) return { count: 0 };
        state.uses.add(key);
        return { count: 1 };
      },
      findUniqueOrThrow: async ({
        where,
      }: {
        where: { userId_month_slot: { userId: string; month: string; slot: number } };
      }) => {
        const k = where.userId_month_slot;
        return { id: `${k.userId}:${k.month}:${k.slot}` };
      },
    },
  };
  return {
    prisma: {
      $transaction: async (fn: (t: typeof tx) => Promise<unknown>) => fn(tx),
      solcoAiUse: {
        deleteMany: async ({ where }: { where: { id: string } }) => {
          state.uses.delete(where.id);
          return { count: 1 };
        },
      },
    },
  };
});

import { solcoAiModelAllowed } from '@/lib/business/solco-ai-models';
import {
  AiAccessError,
  runWithSolcoAiQuota,
  verifiedMailbox,
} from '@/lib/business/solco-ai-quota.server';

const ok = async () => 'answer';

async function reason(promise: Promise<unknown>) {
  try {
    await promise;
    return 'ok';
  } catch (error) {
    return error instanceof AiAccessError ? `${error.status}:${error.reason}` : 'other';
  }
}

beforeEach(() => {
  vi.stubEnv('SOLCO_AI_IDENTITY_SECRET', 'secret');
  state.user = { id: 'u1', email: 'mario.rossi+ai@gmail.com', emailVerified: true };
  state.premium = false;
  state.identities.clear();
  state.uses.clear();
});

describe('verifiedMailbox', () => {
  it('normalizza Gmail (punti e +tag) e lascia gli altri domini', () => {
    expect(verifiedMailbox(' Mario.Rossi+ai@GMAIL.com ')).toBe('mariorossi@gmail.com');
    expect(verifiedMailbox('a.b+c@example.com')).toBe('a.b+c@example.com');
  });
});

describe('runWithSolcoAiQuota', () => {
  it('Free: due domande al mese, poi 402', async () => {
    expect(await reason(runWithSolcoAiQuota(ok))).toBe('ok');
    expect(await reason(runWithSolcoAiQuota(ok))).toBe('ok');
    expect(await reason(runWithSolcoAiQuota(ok))).toBe('402:ai_monthly_quota_reached');
  });

  it('Premium: nessuna quota e il chiamante sa che è Premium', async () => {
    state.premium = true;
    const seen = await runWithSolcoAiQuota(async (caller) => caller);
    expect(seen).toEqual({ userId: 'u1', premium: true });
    expect(state.uses.size).toBe(0);
  });

  it('una domanda fallita restituisce lo slot', async () => {
    const failing = async () => {
      throw new AiAccessError(429, 'rate_limited');
    };
    expect(await reason(runWithSolcoAiQuota(failing))).toBe('429:rate_limited');
    expect(state.uses.size).toBe(0);
  });

  it('cambiare email non blocca l’account', async () => {
    await runWithSolcoAiQuota(ok);
    state.user = { id: 'u1', email: 'nuova@example.com', emailVerified: true };
    expect(await reason(runWithSolcoAiQuota(ok))).toBe('ok');
  });

  it('la stessa casella su un secondo account va in revisione', async () => {
    await runWithSolcoAiQuota(ok);
    state.user = { id: 'u2', email: 'mariorossi@gmail.com', emailVerified: true };
    expect(await reason(runWithSolcoAiQuota(ok))).toBe('403:identity_review_required');
    // Nemmeno spostandoci sopra la propria identità.
    state.user = { id: 'u2', email: 'altra@example.com', emailVerified: true };
    await runWithSolcoAiQuota(ok);
    state.user = { id: 'u2', email: 'mario.rossi@gmail.com', emailVerified: true };
    expect(await reason(runWithSolcoAiQuota(ok))).toBe('403:identity_review_required');
  });
});

describe('solcoAiModelAllowed', () => {
  it('di base solo i modelli economici', () => {
    expect(solcoAiModelAllowed('anthropic/claude-haiku-5-5', {})).toBe(true);
    expect(solcoAiModelAllowed('anthropic/claude-sonnet-5-5', {})).toBe(true);
    expect(solcoAiModelAllowed('google/gemini-2.5-flash', {})).toBe(true);
    expect(solcoAiModelAllowed('anthropic/claude-opus-5-5', {})).toBe(false);
    expect(solcoAiModelAllowed('anthropic/claude-fable-5-2', {})).toBe(false);
    expect(solcoAiModelAllowed('google/gemini-2.5-pro', {})).toBe(false);
  });

  it('SOLCO_AI_ALLOWED_MODELS sostituisce la regola', () => {
    const env = { SOLCO_AI_ALLOWED_MODELS: 'anthropic/claude-opus-5-5, google/x' };
    expect(solcoAiModelAllowed('anthropic/claude-opus-5-5', env)).toBe(true);
    expect(solcoAiModelAllowed('anthropic/claude-haiku-5-5', env)).toBe(false);
  });
});
