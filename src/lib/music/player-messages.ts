// @polsia:user-owned — testi del player: perché un ascolto non è partito e quando mostrare il
// contatore degli ascolti gratuiti. Pure e testabili.
import { serverLimitMessage } from '@/lib/business/api-error-message';
import { isFeaturedPlayId } from '@/lib/music/featured-track-id';

type MessageTrack = { playbackMode?: string | null } | null;

/**
 * Brano di una fonte che Solco non offre più (id `audius:<id>` salvati in passato in cronologia,
 * raccolte, code o playlist condivise): resta in elenco, ma non parte.
 */
export const REMOVED_SOURCE_MESSAGE = 'Questo brano non è più disponibile su Solco.';
const UNAVAILABLE_MESSAGE = 'Questo brano non è disponibile al momento.';
/** Brano on-demand che non è partito affatto: il player passa da solo al successivo della coda. */
export const UNAVAILABLE_SKIP_MESSAGE = 'Brano non disponibile, passo al successivo.';
/** Stream interrotto senza rete: il player riprende da solo, dal punto in cui era, quando torna. */
export const OFFLINE_RESUME_MESSAGE = 'Connessione assente: riprendo appena torna la rete.';
/** Un giro completo della coda senza un video che parta: il player si ferma invece di girare a vuoto. */
export const YOUTUBE_QUEUE_UNPLAYABLE_MESSAGE = 'Nessun video della coda è riproducibile qui.';

/** Why an ascolto failed, in Italian. `error` carries the server's JSON body in `cause`. */
export function failureMessage(error: unknown, track: MessageTrack): string {
  if (track?.playbackMode === 'radio')
    return 'La stazione radio non risponde in questo momento. Prova un’altra stazione.';
  if (track?.playbackMode === 'podcast')
    return 'L’episodio non è disponibile dal feed del podcast. Riprova più tardi.';
  // Brano in evidenza o caricato: un file servito da Solco.
  if (track?.playbackMode === 'upload')
    return 'Il file di questo brano non è disponibile in questo momento. Riprova più tardi.';
  const limit = serverLimitMessage(error);
  if (limit) return limit;
  // Jamendo is switched off: a neutral message, no plan or catalogue promises.
  return UNAVAILABLE_MESSAGE;
}

/**
 * The "Ascolti gratuiti …/40" counter belongs to items that use the Free quota: podcasts. Radio
 * and YouTube never count, so they never show it.
 * Anche i brani in evidenza della Home (`upload:<pathname>`): suonano con lo stream 'upload' dei
 * file pubblici, che invece non contano, quindi qui decide l'id e non la modalità; hanno il loro
 * conteggio di 30 avvii al mese.
 */
export function showsFreePlayCounter(mode: string | null | undefined, qualifiedId?: string | null) {
  if (typeof qualifiedId === 'string' && isFeaturedPlayId(qualifiedId)) return true;
  return mode === 'podcast';
}
