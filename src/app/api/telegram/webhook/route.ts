// @polsia:user-owned — webhook del bot Telegram. Telegram POSTa qui gli aggiornamenti; si autentica
// con il secret header impostato in setWebhook (niente cookie/same-origin). Risposte moderne: testo
// in HTML e tastiere inline (Apri Solco come Mini App, cerca, i tuoi brani). Comandi:
//   /start <token>  → collega l'account Solco (dal deep-link) e mostra il menu
//   /start → se già collegato, il menu; altrimenti spiega come collegare
//   /help → cosa fa il bot
//   /skynet <domanda> → la chat di Skynet (sicurezza del sito): solo il proprietario, solo in privato
//   /deepseek | /ds <messaggio> → DeepSeek sul server dell'owner (via worker yt-dlp): owner, in privato
//   /ig | /instagram <descrizione> → trova creator Instagram (API ufficiale di Meta): owner, in privato
import 'server-only';
import { timingSafeEqual } from 'node:crypto';
import { after, NextResponse } from 'next/server';
import { artexPauseTask, artexStatus, askArtex } from '@/lib/business/artex-client.server';
import {
  ARTEX_CALLBACK_CONT,
  ARTEX_COMMAND,
  ARTEX_USAGE,
  artexChatMessages,
  artexChatStreamingFrame,
  artexContinuePrompt,
  artexInlineKeyboard,
  artexStopMessages,
  artexTelegramMessages,
  extractArtexConversationId,
  parseArtexCommand,
} from '@/lib/business/artex-telegram';
import {
  checkFeaturedManifests,
  EVIDENZA_COMMAND,
  EVIDENZA_USAGE,
  parseEvidenzaArgs,
  publishBotVideoAsFeatured,
} from '@/lib/business/bot-featured.server';
import {
  type BotVideoFailure,
  botVideoExperimentalEnabled,
  deleteWorkerFile,
  requestBotVideo,
  videoCommandRegex,
  workerFileName,
} from '@/lib/business/bot-video.server';
import { importBotVideoAsMp3, mp3Slug } from '@/lib/business/bot-video-mp3.server';
import { askDeepseek } from '@/lib/business/deepseek-chat.server';
import {
  DEEPSEEK_COMMAND,
  DEEPSEEK_TELEGRAM_MAX_INPUT,
  DEEPSEEK_TELEGRAM_MAX_TOKENS,
  DEEPSEEK_TELEGRAM_TIMEOUT_MS,
  DEEPSEEK_USAGE,
  deepseekFrame,
  deepseekTelegramMessages,
} from '@/lib/business/deepseek-telegram';
import {
  applyFeaturedRepair,
  previewFeaturedRepair,
  type RepairPlan,
} from '@/lib/business/featured-repair.server';
import {
  findInstagramCreators,
  suggestInstagramCreatorsWithoutApi,
} from '@/lib/business/instagram-finder.server';
import { instagramGraphConfig } from '@/lib/business/instagram-graph.server';
import {
  INSTAGRAM_COMMAND,
  INSTAGRAM_TELEGRAM_AI_TIMEOUT_MS,
  INSTAGRAM_TELEGRAM_BUDGET_MS,
  INSTAGRAM_USAGE,
  instagramFrame,
  instagramTelegramMessages,
  parseInstagramCommand,
} from '@/lib/business/instagram-telegram';
import { enforceRateLimit } from '@/lib/business/rate-limit.server';
import { readJsonLimited } from '@/lib/business/request-body.server';
import {
  answerTelegramCallback,
  copyTelegramAttachment,
  editTelegramMessage,
  escapeTelegramHtml,
  isTelegramBotConfigured,
  menuKeyboard,
  miniAppKeyboard,
  searchKeyboard,
  sendTelegramAudio,
  sendTelegramChatAction,
  sendTelegramMessage,
  sendTelegramMessageId,
  sendTelegramVideo,
  TELEGRAM_EFFECT_PARTY,
  TELEGRAM_EFFECT_THUMBS_UP,
  TELEGRAM_MENU_CALLBACKS,
  telegramMenuUrl,
} from '@/lib/business/telegram-bot.server';
import { consumeTelegramLinkChallenge } from '@/lib/business/telegram-link';
import { checkTelegramOwner } from '@/lib/business/telegram-owner.server';
import {
  doneFrame,
  finishProgress,
  withDownloadProgress,
  withLiveStatus,
  withSkynetScan,
} from '@/lib/business/telegram-progress.server';
import {
  answerTelegramSupport,
  SUPPORT_COMMAND,
  TELEGRAM_SUPPORT_USAGE,
} from '@/lib/business/telegram-support.server';
import { InstagramFinderRequestSchema } from '@/lib/contracts/instagram-finder';
import { SKYNET_CHAT_MAX_QUESTION, SKYNET_CHAT_SUGGESTIONS } from '@/lib/contracts/skynet-chat';
import { prisma } from '@/lib/db';
import { env } from '@/lib/env';
import { publicUploadsEnabled } from '@/lib/features';
import { botSearch } from '@/lib/music/bot-search.server';
import { getOwnUploadForDownload, listMyPublicUploads } from '@/lib/music/public-uploads.server';
import {
  parseOwnerCommand,
  SKYNET_COMMAND,
  telegramChatText,
  telegramChatUsage,
} from '@/lib/skynet/chat';
import { askSkynet } from '@/lib/skynet/chat.server';
import { isGcsUrl, signedReadUrl } from '@/lib/storage/blob-api.server';

export const dynamic = 'force-dynamic';
/** /cerca, /scarica, /video, /skynet fanno lavoro di rete (ricerca, file, worker, AI): margine ampio. */
// Alzato a 120s per far spazio al nuovo timeout di askArtex (110s). Gli altri
// comandi non si avvicinano nemmeno a 60s, non c'è downside.
export const maxDuration = 120;

const CONNECT_HINT = 'Apri Solco per collegare il tuo account 👇';

const HELP_TEXT =
  '<b>Solco Music</b> 🎧\n\nEcco cosa posso fare:\n• /menu — il menu con i pulsanti\n• /cerca parole — trova musica Creative Commons\n• /scarica — scarica i TUOI brani caricati su Solco\n• /assistenza domanda — l’assistenza AI di Solco (o scrivimi e basta)\n• /app — apri Solco (Mini App)\n\nTocca <b>Apri Solco</b> per aprire l’app qui dentro, come Mini App.';

const MENU_TEXT = '<b>Menu Solco</b> 🎧\nMusica gratis, radio e podcast.';

const VIDEO_ATTACHMENT_HINT =
  'Se hai il file, allegalo con la didascalia /video oppure inoltralo qui e rispondi al video con /video.';

type TelegramMediaMessage = {
  message_id?: unknown;
  video?: { file_id?: unknown };
  document?: { file_id?: unknown; mime_type?: unknown };
};

function videoAttachmentId(message: TelegramMediaMessage | undefined): number | null {
  const id = message?.message_id;
  if (typeof id !== 'number' || !Number.isSafeInteger(id) || id <= 0) return null;
  if (typeof message?.video?.file_id === 'string' && message.video.file_id) return id;
  const document = message?.document;
  return typeof document?.file_id === 'string' &&
    document.file_id &&
    typeof document.mime_type === 'string' &&
    document.mime_type.startsWith('video/')
    ? id
    : null;
}

function videoFailureMessage(outcome: BotVideoFailure): string {
  const message = `❌ Non sono riuscito a prendere il video: ${escapeTelegramHtml(outcome.detail)}.`;
  const link = outcome.youtubeLink;
  return link
    ? `${message}\n<a href="${escapeTelegramHtml(link.url).replaceAll('"', '&quot;')}">${escapeTelegramHtml(link.label)}</a>`
    : message;
}

/** Titolo/artista troncati: i campi Audius non hanno limite di lunghezza nello schema, e 5 righe
 *  intere potrebbero sforare il tetto di 4096 caratteri di sendMessage (→ 400, risposta persa). */
function clip(text: string, max = 60): string {
  return text.length <= max ? text : `${text.slice(0, max - 1)}…`;
}

/** Risultati del bot formattati per Telegram (HTML). Tutti Creative Commons, riproducibili su Solco. */
function formatSearchResults(
  query: string,
  results: Awaited<ReturnType<typeof botSearch>>,
): string {
  const lines = results.slice(0, 5).map((result, index) => {
    const n = index + 1;
    if (result.kind === 'audius') {
      return `${n}. 🎵 <b>${escapeTelegramHtml(clip(result.track.title))}</b> — ${escapeTelegramHtml(clip(result.track.artistName))}`;
    }
    if (result.kind === 'radio') {
      return `${n}. 📻 <b>${escapeTelegramHtml(clip(result.station.name))}</b> · radio`;
    }
    if (result.kind === 'podcast') {
      return `${n}. 🎙️ <b>${escapeTelegramHtml(clip(result.podcast.title))}</b> · podcast`;
    }
    return `${n}. …`;
  });
  return `🔎 <b>${escapeTelegramHtml(query)}</b>\n\n${lines.join('\n')}\n\nTutti con licenza Creative Commons. Tocca <b>Ascolta su Solco</b> per riprodurli. 🎧`;
}

async function handleUpdate(
  chatId: string,
  text: string,
  username: string | null,
  chatType: string | null,
  replyToText: string | null = null,
  attachedVideoId: number | null = null,
): Promise<void> {
  // /start <token> → collega l'account al deep-link.
  const start = /^\/start(?:@\w+)?\s+(\S+)/.exec(text);
  if (start?.[1]) {
    // Collega SOLO in chat privata: in un gruppo la chat (telegramChatId) finirebbe legata
    // all'account e poi /scarica mostrerebbe i brani del titolare a tutto il gruppo. Rifiuta.
    if (chatType !== 'private') {
      await sendTelegramMessage(
        chatId,
        'Per collegare il tuo account scrivimi in privato (apri la chat col bot), non in un gruppo.',
        { replyMarkup: miniAppKeyboard(chatType) },
      );
      return;
    }
    const userId = await consumeTelegramLinkChallenge(prisma, start[1]);
    if (!userId) {
      await sendTelegramMessage(
        chatId,
        'Codice scaduto o già usato. Rigeneralo da Solco → Impostazioni → «Collega account Telegram».',
        { replyMarkup: miniAppKeyboard(chatType) },
      );
      return;
    }
    // Una chat può essere collegata a un solo utente: libera un eventuale collegamento precedente.
    await prisma.telegramAccountLink.deleteMany({
      where: { telegramChatId: chatId, NOT: { userId } },
    });
    await prisma.telegramAccountLink.upsert({
      where: { userId },
      create: { userId, telegramChatId: chatId, telegramUsername: username },
      update: { telegramChatId: chatId, telegramUsername: username },
    });
    await sendTelegramMessage(chatId, `Account collegato! ✅\n\n${MENU_TEXT}`, {
      parseMode: 'HTML',
      replyMarkup: menuKeyboard(chatType),
    });
    return;
  }

  // /help → cosa fa il bot.
  if (/^\/help(@\w+)?$/.test(text)) {
    await sendTelegramMessage(chatId, HELP_TEXT, {
      parseMode: 'HTML',
      replyMarkup: miniAppKeyboard(chatType),
    });
    return;
  }

  // /assistenza <domanda> (alias /aiuto, /supporto) → l'assistenza AI del sito. Solo in privato: lì
  // l'agente può leggere piano e ascolti dell'account collegato, che in un gruppo vedrebbero tutti.
  const support = SUPPORT_COMMAND.exec(text);
  if (support) {
    if (chatType !== 'private') {
      await sendTelegramMessage(
        chatId,
        'Per l’assistenza scrivimi in privato: apri la chat col bot e fammi la tua domanda.',
        { replyMarkup: miniAppKeyboard(chatType) },
      );
      return;
    }
    await replyWithSupport(chatId, support[1] ?? '', replyToText);
    return;
  }

  // /menu → il menu in chat (tastiera inline con i pulsanti principali).
  if (/^\/menu(@\w+)?$/.test(text)) {
    await sendTelegramMessage(chatId, MENU_TEXT, {
      parseMode: 'HTML',
      replyMarkup: menuKeyboard(chatType),
    });
    return;
  }

  // /id → l'ID numerico di QUESTA chat e, solo in privato, l'esito del gate owner (telegram-owner.server).
  // Non elencato nel menu e non rivela nulla dei comandi riservati: chi non è owner vede solo il proprio
  // ID. L'avviso sullo username compare soltanto a chi ha GIÀ provato di essere un amministratore
  // (account admin collegato col codice monouso), quindi non dà indizi a un estraneo.
  if (/^\/id(@\w+)?$/.test(text)) {
    const check = chatType === 'private' ? await checkTelegramOwner(chatId, username) : null;
    const note = check?.owner
      ? '\n✅ Chat riconosciuta come owner.'
      : check?.reason === 'username-mismatch'
        ? '\n⚠️ Account amministratore collegato, ma questo username Telegram non è fra quelli autorizzati.'
        : '';
    await sendTelegramMessage(
      chatId,
      `ID di questa chat: <code>${escapeTelegramHtml(chatId)}</code>${note}`,
      { parseMode: 'HTML' },
    );
    return;
  }

  // /cerca <parole> → musica Creative Commons (Audius + radio + podcast), riproducibile su Solco.
  const search = /^\/(?:cerca|search|trova)(?:@\w+)?(?:\s+([\s\S]+))?$/.exec(text);
  if (search) {
    const query = (search[1] ?? '').trim().slice(0, 80);
    if (!query) {
      await sendTelegramMessage(
        chatId,
        'Uso: <b>/cerca parole</b>\nEs. <i>/cerca lofi per studiare</i>',
        { parseMode: 'HTML', replyMarkup: miniAppKeyboard(chatType) },
      );
      return;
    }
    const results = await botSearch(query);
    if (results.length === 0) {
      await sendTelegramMessage(
        chatId,
        `Nessun brano Creative Commons per «${escapeTelegramHtml(query)}». Prova altre parole.`,
        { parseMode: 'HTML' },
      );
      return;
    }
    await sendTelegramMessage(chatId, formatSearchResults(query, results), {
      parseMode: 'HTML',
      disableWebPagePreview: true,
      replyMarkup: searchKeyboard(query, chatType),
    });
    return;
  }

  // /app → apri Solco come Mini App.
  if (/^\/(?:app|apri|solco)(@\w+)?$/.test(text)) {
    await sendTelegramMessage(chatId, 'Apri Solco qui dentro, come Mini App 👇', {
      replyMarkup: miniAppKeyboard(chatType),
    });
    return;
  }

  // /scarica → i TUOI brani caricati su Solco (solo per l'utente collegato). /scarica <n> ne invia uno.
  // Niente contenuti di terzi: solo materiale dell'utente, filtrato per proprietario lato server.
  const download = /^\/(?:scarica|download)(?:@\w+)?(?:\s+(\d+))?$/.exec(text);
  if (download) {
    // SOLO in chat privata: i brani e i link dell'oggetto su Blob sono materiale privato del titolare.
    // In un gruppo (anche se la chat risultasse collegata) non si espongono a terzi. Una chat privata
    // è 1:1 con l'utente Telegram, quindi basta questo controllo.
    if (chatType !== 'private') {
      await sendTelegramMessage(
        chatId,
        'Scrivimi in privato per scaricare i tuoi brani: /scarica funziona solo nella chat col bot.',
        { replyMarkup: miniAppKeyboard(chatType) },
      );
      return;
    }
    const account = await prisma.telegramAccountLink.findUnique({
      where: { telegramChatId: chatId },
    });
    if (!account) {
      await sendTelegramMessage(chatId, CONNECT_HINT, { replyMarkup: miniAppKeyboard(chatType) });
      return;
    }
    const uploads = await listMyPublicUploads(account.userId);
    if (uploads.length === 0) {
      // Con la libreria pubblica spenta (src/lib/features.ts) non si invita a caricare nuovi brani:
      // /scarica resta solo per riprendere quelli già caricati.
      await sendTelegramMessage(
        chatId,
        publicUploadsEnabled()
          ? 'Non hai ancora caricato brani su Solco. Caricali da Solco → Pubblica, poi torna con /scarica.'
          : 'Non hai brani caricati su Solco da scaricare.',
        { replyMarkup: miniAppKeyboard(chatType) },
      );
      return;
    }
    const index = download[1] ? Number(download[1]) : 0;
    if (index === 0) {
      const lines = uploads
        .slice(0, 20)
        .map((upload, i) => `${i + 1}. ${escapeTelegramHtml(upload.title)}`);
      await sendTelegramMessage(
        chatId,
        `I tuoi brani su Solco:\n\n${lines.join('\n')}\n\nScrivi <b>/scarica numero</b> per riceverlo (es. /scarica 1).`,
        { parseMode: 'HTML' },
      );
      return;
    }
    const chosen = uploads[index - 1];
    if (!chosen) {
      await sendTelegramMessage(
        chatId,
        `Numero fuori elenco (1–${uploads.length}). Scrivi /scarica per rivedere i tuoi brani.`,
      );
      return;
    }
    const file = await getOwnUploadForDownload(account.userId, chosen.id);
    if (!file) {
      await sendTelegramMessage(chatId, 'Brano non disponibile.');
      return;
    }
    // Bucket GCS privato: Telegram scarica da un URL firmato valido un'ora.
    const audioUrl = isGcsUrl(file.blobUrl)
      ? await signedReadUrl(file.blobUrl, { expiresInSeconds: 3600 }).catch(() => null)
      : file.blobUrl;
    if (!audioUrl) {
      await sendTelegramMessage(
        chatId,
        'Brano non disponibile in questo momento: riprova tra poco.',
      );
      return;
    }
    const sent = await sendTelegramAudio(chatId, audioUrl, {
      title: file.title,
      caption: `🎵 <b>${escapeTelegramHtml(file.title)}</b> · il tuo upload su Solco`,
    });
    if (!sent) {
      // Telegram non ha potuto prendere il file dall'URL (oltre ~20MB o non raggiungibile): link diretto.
      await sendTelegramMessage(
        chatId,
        `Non riesco a inviarlo qui (forse oltre 20MB). Scaricalo da questo link (valido un'ora):\n${escapeTelegramHtml(audioUrl)}`,
        { disableWebPagePreview: true },
      );
    }
    return;
  }

  // /evidenza <link|descrizione> licenza=… titolare="…" → SEGRETO, owner-only come /video: il video
  // diventa un MP3 fra i brani in evidenza, con le voci in diritti.json e titoli.json. Stesso gate
  // di /video (funzione accesa + chat privata + owner), altrimenti SILENZIO totale.
  const evidenza = EVIDENZA_COMMAND.exec(text);
  if (evidenza) {
    if (!botVideoExperimentalEnabled() || chatType !== 'private') return;
    if (!(await checkTelegramOwner(chatId, username)).owner) return;
    await handleEvidenza(chatId, evidenza[1] ?? '');
    return;
  }

  // /video <url|descrizione> usa il worker esterno. /video su un allegato Telegram copia il file.
  // Gestito solo quando
  // la funzione è accesa (BOT_VIDEO_EXPERIMENTAL) E la chat è dell'owner (gate di telegram-owner.server:
  // ID esplicito, oppure account amministratore collegato col codice monouso): altrimenti SILENZIO
  // totale (obscuration): nessuna risposta, come se il comando non esistesse.
  const video = videoCommandRegex().exec(text);
  if (video) {
    // Obscuration: la funzione yt-dlp + AI è INVISIBILE a chi non è owner. Se non ricorrono TUTTE le
    // condizioni (feature accesa + chat privata + chat owner) → SILENZIO, nessun messaggio: non se ne
    // rivela l'esistenza né a estranei né nei gruppi (dove una risposta sarebbe visibile a tutti).
    if (!botVideoExperimentalEnabled() || chatType !== 'private') return;
    if (!(await checkTelegramOwner(chatId, username)).owner) return;
    const input = (video[1] ?? '').trim().slice(0, 500);
    if (!input && attachedVideoId === null) {
      await sendTelegramMessage(
        chatId,
        `Uso: <b>/video url o descrizione</b>\n${VIDEO_ATTACHMENT_HINT}`,
        { parseMode: 'HTML' },
      );
      return;
    }
    if (!input && attachedVideoId !== null) {
      if (!(await copyTelegramAttachment(chatId, attachedVideoId))) {
        await sendTelegramMessage(chatId, 'Telegram non ha potuto inviare il file video.');
      }
      return;
    }
    const limited = await enforceRateLimit('bot.video', `tg:${chatId}`);
    if (limited) {
      await sendTelegramMessage(chatId, 'Troppi download di fila: riprova tra poco.');
      return;
    }
    // Effetto di download: un messaggio con barra animata e fasi mentre il worker lavora, poi ✅/❌.
    const deadline = Date.now() + 110_000;
    const {
      value: outcome,
      messageId: progressId,
      elapsedMs,
    } = await withDownloadProgress(chatId, () => requestBotVideo(input));
    if (outcome.status === 'not_configured') {
      await finishProgress(
        chatId,
        progressId,
        'Funzione sperimentale non configurata: manca il worker yt-dlp (imposta <code>YTDLP_SERVICE_URL</code>).',
        { parseMode: 'HTML' },
      );
      return;
    }
    if (outcome.status === 'failed') {
      await finishProgress(chatId, progressId, videoFailureMessage(outcome), { parseMode: 'HTML' });
      return;
    }
    await finishProgress(chatId, progressId, doneFrame(elapsedMs));
    const { title, mediaUrl, ext, filesize } = outcome.result;
    if (await saveBotVideoAsMp3(chatId, outcome.result, deadline)) {
      await deleteWorkerFile(workerFileName(mediaUrl));
      return;
    }
    // Con il worker in modalità "serve" il file è ospitato dal worker e ha una dimensione nota: se è un
    // video piccolo (≤ ~20MB, il limite di Telegram per l'invio da URL) prova a mandarlo DENTRO la chat;
    // altrimenti (o se l'invio fallisce) manda il link. In modalità "extract" (filesize assente) → link.
    const videoExts = new Set(['mp4', 'mov', 'm4v', 'webm']);
    const smallVideo =
      deadline - Date.now() >= 45_000 &&
      typeof filesize === 'number' &&
      filesize > 0 &&
      filesize <= 20 * 1024 * 1024 &&
      ext !== null &&
      videoExts.has(ext.toLowerCase());
    const sent = smallVideo
      ? await sendTelegramVideo(chatId, mediaUrl, {
          caption: `🎬 <b>${escapeTelegramHtml(title)}</b>\n<i>Sperimentale</i>`,
          effectId: TELEGRAM_EFFECT_PARTY, // 🎉 all'arrivo del video (chat privata)
        })
      : false;
    if (!sent) {
      await sendTelegramMessage(
        chatId,
        `🎬 <b>${escapeTelegramHtml(title)}</b>\n${escapeTelegramHtml(mediaUrl)}\n\n<i>Sperimentale · link diretto al media.</i>`,
        { parseMode: 'HTML', disableWebPagePreview: false, effectId: TELEGRAM_EFFECT_PARTY },
      );
    }
    // Il video è già dentro Telegram: via SUBITO dal disco del worker. Se è
    // arrivato solo come LINK resta lì fino alla pulizia automatica, o il link smetterebbe di funzionare.
    if (sent) await deleteWorkerFile(workerFileName(mediaUrl));
    return;
  }

  // /deepseek <messaggio> (alias /ds) → DeepSeek-V4.1-Flash (DEEPSEEK_MODEL_ID sul worker),
  // via POST /chat del worker yt-dlp (stessa chiave di /video). Stesso gate di /skynet: solo chat
  // privata dell'owner, altrimenti SILENZIO totale. Ogni messaggio sta da solo: nessuna memoria.
  const deepseek = DEEPSEEK_COMMAND.exec(text);
  if (deepseek) {
    if (chatType !== 'private') return;
    if (!(await checkTelegramOwner(chatId, username)).owner) return;
    const message = (deepseek[1] ?? '').trim().slice(0, DEEPSEEK_TELEGRAM_MAX_INPUT);
    if (!message) {
      await sendTelegramMessage(chatId, DEEPSEEK_USAGE, { parseMode: 'HTML' });
      return;
    }
    const limited = await enforceRateLimit('admin.deepseek', `tg:${chatId}`);
    if (limited) {
      await sendTelegramMessage(chatId, 'Troppi messaggi a DeepSeek di fila: riprova tra poco.');
      return;
    }
    const { value: outcome, messageId } = await withLiveStatus(
      chatId,
      () =>
        askDeepseek(
          {
            messages: [{ role: 'user', content: message }],
            maxTokens: DEEPSEEK_TELEGRAM_MAX_TOKENS,
          },
          undefined, // process.env
          undefined, // fetch
          DEEPSEEK_TELEGRAM_TIMEOUT_MS,
        ),
      {
        frame: deepseekFrame,
        waitingText: '🐋 DeepSeek sta pensando…',
        action: 'typing',
        parseMode: 'HTML',
      },
    );
    const [first, ...rest] = deepseekTelegramMessages(outcome);
    const format = { parseMode: 'HTML', disableWebPagePreview: true } as const;
    await finishProgress(chatId, messageId, first ?? '…', format);
    for (const part of rest) await sendTelegramMessage(chatId, part, format);
    return;
  }

  // /ig <descrizione> (alias /instagram) → «Trova creator Instagram», come /admin/instagram-finder:
  // stesso gate di /deepseek (solo chat privata dell'owner, altrimenti silenzio), stesso limite.
  const instagram = INSTAGRAM_COMMAND.exec(text);
  if (instagram) {
    if (chatType !== 'private') return;
    if (!(await checkTelegramOwner(chatId, username)).owner) return;
    const parsed = InstagramFinderRequestSchema.safeParse(
      parseInstagramCommand((instagram[1] ?? '').trim()),
    );
    if (!instagram[1]?.trim() || !parsed.success) {
      await sendTelegramMessage(chatId, INSTAGRAM_USAGE, { parseMode: 'HTML' });
      return;
    }
    const config = instagramGraphConfig();
    const format = { parseMode: 'HTML', disableWebPagePreview: true } as const;
    const limited = await enforceRateLimit('admin.instagram-finder', `tg:${chatId}`);
    if (limited) {
      await sendTelegramMessage(chatId, 'Troppe ricerche Instagram di fila: riprova tra poco.');
      return;
    }
    const { value: outcome, messageId } = await withLiveStatus(
      chatId,
      () => {
        const env = {
          ...process.env,
          INSTAGRAM_FINDER_BUDGET_MS: String(INSTAGRAM_TELEGRAM_BUDGET_MS),
          INSTAGRAM_FINDER_AI_TIMEOUT_MS: String(INSTAGRAM_TELEGRAM_AI_TIMEOUT_MS),
        };
        // Senza Instagram collegato: suggerimenti dell'AI non verificati.
        return config
          ? findInstagramCreators(parsed.data, config, env)
          : suggestInstagramCreatorsWithoutApi(parsed.data, {
              ...env,
              INSTAGRAM_FINDER_AI_TIMEOUT_MS: '30000',
            });
      },
      {
        frame: instagramFrame,
        waitingText: '📸 Cerco creator su Instagram…',
        action: 'typing',
        parseMode: 'HTML',
      },
    );
    const [first, ...rest] = instagramTelegramMessages(outcome);
    await finishProgress(chatId, messageId, first ?? '…', format);
    for (const part of rest) await sendTelegramMessage(chatId, part, format);
    return;
  }

  // /skynet <domanda> → la chat di Skynet, la sentinella di sicurezza: cerca in tutte le sue fonti
  // e risponde (src/lib/skynet/chat.server.ts). Riservata all'owner e solo in chat privata, con lo
  // stesso gate di /video: per chiunque altro SILENZIO totale, come se il comando non esistesse (in
  // un gruppo la risposta sarebbe visibile a tutti). Ogni domanda sta da sola: nessuna memoria.
  const skynet = SKYNET_COMMAND.exec(text);
  if (skynet) {
    if (chatType !== 'private') return;
    if (!(await checkTelegramOwner(chatId, username)).owner) return;
    const question = (skynet[1] ?? '').trim().slice(0, SKYNET_CHAT_MAX_QUESTION);
    if (!question) {
      await sendTelegramMessage(chatId, telegramChatUsage(SKYNET_CHAT_SUGGESTIONS), {
        parseMode: 'HTML',
      });
      return;
    }
    const limited = await enforceRateLimit('skynet.chat', `tg:${chatId}`);
    if (limited) {
      await sendTelegramMessage(chatId, 'Troppe domande di fila: riprovi tra poco.');
      return;
    }
    const ask = () =>
      askSkynet({
        messages: [{ role: 'user', content: question }],
        source: 'telegram',
        // Già controllato sopra con checkTelegramOwner: qui scrive solo il proprietario.
        owner: true,
      });
    const format = { parseMode: 'HTML', disableWebPagePreview: true } as const;
    try {
      // Un comando (es. pausa dell'autodifesa) si esegue subito: risposta con l'effetto 👍. Una domanda
      // richiede qualche secondo: scansione radar animata, poi lo stesso messaggio diventa la risposta.
      if (parseOwnerCommand(question)) {
        const answer = await ask();
        await sendTelegramMessage(chatId, telegramChatText(answer), {
          ...format,
          effectId: TELEGRAM_EFFECT_THUMBS_UP,
        });
      } else {
        const { value: answer, messageId } = await withSkynetScan(chatId, ask);
        await finishProgress(chatId, messageId, telegramChatText(answer), format);
      }
    } catch {
      await sendTelegramMessage(
        chatId,
        'Skynet non è riuscito a rispondere. Non è stato cambiato nulla: riprovi fra poco.',
      );
    }
    return;
  }

  // /artex status | /artex ask <q> → l'agente ARTEX sul VPS dell'owner (ops/artex/).
  // Stesso gate di /skynet e /ig: solo chat privata dell'owner, altrimenti silenzio totale.
  // Via JWT autenticato su https://artex.solcomusic.online. ARTEX gira sul tuo VPS.
  const artex = ARTEX_COMMAND.exec(text);
  if (artex) {
    if (chatType !== 'private') return;
    if (!(await checkTelegramOwner(chatId, username)).owner) return;
    const command = parseArtexCommand(artex[1] ?? '');
    const format = { parseMode: 'HTML', disableWebPagePreview: true } as const;

    if (command.kind === 'status') {
      const limited = await enforceRateLimit('admin.artex', `tg:${chatId}`);
      if (limited) {
        await sendTelegramMessage(chatId, 'Troppe richieste ad ARTEX di fila: riprova tra poco.');
        return;
      }
      const outcome = await artexStatus();
      const [first, ...rest] = artexTelegramMessages(outcome);
      await sendTelegramMessage(chatId, first ?? '…', format);
      for (const part of rest) await sendTelegramMessage(chatId, part, format);
      return;
    }

    if (command.kind === 'ask') {
      const limited = await enforceRateLimit('admin.artex', `tg:${chatId}`);
      if (limited) {
        await sendTelegramMessage(chatId, 'Troppe richieste ad ARTEX di fila: riprova tra poco.');
        return;
      }
      // Continue the same ARTEX conversation when the user is replying (Telegram reply-to) to a
      // previous ARTEX answer — the id is in the footer we embedded there. Otherwise open fresh.
      const conversationId = extractArtexConversationId(replyToText) ?? undefined;

      // Placeholder message we'll edit as the stream arrives. If sending/getting its id fails,
      // we fall back to the old "one final message" flow.
      await sendTelegramChatAction(chatId, 'typing').catch(() => undefined);
      const progressId = await sendTelegramMessageId(
        chatId,
        '🛡️ <b>ARTEX</b>\n<i>…sta ragionando</i>',
        { parseMode: 'HTML' },
      ).catch(() => null);

      // Rate-limit editMessageText to ~1/sec per chat (Telegram's documented ceiling).
      let lastEditMs = 0;
      // Typing periodico: Telegram "sta scrivendo…" dura ~5s, quindi rinnoviamo
      // ogni 4s in silenzio così l'indicatore resta vivo anche quando ARTEX
      // sta ragionando senza emettere testo. Fermato nel finally.
      const typingKeepAlive = setInterval(() => {
        sendTelegramChatAction(chatId, 'typing').catch(() => undefined);
      }, 4_000);

      // askArtex con un unico retry sul transitorio `unreachable` (502/503/504,
      // network drop): se il primo tentativo fallisce prima di produrre testo,
      // ritenta una volta dopo 1.5s. `still_running`/`empty_reply` NON si
      // ritentano (il primo cambierebbe stato dell'agente, il secondo è
      // un verdetto dell'agente).
      let outcome: Awaited<ReturnType<typeof askArtex>>;
      try {
        const ask = () =>
          askArtex(command.question, process.env, fetch, {
            // 110s sta sotto il maxDuration della route (120s) con margine per
            // il rendering finale e un eventuale retry breve.
            timeoutMs: 110_000,
            conversationId,
            onProgress: async (partial, running) => {
              if (progressId === null) return;
              const now = Date.now();
              if (running && now - lastEditMs < 1_100) return;
              lastEditMs = now;
              await editTelegramMessage(chatId, progressId, artexChatStreamingFrame(partial), {
                parseMode: 'HTML',
              }).catch(() => undefined);
              if (running) {
                await sendTelegramChatAction(chatId, 'typing').catch(() => undefined);
              }
            },
          });
        outcome = await ask();
        if (
          outcome.status === 'failed' &&
          outcome.error === 'unreachable' &&
          // Retry solo se nulla è stato ancora renderizzato (lastEditMs==0): se
          // ARTEX ha già mandato testo, rifarla doppierebbe la conversazione.
          lastEditMs === 0
        ) {
          await new Promise((r) => setTimeout(r, 1_500));
          outcome = await ask();
        }

        const parts = artexChatMessages(outcome);
        const [first, ...rest] = parts;
        // Solo la risposta finale porta il bottone "Continua" (edits in
        // streaming no — eviterebbe tap su conv ancora vuote).
        const convId =
          outcome.status === 'ok'
            ? outcome.conversationId
            : outcome.status === 'failed'
              ? outcome.conversationId
              : null;
        const finalMarkup = artexInlineKeyboard(convId ?? undefined);
        const finalFormat = finalMarkup ? { ...format, replyMarkup: finalMarkup } : format;
        if (progressId !== null && first) {
          const edited = await editTelegramMessage(chatId, progressId, first, finalFormat).catch(
            () => false,
          );
          if (!edited) await sendTelegramMessage(chatId, first, finalFormat);
        } else if (first) {
          await sendTelegramMessage(chatId, first, finalFormat);
        }
        for (const part of rest) await sendTelegramMessage(chatId, part, format);
      } finally {
        clearInterval(typingKeepAlive);
      }
      return;
    }

    if (command.kind === 'stop') {
      const limited = await enforceRateLimit('admin.artex', `tg:${chatId}`);
      if (limited) {
        await sendTelegramMessage(chatId, 'Troppe richieste ad ARTEX di fila: riprova tra poco.');
        return;
      }
      const outcome = await artexPauseTask(command.taskId);
      for (const part of artexStopMessages(outcome, command.taskId)) {
        await sendTelegramMessage(chatId, part, format);
      }
      return;
    }

    // help / unknown → show usage.
    await sendTelegramMessage(chatId, ARTEX_USAGE, { parseMode: 'HTML' });
    return;
  }

  // /start (senza token) o testo vuoto → il menu se già collegato, altrimenti come collegarsi.
  if (text === '' || /^\/start(@\w+)?$/.test(text)) {
    const link = await prisma.telegramAccountLink.findUnique({
      where: { telegramChatId: chatId },
    });
    if (link) {
      await sendTelegramMessage(chatId, MENU_TEXT, {
        parseMode: 'HTML',
        replyMarkup: menuKeyboard(chatType),
      });
      return;
    }
    await sendTelegramMessage(chatId, CONNECT_HINT, { replyMarkup: miniAppKeyboard(chatType) });
    return;
  }

  // Testo libero in privato (non un comando) → una domanda per l'assistenza AI.
  if (chatType === 'private' && !text.startsWith('/')) {
    await replyWithSupport(chatId, text, replyToText);
    return;
  }

  await sendTelegramMessage(
    chatId,
    'Prova <b>/cerca lofi</b> per trovare musica, <b>/assistenza</b> per una domanda su Solco, o <b>/help</b>.',
    { parseMode: 'HTML', replyMarkup: miniAppKeyboard(chatType) },
  );
}

/** Risposta dell'assistenza AI in chat (testo semplice), con gli stessi limiti del widget del sito. */
async function replyWithSupport(
  chatId: string,
  question: string,
  replyToText: string | null,
): Promise<void> {
  if (!question.trim()) {
    await sendTelegramMessage(chatId, TELEGRAM_SUPPORT_USAGE);
    return;
  }
  const limited =
    (await enforceRateLimit('solco.support', `tg:${chatId}`)) ??
    (await enforceRateLimit('solco.support.global', 'global'));
  if (limited) {
    await sendTelegramMessage(
      chatId,
      'Hai fatto molte domande di fila: riprova tra qualche minuto, oppure leggi la guida su Solco (/guida).',
    );
    return;
  }
  const { value: answer, messageId } = await withLiveStatus(
    chatId,
    () => answerTelegramSupport({ chatId, question, replyToText }),
    {
      frame: (_ms, tick) => `💬 Sto scrivendo${'.'.repeat((tick % 3) + 1)}`,
      waitingText: '💬 Sto scrivendo…',
      action: 'typing',
    },
  );
  await finishProgress(chatId, messageId, answer, { disableWebPagePreview: true });
}

/** Confronto del secret in tempo COSTANTE (niente timing leak sul segreto del webhook). */
function secretMatches(provided: string | null, expected: string): boolean {
  if (!provided) return false;
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  return a.length === b.length && a.length > 0 && timingSafeEqual(a, b);
}

export async function POST(request: Request) {
  const secret = env.TELEGRAM_WEBHOOK_SECRET;
  // Senza bot/secret configurati il webhook non esiste; con secret sbagliato è non autorizzato.
  if (!isTelegramBotConfigured() || !secret) return new NextResponse(null, { status: 404 });
  if (!secretMatches(request.headers.get('x-telegram-bot-api-secret-token'), secret)) {
    return new NextResponse(null, { status: 401 });
  }

  const body = await readJsonLimited(request, 64 * 1024);
  // Telegram si aspetta sempre 200: qualsiasi problema non deve far ritentare all'infinito.
  if (!body.ok) return NextResponse.json({ ok: true });

  const update = body.value as {
    message?: TelegramMediaMessage & {
      text?: unknown;
      caption?: unknown;
      chat?: { id?: unknown; type?: unknown };
      from?: { username?: unknown };
      reply_to_message?: TelegramMediaMessage & { text?: unknown };
    };
    callback_query?: {
      id?: unknown;
      data?: unknown;
      from?: { username?: unknown };
      message?: { chat?: { id?: unknown; type?: unknown } };
    };
  } | null;

  // Pulsante del menu toccato (callback_query): lo traduciamo nel comando testuale equivalente e lo
  // facciamo passare dalla STESSA logica (handleUpdate) — così vale anche la guardia chat-privata di
  // /scarica. Il tipo di chat è quello del messaggio del menu, quindi in un gruppo /scarica rifiuta.
  const callback = update?.callback_query;
  if (callback) {
    const rawChatId = callback.message?.chat?.id;
    const callbackId = typeof callback.id === 'string' ? callback.id : null;
    if ((typeof rawChatId !== 'number' && typeof rawChatId !== 'string') || !callbackId) {
      return NextResponse.json({ ok: true });
    }
    const chatId = String(rawChatId);
    const chatType =
      typeof callback.message?.chat?.type === 'string' ? callback.message.chat.type : null;
    const username = typeof callback.from?.username === 'string' ? callback.from.username : null;
    const data = typeof callback.data === 'string' ? callback.data : '';
    inBackground(async () => {
      const limited = await enforceRateLimit('telegram.webhook', `tg:${chatId}`);
      if (!limited) {
        await answerTelegramCallback(callbackId);
        // Azioni ARTEX dinamiche (prefisso artex:cont:<convId>) — dato che il
        // conv id è runtime non entra nel map statico TELEGRAM_MENU_CALLBACKS.
        // Gestite PRIMA del lookup così non vengono intercettate.
        const contMatch = ARTEX_CALLBACK_CONT.exec(data);
        if (contMatch?.[1]) {
          const convId = Number(contMatch[1]);
          if (Number.isFinite(convId) && convId > 0) {
            await sendTelegramMessage(chatId, artexContinuePrompt(convId), {
              parseMode: 'HTML',
              replyMarkup: {
                force_reply: true,
                selective: false,
                input_field_placeholder: '/artex ask …',
              },
            });
          }
        } else {
          const command = TELEGRAM_MENU_CALLBACKS[data];
          if (command) await handleUpdate(chatId, command, username, chatType);
        }
      }
    });
    return NextResponse.json({ ok: true });
  }

  const message = update?.message;
  const rawChatId = message?.chat?.id;
  if (typeof rawChatId !== 'number' && typeof rawChatId !== 'string') {
    return NextResponse.json({ ok: true });
  }
  const chatId = String(rawChatId);
  const ownVideoId = videoAttachmentId(message);
  const caption = typeof message?.caption === 'string' ? message.caption.trim() : '';
  const captionCommand = ownVideoId === null ? null : videoCommandRegex().exec(caption);
  const text =
    typeof message?.text === 'string'
      ? message.text.trim()
      : captionCommand && !captionCommand[1]?.trim()
        ? caption
        : '';
  const attachedVideoId = ownVideoId ?? videoAttachmentId(message?.reply_to_message);
  const username = typeof message?.from?.username === 'string' ? message.from.username : null;
  const chatType = typeof message?.chat?.type === 'string' ? message.chat.type : null;
  // The text of a message the user quoted with Telegram's reply-to, if any. Used by /artex ask
  // to continue the same ARTEX conversation when the user is replying to an earlier bot answer.
  const replyToText =
    typeof message?.reply_to_message?.text === 'string' ? message.reply_to_message.text : null;

  inBackground(async () => {
    // Anti-spam per chat: oltre la soglia si scarta in silenzio (200, nessun retry di Telegram,
    // niente scritture DB né invii). Fail-open su errore del limiter.
    const limited = await enforceRateLimit('telegram.webhook', `tg:${chatId}`);
    if (!limited)
      await handleUpdate(chatId, text, username, chatType, replyToText, attachedVideoId);
  });
  return NextResponse.json({ ok: true });
}

/**
 * Telegram aspetta la risposta al webhook solo per un tempo limitato: se il lavoro (video, AI,
 * ricerca) dura di più, registra «Read timeout expired» e RIMANDA lo stesso aggiornamento, che
 * verrebbe eseguito due volte. Quindi rispondiamo 200 subito e facciamo il lavoro dopo la risposta
 * con after(): la funzione resta viva fino a maxDuration (120 s). Mai propagare errori.
 */
function inBackground(task: () => Promise<void>): void {
  after(async () => {
    try {
      await task();
    } catch {
      // Mai propagare: la risposta a Telegram è già partita.
    }
  });
}

/**
 * Dopo /video: salva l'MP3 nell'account Solco collegato e prova a consegnarlo come audio in chat.
 */
async function saveBotVideoAsMp3(
  chatId: string,
  result: { title: string; mediaUrl: string; durationSeconds: number | null },
  deadline: number,
): Promise<boolean> {
  const link = await prisma.telegramAccountLink
    .findUnique({ where: { telegramChatId: chatId }, select: { userId: true } })
    .catch(() => null);
  if (!link) {
    await sendTelegramMessage(
      chatId,
      '🎵 Per salvare l’MP3 su Solco collega il tuo account: Impostazioni → Telegram sul sito.',
    );
    return false;
  }
  const { value: saved, messageId } = await withLiveStatus(
    chatId,
    () =>
      importBotVideoAsMp3({
        userId: link.userId,
        ...result,
        budgetMs: deadline - Date.now() - 20_000,
      }),
    {
      frame: (elapsedMs) =>
        `🎵 Converto in MP3 e lo metto su Solco… ${Math.floor(elapsedMs / 1000)} s`,
      waitingText: '🎵 Converto in MP3 e lo metto su Solco…',
      action: 'typing',
    },
  );
  if (saved.status === 'skipped') {
    await finishProgress(
      chatId,
      messageId,
      `🎵 MP3 non creato: ${escapeTelegramHtml(saved.detail)}.`,
      {
        parseMode: 'HTML',
      },
    );
    return false;
  }
  if (saved.status === 'failed') {
    await finishProgress(
      chatId,
      messageId,
      `❌ MP3 non salvato su Solco: ${escapeTelegramHtml(saved.detail)}.`,
      { parseMode: 'HTML' },
    );
    return false;
  }
  const file = new File([saved.bytes], `${mp3Slug(saved.title)}.mp3`, { type: 'audio/mpeg' });
  const timeoutMs = Math.min(45_000, deadline - Date.now());
  const sent =
    timeoutMs > 0 && (await sendTelegramAudio(chatId, file, { title: saved.title, timeoutMs }));
  const mb = (saved.byteLength / (1024 * 1024)).toFixed(1);
  await finishProgress(
    chatId,
    messageId,
    `✅ <b>${escapeTelegramHtml(saved.title)}</b> è su Solco in MP3 (${mb} MB${saved.cover ? ', con copertina' : ''}).\n${sent ? 'MP3 inviato in chat.' : 'Telegram non ha consegnato l’MP3.'}\nLo trovi fra i tuoi brani (privati): ${telegramMenuUrl()}/scarica`,
    { parseMode: 'HTML', disableWebPagePreview: true },
  );
  return sent;
}

/** /evidenza: dal link (o descrizione) al brano in evidenza, con diritti.json e titoli.json. */
async function handleEvidenza(chatId: string, raw: string): Promise<void> {
  // /evidenza ripara [conferma] → pulizia dei brani in evidenza (anteprima, poi applica).
  const repair = /^ripara(?:\s+(conferma))?$/i.exec(raw.trim());
  if (repair) {
    await handleFeaturedRepair(chatId, Boolean(repair[1]));
    return;
  }
  const parsed = parseEvidenzaArgs(raw);
  if (!parsed.ok) {
    await sendTelegramMessage(
      chatId,
      `⭐ ${escapeTelegramHtml(parsed.error)}.\n\n${EVIDENZA_USAGE}`,
      { parseMode: 'HTML', disableWebPagePreview: true },
    );
    return;
  }
  const { request } = parsed;
  const limited = await enforceRateLimit('bot.video', `tg:${chatId}`);
  if (limited) {
    await sendTelegramMessage(chatId, 'Troppi download di fila: riprova tra poco.');
    return;
  }
  // Prima di scaricare: se diritti.json o titoli.json non si possono aggiornare, inutile partire.
  const blocked = await checkFeaturedManifests();
  if (blocked) {
    await sendTelegramMessage(
      chatId,
      `❌ Non posso mettere in evidenza: ${escapeTelegramHtml(blocked)}.`,
      {
        parseMode: 'HTML',
      },
    );
    return;
  }

  const {
    value: outcome,
    messageId: progressId,
    elapsedMs,
  } = await withDownloadProgress(chatId, () => requestBotVideo(request.query));
  if (outcome.status === 'not_configured') {
    await finishProgress(
      chatId,
      progressId,
      'Manca il worker yt-dlp (imposta <code>YTDLP_SERVICE_URL</code>).',
      { parseMode: 'HTML' },
    );
    return;
  }
  if (outcome.status === 'failed') {
    await finishProgress(chatId, progressId, videoFailureMessage(outcome), { parseMode: 'HTML' });
    return;
  }
  await finishProgress(chatId, progressId, doneFrame(elapsedMs));

  const { title, mediaUrl } = outcome.result;
  const { value: published, messageId } = await withLiveStatus(
    chatId,
    () =>
      publishBotVideoAsFeatured({
        request,
        videoTitle: title,
        mediaUrl,
        budgetMs: 100_000 - elapsedMs,
      }),
    {
      frame: (ms) =>
        `⭐ MP3 nei brani in evidenza, aggiorno diritti e titoli… ${Math.floor(ms / 1000)} s`,
      waitingText: '⭐ MP3 nei brani in evidenza, aggiorno diritti e titoli…',
      action: 'typing',
    },
  );
  // Il video non va in chat: sul worker non serve più.
  await deleteWorkerFile(workerFileName(mediaUrl));

  if (published.status === 'failed') {
    await finishProgress(
      chatId,
      messageId,
      `❌ Non messo in evidenza: ${escapeTelegramHtml(published.detail)}.`,
      { parseMode: 'HTML' },
    );
    return;
  }
  const name = published.artist ? `${published.artist} – ${published.title}` : published.title;
  const lines = [
    `⭐ <b>${escapeTelegramHtml(name)}</b> è nei brani in evidenza (${(published.byteLength / (1024 * 1024)).toFixed(1)} MB).`,
    published.cover
      ? 'Copertina ✅ (dalla miniatura del video)'
      : 'Copertina: nessuna (il video non ne aveva una)',
    `File: <code>${escapeTelegramHtml(published.pathname)}</code>`,
    `diritti.json ✅ (${escapeTelegramHtml(request.licenza)} · ${escapeTelegramHtml(request.titolare)}${request.testo ? ' · testo' : ''})${published.warnings.some((w) => w.startsWith('titoli.json')) ? '' : ' · titoli.json ✅'}`,
    ...published.warnings.map((w) => `⚠️ ${escapeTelegramHtml(w)}`),
    telegramMenuUrl(),
  ];
  await finishProgress(chatId, messageId, lines.join('\n'), {
    parseMode: 'HTML',
    disableWebPagePreview: true,
  });
}

/** Riepilogo leggibile (HTML) del piano di pulizia dei brani in evidenza. */
function repairSummary(plan: RepairPlan): string[] {
  const lines = [
    `<b>Brani in evidenza</b>: ${plan.tracks}`,
    `diritti.json: <b>${escapeTelegramHtml(plan.rightsStatus)}</b> · dichiarati ${plan.declaredBefore}${
      plan.declaredAfter !== null && plan.declaredAfter !== plan.declaredBefore
        ? ` → ${plan.declaredAfter} dopo la riparazione`
        : ''
    }`,
  ];
  if (plan.rightsStatus !== 'valid') {
    for (const r of plan.rightsReasons.slice(0, 3)) lines.push(`  • ${escapeTelegramHtml(r)}`);
  }
  if (plan.rights.status === 'ok') {
    for (const c of plan.rights.changes) lines.push(`🛠 ${escapeTelegramHtml(c)}`);
  } else if (plan.rights.status === 'unrepairable') {
    lines.push(`⚠️ ${escapeTelegramHtml(plan.rights.reason)}`);
  }
  if (plan.duplicates.length) {
    lines.push(`🗑 Doppioni da cancellare (${plan.duplicates.length}):`);
    for (const d of plan.duplicates.slice(0, 10))
      lines.push(`  • ${escapeTelegramHtml(d.pathname)}`);
  }
  if (plan.titles.length) {
    lines.push(`✏️ Titoli da ripulire (${plan.titles.length}):`);
    for (const t of plan.titles.slice(0, 10)) {
      lines.push(`  • ${escapeTelegramHtml(t.from)} → ${escapeTelegramHtml(t.to)}`);
    }
  }
  if (plan.titlesError) lines.push(`⚠️ ${escapeTelegramHtml(plan.titlesError)}`);
  if (plan.undeclared.length) {
    lines.push(
      `ℹ️ ${plan.undeclared.length} brani restano senza diritti dichiarati: in Home si vedono, ma niente ricerca, condivisione né generi. Dichiarali (licenza e titolare) o toglili.`,
    );
  }
  return lines;
}

async function handleFeaturedRepair(chatId: string, confirm: boolean): Promise<void> {
  const format = { parseMode: 'HTML' as const, disableWebPagePreview: true };
  if (!confirm) {
    const plan = await previewFeaturedRepair();
    if ('error' in plan) {
      await sendTelegramMessage(chatId, `❌ ${escapeTelegramHtml(plan.error)}.`, format);
      return;
    }
    const nothing =
      plan.rights.status !== 'ok' && plan.duplicates.length === 0 && plan.titles.length === 0;
    const lines = [
      '🔎 <b>Anteprima della pulizia</b> (non ho cambiato niente)',
      ...repairSummary(plan),
      '',
      nothing
        ? 'Niente da riparare in automatico.'
        : 'Per applicare scrivi <b>/evidenza ripara conferma</b>.',
    ];
    await sendTelegramMessage(chatId, lines.join('\n').slice(0, 3900), format);
    return;
  }
  const result = await applyFeaturedRepair();
  if ('error' in result) {
    await sendTelegramMessage(chatId, `❌ ${escapeTelegramHtml(result.error)}.`, format);
    return;
  }
  const lines = [
    '🧹 <b>Pulizia fatta</b>',
    ...result.done.map((d) => `✅ ${escapeTelegramHtml(d)}`),
    ...result.failed.map((f) => `❌ ${escapeTelegramHtml(f)}`),
  ];
  if (result.done.length === 0 && result.failed.length === 0) lines.push('Niente da riparare.');
  if (result.plan.undeclared.length) {
    lines.push(
      `ℹ️ ${result.plan.undeclared.length} brani restano senza diritti dichiarati: dichiarali o toglili.`,
    );
  }
  await sendTelegramMessage(chatId, lines.join('\n').slice(0, 3900), format);
}
