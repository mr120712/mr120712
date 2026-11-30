// @polsia:user-owned — ricerca musicale "mentre scrivi": un campo che, appena digiti, mostra in un
// menù a tendina ciò che hai già nella Libreria. Invio (o "Vedi tutti") apre la pagina /search
// completa, con tutte le fonti. Senza JavaScript il campo resta un form reale che naviga a /search
// (nessuna regressione).
//
// Chi ha fatto l'accesso vede «Dalla tua Libreria»: fino a 2 raccolte (playlist o Preferiti, aprono
// la Libreria con il link diretto /library?playlist=<id>) e fino a 3 brani salvati, che suonano
// ESATTAMENTE come nella Libreria (collectionItemToTrack / collectionQueue / playCollectionItem).
// I dati arrivano dall'endpoint PRIVATO /api/music/library/search: debounce, lunghezza minima, la
// richiesta precedente viene annullata e una risposta vecchia ignorata. Qualsiasi errore (anche
// 401/429) nasconde in silenzio il gruppo. La voce evidenziata si segue per id, non per posizione.
// Chi non ha fatto l'accesso non vede suggerimenti: resta l'azione che apre la ricerca completa.
'use client';

import { Loader2, Play, Search } from 'lucide-react';
import { useRouter } from 'next/navigation';
import {
  type FormEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  collectionItemToTrack,
  collectionQueue,
  playCollectionItem,
} from '@/components/custom/music/collection-tracks';
import { FallbackArt } from '@/components/custom/music/fallback-art';
import { useLibrary } from '@/components/custom/music/library-context';
import { useMusicPlayer } from '@/components/custom/music/music-player';
import { PlaylistMosaic } from '@/components/custom/music/playlist-mosaic';
import { apiFetch } from '@/lib/api-client';
import {
  type LibrarySearchCollection,
  type LibrarySearchResponse,
  LibrarySearchResponseSchema,
  type LibrarySearchTrack,
} from '@/lib/contracts/library-search';
import { libraryPlaylistPath } from '@/lib/music/library-links';
import styles from './live-music-search.module.css';

/** Raccolte della Libreria mostrate nel menù (la pagina /search le mostra tutte). */
const MAX_LIBRARY_COLLECTIONS = 2;
/** Brani salvati mostrati nel menù: solo quelli che possono partire, come nella Libreria. */
const MAX_LIBRARY_TRACKS = 3;
const MIN_CHARS = 2;
const DEBOUNCE_MS = 250;
/** Trattino, lineetta e lineetta lunga: «Artista - Titolo» si confronta anche senza separatore. */
const SEPARATOR_CHARS = /[-–—]/;

/** Una voce del menù, nell'ordine in cui compare. */
type SuggestionOption =
  | { kind: 'collection'; domId: string; collection: LibrarySearchCollection }
  | { kind: 'library-track'; domId: string; track: LibrarySearchTrack };

/** Le voci della Libreria che il menù mostra: poche raccolte e solo brani che possono partire. */
function libraryPicks(result: LibrarySearchResponse | null) {
  if (!result) return { collections: [], tracks: [] };
  return {
    collections: result.collections.slice(0, MAX_LIBRARY_COLLECTIONS),
    tracks: result.tracks
      .filter((track) => collectionItemToTrack(track) !== null)
      .slice(0, MAX_LIBRARY_TRACKS),
  };
}

/**
 * Vero se la Libreria non ha di sicuro risultati per `term`, perché non ne ha avuti per `emptyTerm`,
 * di cui `term` è un'estensione. Il confronto del server è per sottostringa (normalizeText +
 * includes in library-search.server.ts): ciò che contiene «notturno» contiene anche «nott». Unica
 * eccezione, la forma «Artista - Titolo» (il separatore si toglie dalla query): un termine vuoto con
 * un trattino non vale come prefisso. Così una ricerca lunga non ripete richieste sul limite
 * `music.search` quando la Libreria non ha già più nulla da mostrare.
 */
export function libraryKnownEmpty(term: string, emptyTerm: string | null) {
  return emptyTerm !== null && !SEPARATOR_CHARS.test(emptyTerm) && term.startsWith(emptyTerm);
}

function trackCountLabel(count: number) {
  return count === 1 ? '1 brano' : `${count} brani`;
}

/** Testo per lettori di schermo: quante voci, annunciato quando arrivano. */
function resultsStatus(libraryCount: number) {
  if (libraryCount === 0) return 'Nessun suggerimento. Premi Invio per la ricerca completa.';
  const found =
    libraryCount === 1
      ? '1 risultato dalla tua Libreria'
      : `${libraryCount} risultati dalla tua Libreria`;
  return `${found}. Usa le frecce su e giù per sceglierne uno.`;
}

export function LiveMusicSearch({
  placeholder = 'Brani, artisti, radio, podcast',
}: {
  placeholder?: string;
}) {
  const player = useMusicPlayer();
  const router = useRouter();
  const { signedIn } = useLibrary();
  const listId = useId();
  const libraryLabelId = useId();
  const [query, setQuery] = useState('');
  // «Dalla tua Libreria»: null = gruppo nascosto (senza accesso, errore o campo svuotato).
  const [library, setLibrary] = useState<LibrarySearchResponse | null>(null);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  // La voce evidenziata, per id (domId): resta la stessa quando arriva una risposta.
  const [activeId, setActiveId] = useState<string | null>(null);

  const containerRef = useRef<HTMLDivElement>(null);
  const seq = useRef(0);
  const debounce = useRef<ReturnType<typeof setTimeout> | null>(null);
  const libraryRequest = useRef<AbortController | null>(null);
  // Ultimo termine per cui la Libreria non ha trovato nulla (vedi libraryKnownEmpty).
  const libraryEmptyTerm = useRef<string | null>(null);
  // Letto quando scatta il debounce: conta lo stato della sessione in quel momento.
  const signedInRef = useRef(signedIn);

  const cancelLibraryRequest = useCallback(() => {
    libraryRequest.current?.abort();
    libraryRequest.current = null;
  }, []);

  // Cambio di sessione: quello che si sapeva della Libreria non vale più. All'uscita niente più
  // richieste private, il gruppo sparisce subito e con lui un'eventuale voce evidenziata.
  useEffect(() => {
    signedInRef.current = signedIn;
    libraryEmptyTerm.current = null;
    if (!signedIn) {
      cancelLibraryRequest();
      setLibrary(null);
      setActiveId(null);
    }
  }, [signedIn, cancelLibraryRequest]);

  const runSearch = useCallback(
    async (term: string) => {
      const requestId = ++seq.current;
      cancelLibraryRequest();
      const isLatest = () => requestId === seq.current;
      // Senza accesso, o con una Libreria già nota senza risultati: nessuna richiesta. Il gruppo
      // (di una ricerca precedente) sparisce e resta l'azione che apre la ricerca completa.
      if (!signedInRef.current || libraryKnownEmpty(term, libraryEmptyTerm.current)) {
        setLibrary(null);
        setLoading(false);
        setOpen(true);
        return;
      }
      setLoading(true);
      // Endpoint privato e separato (sessione obbligatoria, `private, no-store`): i dati di un
      // account non entrano mai in una risposta condivisa o in cache.
      const controller = new AbortController();
      libraryRequest.current = controller;
      try {
        const value = await apiFetch(
          `/api/music/library/search?${new URLSearchParams({ q: term }).toString()}`,
          { schema: LibrarySearchResponseSchema, signal: controller.signal, cache: 'no-store' },
        );
        if (!isLatest() || controller.signal.aborted) return;
        if (value.collections.length === 0 && value.tracks.length === 0) {
          libraryEmptyTerm.current = term;
        }
        // Uscita dall'account mentre la risposta era in volo: non si mostra più.
        if (!signedInRef.current) return;
        setLibrary(value);
        setOpen(true);
      } catch {
        // 401, 429, rete giù, contratto cambiato: il gruppo sparisce in silenzio (in un typeahead
        // un errore non va urlato a ogni tasto); resta l'azione che apre la ricerca completa.
        if (isLatest() && !controller.signal.aborted) {
          setLibrary(null);
          setOpen(true);
        }
      } finally {
        if (libraryRequest.current === controller) libraryRequest.current = null;
        if (isLatest()) setLoading(false);
      }
    },
    [cancelLibraryRequest],
  );

  const onChange = (value: string) => {
    setQuery(value);
    setActiveId(null);
    if (debounce.current) clearTimeout(debounce.current);
    const term = value.trim();
    if (term.length < MIN_CHARS) {
      // Query troppo corta: annulla eventuali risposte in volo e chiudi (si ricomincia da capo).
      seq.current += 1;
      cancelLibraryRequest();
      libraryEmptyTerm.current = null;
      setLibrary(null);
      setLoading(false);
      setOpen(false);
      return;
    }
    // Il gruppo già a schermo resta finché non arriva la risposta nuova: niente sfarfallio.
    debounce.current = setTimeout(() => void runSearch(term), DEBOUNCE_MS);
  };

  const libraryShown = useMemo(() => libraryPicks(library), [library]);
  // La coda sono i brani salvati mostrati, nell'ordine mostrato (come le altre code della ricerca).
  const libraryQueue = useMemo(() => collectionQueue(libraryShown.tracks), [libraryShown.tracks]);
  const libraryCount = libraryShown.collections.length + libraryShown.tracks.length;

  // Tutte le voci nell'ordine visivo: la navigazione da tastiera le percorre così.
  const options = useMemo<SuggestionOption[]>(
    () => [
      ...libraryShown.collections.map(
        (collection): SuggestionOption => ({
          kind: 'collection',
          domId: `${listId}-col-${collection.id}`,
          collection,
        }),
      ),
      ...libraryShown.tracks.map(
        (track): SuggestionOption => ({
          kind: 'library-track',
          domId: `${listId}-lib-${track.id}`,
          track,
        }),
      ),
    ],
    [libraryShown, listId],
  );

  const activeIndex = activeId === null ? -1 : options.findIndex((o) => o.domId === activeId);
  // La voce evidenziata non è più fra quelle mostrate: si dimentica (non ricompare più tardi).
  useEffect(() => {
    if (activeId !== null && activeIndex === -1) setActiveId(null);
  }, [activeId, activeIndex]);

  const goToFullSearch = useCallback(
    (term: string) => {
      const trimmed = term.trim();
      if (!trimmed) return;
      setOpen(false);
      router.push(`/search?q=${encodeURIComponent(trimmed)}`);
    },
    [router],
  );

  const activate = useCallback(
    (option: SuggestionOption) => {
      setOpen(false);
      if (option.kind === 'collection') {
        router.push(libraryPlaylistPath(option.collection.id));
        return;
      }
      // Stesso avvio della Libreria: sul brano in corso mette in pausa o riprende.
      playCollectionItem(player, option.track, libraryQueue);
    },
    [router, player, libraryQueue],
  );

  const activeOption = open && activeIndex >= 0 ? options[activeIndex] : undefined;

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    // Invio su un suggerimento evidenziato → lo apre/riproduce; altrimenti la ricerca completa.
    if (activeOption) {
      event.preventDefault();
      activate(activeOption);
      return;
    }
    const term = query.trim();
    if (!term) return;
    event.preventDefault();
    goToFullSearch(term);
  };

  const onKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Escape') {
      setOpen(false);
      setActiveId(null);
      return;
    }
    if (event.key === 'Enter' && activeOption) {
      // Come l'invio del form: la voce evidenziata, senza aprire la ricerca completa.
      event.preventDefault();
      activate(activeOption);
      return;
    }
    if (!open || options.length === 0) return;
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    event.preventDefault();
    const next =
      event.key === 'ArrowDown'
        ? (activeIndex + 1) % options.length
        : activeIndex <= 0
          ? options.length - 1
          : activeIndex - 1;
    const target = options[next];
    if (!target) return;
    setActiveId(target.domId);
    // La voce scelta da tastiera resta visibile quando il menù scorre (solo da tastiera: col mouse
    // la voce sotto il puntatore è già visibile e uno scorrimento la farebbe "scappare").
    document.getElementById(target.domId)?.scrollIntoView?.({ block: 'nearest' });
  };

  // Chiude il menù con un clic/tocco fuori dal componente.
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [open]);

  useEffect(
    () => () => {
      if (debounce.current) clearTimeout(debounce.current);
      libraryRequest.current?.abort();
    },
    [],
  );

  const showMenu = open && (loading || options.length > 0 || query.trim().length >= MIN_CHARS);
  const showLibraryGroup = libraryCount > 0;
  const status = showMenu && !loading ? resultsStatus(libraryCount) : '';

  const optionClass = (index: number) =>
    index === activeIndex ? `${styles.optionButton} ${styles.active}` : styles.optionButton;

  const renderOption = (option: SuggestionOption, index: number) => {
    // Attributi comuni a tutte le voci; type e role restano espliciti su ogni <button>.
    const common = {
      id: option.domId,
      'aria-selected': index === activeIndex,
      // Il focus resta nel campo (aria-activedescendant): le voci non entrano nel giro del Tab.
      tabIndex: -1,
      className: optionClass(index),
      // onMouseDown invece di onClick: parte prima del blur dell'input, così il menù non si chiude
      // prima di registrare la scelta.
      onMouseDown: (event: ReactMouseEvent<HTMLButtonElement>) => {
        event.preventDefault();
        activate(option);
      },
      onMouseEnter: () => setActiveId(option.domId),
    };

    if (option.kind === 'collection') {
      const { collection } = option;
      return (
        <button key={option.domId} type="button" role="option" {...common} data-kind="collection">
          <span className={styles.thumb}>
            <PlaylistMosaic
              name={collection.name}
              items={collection.covers.map((artworkUrl) => ({ artworkUrl }))}
            />
          </span>
          <span className={styles.optionCopy}>
            <strong className={styles.optionTitle} dir="auto">
              {collection.name}
            </strong>
            <span className={styles.optionArtist}>
              {collection.kind === 'favorites' ? 'Preferiti' : 'Playlist'} ·{' '}
              {trackCountLabel(collection.itemCount)}
            </span>
          </span>
        </button>
      );
    }

    const { track } = option;
    return (
      <button key={option.domId} type="button" role="option" {...common} data-kind="library-track">
        <span className={styles.thumb}>
          <FallbackArt src={track.artworkUrl} label={track.title} size={40} />
          <Play aria-hidden="true" className={styles.thumbPlay} />
        </span>
        <span className={styles.optionCopy}>
          <strong className={styles.optionTitle} dir="auto">
            {track.title}
          </strong>
          <span className={styles.optionArtist} dir="auto">
            {track.creatorName ? `${track.creatorName} · ` : null}in {track.collectionName}
          </span>
        </span>
      </button>
    );
  };

  return (
    <div className={styles.wrap} ref={containerRef}>
      {/* Form reale: senza JS, Invio naviga comunque a /search (progressive enhancement). */}
      <form action="/search" method="get" onSubmit={onSubmit}>
        <div className={styles.field}>
          {loading ? (
            <Loader2 aria-hidden="true" className={styles.spin} />
          ) : (
            <Search aria-hidden="true" />
          )}
          <input
            name="q"
            type="search"
            role="combobox"
            value={query}
            onChange={(event) => onChange(event.target.value)}
            onKeyDown={onKeyDown}
            onFocus={() => {
              if (options.length > 0 || query.trim().length >= MIN_CHARS) setOpen(true);
            }}
            maxLength={80}
            placeholder={placeholder}
            autoComplete="off"
            aria-label="Cerca un brano o un artista"
            aria-expanded={showMenu}
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={activeOption?.domId}
          />
        </div>

        {/* Sempre nel DOM: i lettori di schermo annunciano i conteggi quando cambiano. */}
        <output className="sr-only" aria-live="polite">
          {status}
        </output>

        {showMenu ? (
          <div className={styles.menu}>
            {/* Solo l'elenco scorre: «Vedi tutti» resta sempre visibile in fondo al menù. */}
            <div
              role="listbox"
              id={listId}
              aria-label="Suggerimenti di ricerca"
              className={styles.list}
            >
              {showLibraryGroup ? (
                // biome-ignore lint/a11y/useSemanticElements: gruppo di opzioni in un listbox (pattern ARIA); <fieldset> è per i campi di un form.
                <div role="group" aria-labelledby={libraryLabelId} className={styles.group}>
                  <div role="presentation" id={libraryLabelId} className={styles.groupLabel}>
                    Dalla tua Libreria
                  </div>
                  {options.map((option, index) => renderOption(option, index))}
                </div>
              ) : null}
            </div>
            {query.trim().length >= MIN_CHARS ? (
              <button
                type="button"
                className={styles.seeAll}
                onMouseDown={(event) => {
                  event.preventDefault();
                  goToFullSearch(query);
                }}
              >
                {options.length === 0 && !loading
                  ? `Cerca “${query.trim()}” su Solco`
                  : `Vedi tutti i risultati per “${query.trim()}”`}
              </button>
            ) : null}
          </div>
        ) : null}
      </form>
    </div>
  );
}
