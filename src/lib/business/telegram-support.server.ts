// @polsia:user-owned — l'assistenza AI di Solco anche nel bot Telegram.
// È LO STESSO agente del widget «Assistenza» del sito (runSupportAgent: Claude, poi la riserva AI
// interna, poi il proxy Polsia) con la stessa guida, le stesse regole e gli stessi limiti.
// L'account è quello collegato alla chat (TelegramAccountLink): solo così l'agente può leggere piano
// e ascolti, e solo in chat PRIVATA (in un gruppo li vedrebbero tutti). Senza collegamento risponde
// lo stesso, ma senza dati dell'account. Per continuare il discorso basta rispondere (reply) alla
// risposta del bot: il messaggio citato diventa il turno precedente.
import 'server-only';
import { runSupportAgent, type SupportUser } from '@/lib/business/solco-support-agent.server';
import {
  assessSupportQuestion,
  SUPPORT_OUT_OF_SCOPE,
  SUPPORT_TEMPORARY_ERROR,
  type SupportTurn,
  sanitizeSupportTurns,
} from '@/lib/business/solco-support-policy';
import { prisma } from '@/lib/db';

/** /assistenza (alias /aiuto, /supporto) con la domanda. */
export const SUPPORT_COMMAND = /^\/(?:assistenza|aiuto|supporto)(?:@\w+)?(?:\s+([\s\S]*))?$/i;

/** Lunghezza massima di una domanda (come il widget del sito). */
export const TELEGRAM_SUPPORT_MAX_QUESTION = 1200;
/** Tetto di un messaggio Telegram (4096) con margine. */
const TELEGRAM_TEXT_MAX = 3900;
/** Tempo massimo dell'agente dentro il webhook (maxDuration 120 s). */
const SUPPORT_DEADLINE_MS = 50_000;

export const TELEGRAM_SUPPORT_USAGE =
  '💬 Scrivimi la tua domanda su Solco (account, piani, ascolti, app) e ti rispondo.\nEs. «Come disdico Premium?» oppure /assistenza come scarico un brano?';

/** L'utente Solco collegato a questa chat, se c'è (per i dati dell'account). */
async function linkedUser(chatId: string): Promise<SupportUser> {
  try {
    const link = await prisma.telegramAccountLink.findUnique({
      where: { telegramChatId: chatId },
      select: { userId: true },
    });
    if (!link) return null;
    const user = await prisma.user.findUnique({
      where: { id: link.userId },
      select: { id: true, emailVerified: true },
    });
    return user ? { id: user.id, emailVerified: user.emailVerified === true } : null;
  } catch {
    return null;
  }
}

/** La conversazione: la risposta citata (se c'è) come turno dell'assistente, poi la domanda. */
export function telegramSupportTurns(question: string, replyToText: string | null): SupportTurn[] {
  const turns: SupportTurn[] = [];
  const previous = replyToText?.trim();
  if (previous) {
    // Il widget del sito comincia sempre con una domanda: qui il contesto citato basta da solo.
    turns.push({ role: 'user', content: '(continua la conversazione precedente)' });
    turns.push({ role: 'assistant', content: previous.slice(0, TELEGRAM_SUPPORT_MAX_QUESTION) });
  }
  turns.push({ role: 'user', content: question.slice(0, TELEGRAM_SUPPORT_MAX_QUESTION) });
  return sanitizeSupportTurns(turns);
}

/**
 * La risposta dell'assistenza per una domanda arrivata dal bot (chat privata). Mai throw; testo
 * semplice, già entro il limite di Telegram.
 */
export async function answerTelegramSupport(
  input: { chatId: string; question: string; replyToText: string | null },
  deps: {
    run?: typeof runSupportAgent;
    user?: (chatId: string) => Promise<SupportUser>;
  } = {},
): Promise<string> {
  const question = input.question.trim();
  if (!question) return TELEGRAM_SUPPORT_USAGE;
  if (assessSupportQuestion(question) === 'out_of_scope') return SUPPORT_OUT_OF_SCOPE;
  const run = deps.run ?? runSupportAgent;
  const user = await (deps.user ?? linkedUser)(input.chatId);
  let answer = '';
  try {
    await run({
      turns: telegramSupportTurns(question, input.replyToText),
      user,
      signal: AbortSignal.timeout(SUPPORT_DEADLINE_MS),
      emit: (text) => {
        answer += text;
      },
    });
  } catch {
    return SUPPORT_TEMPORARY_ERROR;
  }
  const text = answer.trim() || SUPPORT_TEMPORARY_ERROR;
  return text.length > TELEGRAM_TEXT_MAX ? `${text.slice(0, TELEGRAM_TEXT_MAX - 1)}…` : text;
}
