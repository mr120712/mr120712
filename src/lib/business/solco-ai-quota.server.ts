// @polsia:user-owned — accesso a Solco AI (ai.solcomusic.online): Premium senza quota mensile,
// account Free con email verificata 2 domande al mese. Un'identità (HMAC dell'email normalizzata)
// appartiene a un solo account, così più account sulla stessa casella non moltiplicano la quota.
import 'server-only';
import { createHmac } from 'node:crypto';
import { romeMonth } from '@/lib/business/play-quota';
import { hasPremiumAccess } from '@/lib/business/premium-access.server';
import { prisma } from '@/lib/db';
import { getSessionUser } from '@/lib/require-auth';

export const SOLCO_AI_FREE_MONTHLY_USES = 2;

export class AiAccessError extends Error {
  constructor(
    readonly status: number,
    readonly reason: string,
  ) {
    super(reason);
  }
}

/** Gmail ignores dots and +tags: one mailbox, one identity. */
export function verifiedMailbox(email: string) {
  const address = email.trim().toLowerCase();
  const split = address.lastIndexOf('@');
  const local = address.slice(0, split);
  const domain = address.slice(split + 1);
  if (domain === 'gmail.com' || domain === 'googlemail.com') {
    const base = local.split('+')[0] ?? local;
    return `${base.replaceAll('.', '')}@gmail.com`;
  }
  return address;
}

function isUniqueViolation(error: unknown) {
  return (
    typeof error === 'object' && error !== null && (error as { code?: unknown }).code === 'P2002'
  );
}

export type SolcoAiCaller = { userId: string; premium: boolean };

/** Call from the authenticated Solcomusic server after request validation and before inference. */
export async function runWithSolcoAiQuota<T>(
  generate: (caller: SolcoAiCaller) => Promise<T>,
): Promise<T> {
  const user = await getSessionUser();
  if (!user) throw new AiAccessError(401, 'login_required');
  if (await hasPremiumAccess(user.id)) return generate({ userId: user.id, premium: true });
  if (!user.emailVerified || !user.email) throw new AiAccessError(403, 'verified_email_required');
  const secret = process.env.SOLCO_AI_IDENTITY_SECRET;
  if (!secret) throw new AiAccessError(503, 'identity_service_unavailable');
  const identityDigest = createHmac('sha256', secret)
    .update(verifiedMailbox(user.email))
    .digest('hex');
  const month = romeMonth(new Date());

  let reservation: { id: string };
  try {
    reservation = await prisma.$transaction(async (tx) => {
      // Both unique constraints are enforced by Postgres across serverless instances.
      const mine = await tx.solcoAiIdentity.findUnique({ where: { userId: user.id } });
      if (!mine) {
        await tx.solcoAiIdentity.createMany({
          data: [{ userId: user.id, identityDigest }],
          skipDuplicates: true,
        });
      } else if (mine.identityDigest !== identityDigest) {
        // The account changed its (verified) email: move its identity to the new mailbox. If the
        // new mailbox already belongs to another account the unique constraint refuses it below.
        await tx.solcoAiIdentity.update({ where: { userId: user.id }, data: { identityDigest } });
      }
      const owner = await tx.solcoAiIdentity.findUnique({ where: { identityDigest } });
      if (owner?.userId !== user.id) throw new AiAccessError(403, 'identity_review_required');
      for (let slot = 1; slot <= SOLCO_AI_FREE_MONTHLY_USES; slot++) {
        const key = { userId: user.id, month, slot };
        const claim = await tx.solcoAiUse.createMany({ data: [key], skipDuplicates: true });
        if (claim.count) {
          return tx.solcoAiUse.findUniqueOrThrow({
            where: { userId_month_slot: key },
            select: { id: true },
          });
        }
      }
      throw new AiAccessError(402, 'ai_monthly_quota_reached');
    });
  } catch (error) {
    if (isUniqueViolation(error)) throw new AiAccessError(403, 'identity_review_required');
    throw error;
  }

  try {
    return await generate({ userId: user.id, premium: false });
  } catch (error) {
    await prisma.solcoAiUse.deleteMany({ where: { id: reservation.id } });
    throw error;
  }
}
