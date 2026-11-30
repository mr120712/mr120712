// @polsia:user-owned — musica di sottofondo (/ascolta/sottofondo): le quattro sessioni, i loro tag
// radio e le funzioni pure usate dalla pagina server e dal componente client (nessun import
// server-only). Una pagina sola: la sessione è il parametro ?sessione=, l'indirizzo canonico resta
// /ascolta/sottofondo.
import { isSafeAuthDestination } from '@/lib/business/auth-form';
import type { RadioStation } from '@/lib/contracts/library';

export const BACKGROUND_PATH = '/ascolta/sottofondo';
export const BACKGROUND_SESSION_PARAM = 'sessione';

export const BACKGROUND_SESSION_IDS = ['studio', 'lavoro', 'lettura', 'relax'] as const;
export type BackgroundSessionId = (typeof BACKGROUND_SESSION_IDS)[number];
export const DEFAULT_BACKGROUND_SESSION: BackgroundSessionId = 'studio';

/** Stazioni chieste a Radio Browser per ogni tag, e quante ne mostra una sessione. */
export const BACKGROUND_STATIONS_PER_TAG = 12;
export const BACKGROUND_STATION_LIMIT = 18;

export type BackgroundSession = {
  id: BackgroundSessionId;
  /** Etichetta del selettore. */
  label: string;
  /** Titolo della sessione (h2 sopra l'elenco). */
  title: string;
  /** Una riga sotto il titolo. */
  description: string;
  /**
   * Tag Radio Browser (minuscoli), dal più adatto: solo quelli già provati per i mood della Home
   * (src/lib/music/moods.ts: relax, concentrazione, notte), ricombinati per sessione.
   */
  radioTags: readonly string[];
};

export const backgroundSessions: readonly BackgroundSession[] = [
  {
    id: 'studio',
    label: 'Studio',
    title: 'Per studiare',
    description:
      'Beat lo-fi e pianoforte: un sottofondo regolare, senza sorprese, per restare sui libri.',
    radioTags: ['lofi', 'study', 'piano'],
  },
  {
    id: 'lavoro',
    label: 'Lavoro',
    title: 'Per lavorare',
    description: 'Lounge e lo-fi a volume costante, per le ore alla scrivania.',
    radioTags: ['lounge', 'lofi', 'chillout'],
  },
  {
    id: 'lettura',
    label: 'Lettura',
    title: 'Per leggere',
    description: 'Pianoforte e ambient: suoni lenti che lasciano spazio alla pagina.',
    radioTags: ['piano', 'ambient', 'study'],
  },
  {
    id: 'relax',
    label: 'Relax',
    title: 'Per rilassarti',
    description: 'Chillout, lounge e ambient per rallentare a fine giornata.',
    radioTags: ['chillout', 'lounge', 'ambient'],
  },
];

/** La sessione del parametro ?sessione= (anche ripetuto: vale il primo); se manca o è sconosciuta, Studio. */
export function parseBackgroundSession(
  value: string | readonly string[] | null | undefined,
): BackgroundSessionId {
  const raw = (typeof value === 'string' ? value : value?.[0])?.trim().toLowerCase();
  return (BACKGROUND_SESSION_IDS as readonly string[]).includes(raw ?? '')
    ? (raw as BackgroundSessionId)
    : DEFAULT_BACKGROUND_SESSION;
}

export function backgroundSession(id: BackgroundSessionId): BackgroundSession {
  const found = backgroundSessions.find((session) => session.id === id);
  if (!found) throw new RangeError(`Sessione sconosciuta: ${id}`);
  return found;
}

/**
 * L'indirizzo di una sessione: solo il parametro `sessione`, mai gli utm_* del link di arrivo (la
 * campagna resta nella scheda del browser, vedi src/lib/campaign.ts).
 */
export function backgroundSessionPath(id: BackgroundSessionId): string {
  const path = `${BACKGROUND_PATH}?${BACKGROUND_SESSION_PARAM}=${id}`;
  return isSafeAuthDestination(path) ? path : BACKGROUND_PATH;
}

/** Registrazione o accesso che, completati, riportano alla sessione scelta. */
export function backgroundAuthHref(flow: 'signup' | 'login', id: BackgroundSessionId): string {
  return `/${flow}?callbackURL=${encodeURIComponent(backgroundSessionPath(id))}`;
}

/** Le richieste a /api/music/radio che ricostruiscono l'elenco di una sessione (una per tag). */
export function backgroundRadioApiPaths(id: BackgroundSessionId): string[] {
  return backgroundSession(id).radioTags.map(
    (tag) => `/api/music/radio?tag=${encodeURIComponent(tag)}&limit=${BACKGROUND_STATIONS_PER_TAG}`,
  );
}

/**
 * Un elenco solo dagli elenchi dei tag: a turno uno per tag (così il primo tag non occupa tutto),
 * senza doppioni per id o per nome (su Radio Browser la stessa stazione compare più volte).
 */
export function mergeSessionStations(
  lists: readonly (readonly RadioStation[])[],
  max = BACKGROUND_STATION_LIMIT,
): RadioStation[] {
  const merged: RadioStation[] = [];
  const seenIds = new Set<string>();
  const seenNames = new Set<string>();
  const longest = Math.max(0, ...lists.map((list) => list.length));
  for (let index = 0; index < longest && merged.length < max; index += 1) {
    for (const list of lists) {
      const station = list[index];
      if (!station || merged.length >= max) continue;
      const name = station.name.trim().toLowerCase();
      if (seenIds.has(station.id) || seenNames.has(name)) continue;
      seenIds.add(station.id);
      seenNames.add(name);
      merged.push(station);
    }
  }
  return merged;
}
