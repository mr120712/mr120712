// @polsia:user-owned — libreria e quota di «Crea musica con l'AI».
// Quota: creazioni al mese secondo il piano (ai-music-plans.ts). Il piano si legge dall'abbonamento
// attivo (Stripe, PayPal o in-app); un accesso Pro senza abbonamento (Solco Pro, prova) vale come
// Premium. La prenotazione di una creazione avviene sotto un lock per utente (pg_advisory_xact_lock):
// due richieste in parallelo non superano il limite. Se la generazione fallisce la prenotazione si
// toglie; una prenotazione rimasta "pending" oltre STALE_PENDING_MS (processo interrotto) non conta.
import 'server-only';
import { del, get, put } from '@vercel/blob';
import {
  AI_MUSIC_MONTHLY_CREATIONS,
  type AiMusicPlanId,
  aiMusicPlanId,
} from '@/lib/business/ai-music-plans';
import { iapGrantsAccess } from '@/lib/business/iap/entitlement.server';
import {
  getUserPayPalSubscription,
  isPayPalSubscriptionActive,
} from '@/lib/business/paypal-subscriptions.server';
import { romeMonth } from '@/lib/business/play-quota';
import {
  getUserSubscription,
  isSubscriptionActive,
} from '@/lib/business/stripe-subscriptions.server';
import {
  AI_MUSIC_KINDS,
  type AiMusicCreation,
  type AiMusicKind,
  type CreateSongRequest,
  creationTitle,
} from '@/lib/contracts/music-generation';
import { prisma } from '@/lib/db';
import { env } from '@/lib/env';

const STALE_PENDING_MS = 15 * 60 * 1000;
const PLAN_ORDER: AiMusicPlanId[] = ['family', 'premium-plus', 'premium'];
const PLAN_NAMES: Record<AiMusicPlanId, string> = {
  premium: 'Premium',
  'premium-plus': 'Premium Plus',
  family: 'Family',
};

export type AiMusicQuota = { used: number; limit: number; planName: string };

/** The best paid plan among the user's active subscriptions; Premium when none says more. */
export async function aiMusicPlanFor(userId: string, now = new Date()): Promise<AiMusicPlanId> {
  const found = new Set<AiMusicPlanId>();
  const stripe = await getUserSubscription(userId, now).catch(() => null);
  if (stripe && isSubscriptionActive(stripe, now)) {
    const id = aiMusicPlanId(stripe.planId);
    if (id) found.add(id);
  }
  const paypal = await getUserPayPalSubscription(userId, now).catch(() => null);
  if (paypal && isPayPalSubscriptionActive(paypal)) {
    const id = aiMusicPlanId(paypal.planId);
    if (id) found.add(id);
  }
  const iap = await prisma.solcoIapSubscription
    .findMany({ where: { userId }, select: { planId: true, state: true, validUntil: true } })
    .catch(() => []);
  for (const row of iap) {
    const id = aiMusicPlanId(row.planId);
    if (id && iapGrantsAccess(row, now)) found.add(id);
  }
  return PLAN_ORDER.find((id) => found.has(id)) ?? 'premium';
}

function countedWhere(userId: string, month: string, now: Date) {
  return {
    userId,
    month,
    OR: [
      { status: { in: ['ready', 'deleted'] } },
      { status: 'pending', createdAt: { gt: new Date(now.getTime() - STALE_PENDING_MS) } },
    ],
  };
}

export async function aiMusicQuota(userId: string, now = new Date()): Promise<AiMusicQuota> {
  const plan = await aiMusicPlanFor(userId, now);
  const used = await prisma.aiMusicCreation.count({
    where: countedWhere(userId, romeMonth(now), now),
  });
  return { used, limit: AI_MUSIC_MONTHLY_CREATIONS[plan], planName: PLAN_NAMES[plan] };
}

/** Reserve one creation of this month's quota, or null when it is used up. */
export async function reserveAiMusicCreation(
  userId: string,
  request: CreateSongRequest,
  now = new Date(),
): Promise<{ id: string; quota: AiMusicQuota } | null> {
  const plan = await aiMusicPlanFor(userId, now);
  const limit = AI_MUSIC_MONTHLY_CREATIONS[plan];
  const month = romeMonth(now);
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${`ai-music:${userId}`}))::text`;
    const used = await tx.aiMusicCreation.count({ where: countedWhere(userId, month, now) });
    if (used >= limit) return null;
    const row = await tx.aiMusicCreation.create({
      data: {
        userId,
        month,
        kind: request.kind,
        genre: request.genre ?? null,
        title: creationTitle(request.kind, request.genre, request.prompt),
        prompt: request.prompt,
        lyrics: request.lyrics || null,
        durationSeconds: request.durationSeconds,
      },
      select: { id: true },
    });
    return { id: row.id, quota: { used: used + 1, limit, planName: PLAN_NAMES[plan] } };
  });
}

/** Give the reservation back (the generation or the upload failed). */
export async function releaseAiMusicCreation(id: string) {
  await prisma.aiMusicCreation
    .deleteMany({ where: { id, status: 'pending' } })
    .catch(() => undefined);
}

function blobToken() {
  return env.BLOB_READ_WRITE_TOKEN || undefined;
}

export function aiMusicStorageConfigured() {
  return Boolean(blobToken());
}

/** Store the audio privately and mark the creation ready. */
export async function storeAiMusicCreation(
  id: string,
  userId: string,
  audio: Uint8Array,
  mimeType: string,
): Promise<AiMusicCreation | null> {
  const token = blobToken();
  if (!token) return null;
  const blob = await put(`ai-music/${userId}/${id}.mp3`, Buffer.from(audio), {
    access: 'private',
    token,
    addRandomSuffix: true,
    contentType: mimeType,
  });
  try {
    const row = await prisma.aiMusicCreation.update({
      where: { id },
      data: { status: 'ready', blobUrl: blob.url, mimeType, byteLength: audio.byteLength },
    });
    return toCreation(row);
  } catch (error) {
    await del(blob.url, { token }).catch(() => undefined);
    throw error;
  }
}

type Row = {
  id: string;
  kind: string;
  genre: string | null;
  title: string;
  prompt: string;
  durationSeconds: number;
  createdAt: Date;
};

function toCreation(row: Row): AiMusicCreation {
  const kind = (AI_MUSIC_KINDS as readonly string[]).includes(row.kind)
    ? (row.kind as AiMusicKind)
    : 'instrumental';
  return {
    id: row.id,
    kind,
    genre: row.genre,
    title: row.title,
    prompt: row.prompt,
    durationSeconds: row.durationSeconds,
    createdAt: row.createdAt.toISOString(),
    audioUrl: `/api/music-generation/${encodeURIComponent(row.id)}/audio`,
  };
}

export async function listAiMusicCreations(userId: string, take = 100) {
  const rows = await prisma.aiMusicCreation.findMany({
    where: { userId, status: 'ready' },
    orderBy: { createdAt: 'desc' },
    take,
  });
  return rows.map(toCreation);
}

/** Open the audio of the user's own creation (Range forwarded for seeking). */
export async function openAiMusicAudio(id: string, userId: string, range: string | undefined) {
  const token = blobToken();
  if (!token) return null;
  const row = await prisma.aiMusicCreation.findFirst({
    where: { id, userId, status: 'ready' },
    select: { blobUrl: true, mimeType: true },
  });
  if (!row?.blobUrl) return null;
  const result = await get(row.blobUrl, {
    access: 'private',
    token,
    abortSignal: AbortSignal.timeout(20_000),
    ...(range ? { headers: { range } } : {}),
  }).catch(() => null);
  if (!result || result.statusCode === 304 || !result.stream) return null;
  return { stream: result.stream, headers: result.headers, mimeType: row.mimeType ?? 'audio/mpeg' };
}

/**
 * Delete the user's creation: the file goes away now, the row stays as "deleted" (without file)
 * so it keeps counting in this month's quota.
 */
export async function deleteAiMusicCreation(id: string, userId: string): Promise<boolean> {
  const row = await prisma.aiMusicCreation.findFirst({
    where: { id, userId, status: 'ready' },
    select: { blobUrl: true },
  });
  if (!row) return false;
  await prisma.aiMusicCreation.update({
    where: { id },
    data: { status: 'deleted', blobUrl: null, lyrics: null },
  });
  const token = blobToken();
  if (token && row.blobUrl) await del(row.blobUrl, { token }).catch(() => undefined);
  return true;
}
