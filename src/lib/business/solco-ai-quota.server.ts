import 'server-only';
import { createHmac } from 'node:crypto';
import { getSessionUser } from '@/lib/require-auth';
import { prisma } from '@/lib/db';
import { romeMonth } from '@/lib/business/play-quota';
import { hasPremiumAccess } from '@/lib/business/premium-access.server';

export class AiAccessError extends Error {
  constructor(readonly status: number, readonly reason: string) {
    super(reason);
  }
}

function verifiedMailbox(email: string) {
  const address = email.trim().toLowerCase();
  const split = address.lastIndexOf('@');
  const domain = address.slice(split + 1);
  if (domain === 'gmail.com' || domain === 'googlemail.com') {
    return address.slice(0, split).split('+')[0].replaceAll('.', '') + '@gmail.com';
  }
  return address;
}

/** Call from the authenticated Solcomusic server after request validation and before inference. */
export async function runWithSolcoAiQuota<T>(generate: () => Promise<T>): Promise<T> {
  const user = await getSessionUser();
  if (!user) throw new AiAccessError(401, 'login_required');
  if (await hasPremiumAccess(user.id)) return generate();
  if (!user.emailVerified || !user.email) throw new AiAccessError(403, 'verified_email_required');
  const secret = process.env.SOLCO_AI_IDENTITY_SECRET;
  if (!secret) throw new AiAccessError(503, 'identity_service_unavailable');
  const identityDigest = createHmac('sha256', secret).update(verifiedMailbox(user.email)).digest('hex');
  const month = romeMonth(new Date());

  const reservation = await prisma.$transaction(async tx => {
    // Both unique constraints are enforced by Postgres across serverless instances.
    await tx.solcoAiIdentity.createMany({ data: [{ userId: user.id, identityDigest }], skipDuplicates: true });
    const owner = await tx.solcoAiIdentity.findUnique({ where: { identityDigest } });
    if (owner?.userId !== user.id) throw new AiAccessError(403, 'identity_review_required');
    for (const slot of [1, 2]) {
      const key = { userId: user.id, month, slot };
      const claim = await tx.solcoAiUse.createMany({ data: [key], skipDuplicates: true });
      if (claim.count) return tx.solcoAiUse.findUniqueOrThrow({ where: { userId_month_slot: key } });
    }
    throw new AiAccessError(402, 'ai_monthly_quota_reached');
  });

  try {
    return await generate();
  } catch (error) {
    await prisma.solcoAiUse.deleteMany({ where: { id: reservation.id } });
    throw error;
  }
}
