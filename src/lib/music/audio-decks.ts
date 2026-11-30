// @polsia:user-owned — due elementi <audio> (attivo + riserva) per passare al brano successivo
// senza silenzio.
//
// Con un solo elemento l'audio del brano successivo veniva richiesto solo all'evento 'ended':
// ~2 s di silenzio tra due brani, e su iOS una pagina bloccata che tace rischia la sospensione.
// Per i file del dispositivo ("La tua musica") il player tiene due "deck": quello attivo
// suona, quello di riserva carica i primi secondi del successivo ~20 s prima della fine (lo stesso
// momento della preparazione in playback-prefetch.ts). A 'ended' la riserva parte con play() nello
// stesso evento e i ruoli si scambiano; se non è pronta o play() fallisce, il player torna al cambio
// di src sull'elemento che suonava (il percorso a un solo elemento, che non cambia).
//
// La riserva carica sempre con preload='metadata', mai 'auto': il browser tiene solo poche decine
// di KB in anticipo; il seguito parte solo con play().
//
// Brani in evidenza, podcast, radio, Jamendo e YouTube restano sul percorso a un solo elemento.

/**
 * Interruttore unico del doppio elemento. false: un solo <audio>, nessun precaricamento, cambio di
 * src a fine brano come prima (per spegnerlo in fretta se un dispositivo si comporta male).
 */
export const GAPLESS_DECKS_ENABLED = true;

/**
 * HTMLMediaElement.readyState: metadati e primi byte già scaricati. Con preload='metadata' un
 * browser può fermarsi qui; play() riparte dai byte in cache, molto prima di un nuovo src.
 */
export const HAVE_METADATA = 1;

/** Il brano che la riserva sta caricando: posizione nella coda, brano e percorso dello stream. */
export type SpareLoad = { index: number; qualifiedId: string; src: string };

export function sameSpareLoad(held: SpareLoad | null, wanted: SpareLoad) {
  return (
    held !== null &&
    held.index === wanted.index &&
    held.qualifiedId === wanted.qualifiedId &&
    held.src === wanted.src
  );
}

/** La parte di HTMLMediaElement usata dai deck (in prova bastano oggetti finti). */
export type DeckElement = Pick<
  HTMLMediaElement,
  'getAttribute' | 'removeAttribute' | 'load' | 'pause' | 'readyState' | 'error' | 'preload' | 'src'
>;

/**
 * La riserva contiene esattamente questo brano e ne ha già metadati e primi byte: play() nello
 * stesso evento, senza la richiesta iniziale allo stream. Altrimenti il chiamante usa il percorso
 * a un solo elemento.
 */
export function spareReadyFor(
  deck: DeckElement | null,
  held: SpareLoad | null,
  wanted: SpareLoad,
): boolean {
  if (!deck || !sameSpareLoad(held, wanted)) return false;
  if (deck.getAttribute('src') !== wanted.src || deck.error) return false;
  return deck.readyState >= HAVE_METADATA;
}

/**
 * Inizia a scaricare i primi byte del brano sulla riserva ferma (non la fa mai suonare). Mai
 * preload='auto': vedi l'intestazione.
 */
export function preloadDeck(deck: DeckElement, src: string) {
  deck.preload = 'metadata';
  deck.src = src;
  deck.load();
}

/** Deck liberato: muto, senza sorgente, nessun download in corso. */
export function releaseDeck(deck: DeckElement | null) {
  if (!deck) return;
  deck.pause();
  deck.removeAttribute('src');
  deck.preload = 'none';
  deck.load();
}

/**
 * I due elementi <audio> del player e il ruolo di ciascuno. `current` è sempre quello attivo:
 * tutti i percorsi a un solo elemento (pausa, seek, Media Session, errori, minuti di ascolto) lo
 * usano e seguono quindi gli scambi. `spareDeck` è l'altro (null con l'interruttore spento).
 */
export class AudioDecks<T extends DeckElement = HTMLAudioElement> {
  private readonly slots: [T | null, T | null] = [null, null];
  private activeSlot: 0 | 1 = 0;
  /** Il brano che la riserva sta precaricando (null: riserva ferma). */
  spare: SpareLoad | null = null;

  /** Ref dei due elementi (stabili: non cambiano a ogni render). */
  readonly bindFirst = (element: T | null) => {
    this.slots[0] = element;
  };
  readonly bindSecond = (element: T | null) => {
    this.slots[1] = element;
  };

  get current(): T | null {
    return this.slots[this.activeSlot];
  }

  get spareDeck(): T | null {
    return this.slots[this.activeSlot === 0 ? 1 : 0];
  }

  isActive(element: unknown): boolean {
    return element !== null && element === this.current;
  }

  /** La riserva diventa attiva e viceversa; false (nessuno scambio) se la riserva non esiste. */
  swap(): boolean {
    if (!this.spareDeck) return false;
    this.activeSlot = this.activeSlot === 0 ? 1 : 0;
    return true;
  }
}
