// @polsia:user-owned — /evidenza (funzione SEGRETA del bot Telegram, solo owner in privato):
// scarica il video col worker yt-dlp, lo converte in MP3 e lo mette DIRETTAMENTE fra i brani in
// evidenza (store Vercel Blob della Home), aggiornando da solo diritti.json e titoli.json.
//
// La dichiarazione dei diritti resta dell'owner: licenza e titolare vanno scritti nel comando
// (licenza=… titolare="…"); senza, non si scarica niente. Il bot non inventa mai una licenza.
//
// Ordine dei passi (ognuno annulla i precedenti se fallisce, così la Home non resta mai con un
// brano senza voce in diritti.json):
//   1. legge diritti.json e titoli.json e controlla che si possano aggiornare (prima di scaricare);
//   2. MP3 dal worker (convertAndFetchBotMp3), salvato nello store con un nome libero;
//   3. aggiunge la voce a diritti.json (scrittura condizionata dall'ETag: niente modifiche perse);
//      se non riesce → l'MP3 viene cancellato;
//   4. aggiunge la voce a titoli.json (solo nomi: se non riesce il brano resta, col nome del file);
//   5. «Aggiorna ora» del catalogo: compare in Home/ricerca entro circa un minuto.
import 'server-only';
import { BlobNotFoundError } from '@vercel/blob';
import { refreshFeaturedCatalogNow } from '@/lib/admin/featured-catalog-refresh.server';
import { blobErrorSummary, convertAndFetchBotMp3 } from '@/lib/business/bot-video-mp3.server';
import { FEATURED_GENRE_NAME_MAX, isFeaturedGenreName } from '@/lib/music/featured-genres';
import {
  RIGHTS_LICENSES,
  RIGHTS_MANIFEST_MAX_BYTES,
  RIGHTS_MANIFEST_PATHNAME,
  readUpTo,
} from '@/lib/music/featured-rights.server';
import {
  TITLE_MAX_LENGTH,
  TITLES_MANIFEST_MAX_BYTES,
  TITLES_MANIFEST_PATHNAME,
  TITLES_MAX_ENTRIES,
} from '@/lib/music/home-track-names';
import { isHomeAudioBlob } from '@/lib/music/home-tracks.server';
import type { FeaturedRightsLicence } from '@/lib/music/offline-eligibility';
import { del, get, head, put } from '@/lib/storage/blob-api.server';

type Env = Record<string, string | undefined>;
type FetchLike = typeof fetch;

/** Voci massime di diritti.json (come featured-rights.server). */
const RIGHTS_MAX_ENTRIES = 5000;
const TITOLARE_MAX = 120;
const PROVA_MAX = 300;
const MANIFEST_READ_MS = 6_000;
const BLOB_WRITE_MS = 20_000;

// ── Comando ──────────────────────────────────────────────────────────────────────────────────────

/** /evidenza (anche /evidenza@NomeBot) con il resto del messaggio. */
export const EVIDENZA_COMMAND = /^\/evidenza(?:@\w+)?(?:\s+([\s\S]*))?$/i;

export const EVIDENZA_USAGE = [
  '<b>/evidenza</b> link o descrizione <b>licenza=</b>… <b>titolare=</b>"…"',
  `Licenza: ${RIGHTS_LICENSES.join(', ')}`,
  'Facoltativi: titolo="…" artista="…" cartella="…" genere="…" offline=si|no testo=si|no prova="…"',
  'Il testo del brano (testo: true) è acceso di default: testo=no lo spegne.',
  'Es. <i>/evidenza https://youtu.be/… licenza=propria titolare="Mario Rossi" genere="Pop"</i>',
  'Pulizia: <b>/evidenza ripara</b> (anteprima) e <b>/evidenza ripara conferma</b>.',
].join('\n');

export type EvidenzaRequest = {
  /** Link o descrizione per il worker (il testo senza le opzioni chiave=valore). */
  query: string;
  licenza: FeaturedRightsLicence;
  titolare: string;
  titolo?: string;
  artista?: string;
  cartella?: string;
  genere?: string;
  offline?: boolean;
  /** testo: true in diritti.json (il player mostra il testo). Acceso di default; testo=no lo spegne. */
  testo: boolean;
  prova?: string;
};

export type EvidenzaParse = { ok: true; request: EvidenzaRequest } | { ok: false; error: string };

const OPTION_RE = /(?:^|\s)([a-z]+)=(?:"([^"]*)"|“([^”]*)”|'([^']*)'|(\S+))/gi;
const KNOWN = new Set([
  'licenza',
  'titolare',
  'titolo',
  'artista',
  'cartella',
  'genere',
  'offline',
  'testo',
  'prova',
]);

/** Niente caratteri di controllo, spazi compattati. */
function cleanText(value: string): string {
  return value
    .replace(/\p{Cc}/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Legge le opzioni chiave=valore (valori anche fra virgolette) e il link/descrizione che resta. */
export function parseEvidenzaArgs(raw: string): EvidenzaParse {
  const options = new Map<string, string>();
  const unknown: string[] = [];
  const rest = raw.replace(OPTION_RE, (_m, key: string, q1, q2, q3, bare) => {
    const name = key.toLowerCase();
    if (!KNOWN.has(name)) {
      unknown.push(name);
      return ' ';
    }
    options.set(name, cleanText(String(q1 ?? q2 ?? q3 ?? bare ?? '')));
    return ' ';
  });
  if (unknown.length > 0) return { ok: false, error: `opzione sconosciuta: ${unknown[0]}` };
  const query = cleanText(rest).slice(0, 500);
  if (!query) return { ok: false, error: 'manca il link o la descrizione del video' };

  const licenza = (options.get('licenza') ?? '').toLowerCase();
  if (!(RIGHTS_LICENSES as readonly string[]).includes(licenza)) {
    return {
      ok: false,
      error: licenza
        ? `licenza «${licenza}» non valida (usa: ${RIGHTS_LICENSES.join(', ')})`
        : 'manca licenza=… : dichiara tu la licenza del brano',
    };
  }
  const titolare = options.get('titolare') ?? '';
  if (!titolare) return { ok: false, error: 'manca titolare="…" : chi detiene i diritti' };
  if (titolare.length > TITOLARE_MAX)
    return { ok: false, error: 'titolare troppo lungo (max 120)' };

  const request: EvidenzaRequest = {
    query,
    licenza: licenza as FeaturedRightsLicence,
    titolare,
    testo: true,
  };
  const titolo = options.get('titolo');
  if (titolo) request.titolo = titolo.slice(0, TITLE_MAX_LENGTH);
  const artista = options.get('artista');
  if (artista) request.artista = artista.slice(0, TITLE_MAX_LENGTH);
  const cartella = options.get('cartella');
  if (cartella) {
    const folder = safeSegment(cartella, 60);
    if (!folder) return { ok: false, error: 'cartella non valida' };
    request.cartella = folder;
  }
  const genere = options.get('genere');
  if (genere) {
    if (genere.length > FEATURED_GENRE_NAME_MAX || !isFeaturedGenreName(genere)) {
      return { ok: false, error: `genere non valido (max ${FEATURED_GENRE_NAME_MAX} caratteri)` };
    }
    request.genere = genere;
  }
  const offline = options.get('offline')?.toLowerCase();
  if (offline) {
    if (['si', 'sì', 'true', '1', 'yes'].includes(offline)) request.offline = true;
    else if (['no', 'false', '0'].includes(offline)) request.offline = false;
    else return { ok: false, error: 'offline=si oppure offline=no' };
  }
  const testo = options.get('testo')?.toLowerCase();
  if (testo) {
    if (['si', 'sì', 'true', '1', 'yes'].includes(testo)) request.testo = true;
    else if (['no', 'false', '0'].includes(testo)) request.testo = false;
    else return { ok: false, error: 'testo=si oppure testo=no' };
  }
  const prova = options.get('prova');
  if (prova) request.prova = prova.slice(0, PROVA_MAX);
  return { ok: true, request };
}

// ── Nome del file nello store ────────────────────────────────────────────────────────────────────

/** Un segmento di percorso sicuro: niente / \ né punti iniziali, lunghezza limitata. */
export function safeSegment(value: string, max: number): string {
  return cleanText(value.normalize('NFC'))
    .replace(/[/\\:*?"<>|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[.\s]+|[.\s]+$/g, '')
    .slice(0, max)
    .trim();
}

/** Titolo e artista: quelli del comando, altrimenti «Artista - Titolo» dal titolo del video. */
export function featuredNames(
  request: Pick<EvidenzaRequest, 'titolo' | 'artista'>,
  videoTitle: string,
): { title: string; artist: string | null } {
  const fromVideo = cleanText(videoTitle);
  const dash = fromVideo.match(/^(.+?)\s+[-–—]\s+(.+)$/);
  let title: string;
  let artist: string | null;
  if (request.titolo) {
    title = request.titolo;
    artist = request.artista ?? null;
  } else if (dash) {
    // «Artista - Titolo» dal video; un artista= nel comando vince su quello del video.
    title = dash[2] ?? fromVideo;
    artist = request.artista ?? dash[1] ?? null;
  } else {
    title = fromVideo;
    artist = request.artista ?? null;
  }
  return {
    title: (cleanText(title) || 'Brano').slice(0, TITLE_MAX_LENGTH),
    artist: artist ? cleanText(artist).slice(0, TITLE_MAX_LENGTH) || null : null,
  };
}

/** Il percorso nello store: [cartella/]Artista - Titolo.mp3 (con " (n)" se il nome è già preso). */
export function featuredPathname(
  names: { title: string; artist: string | null },
  folder: string | undefined,
  attempt = 1,
): string {
  const stem =
    safeSegment(names.artist ? `${names.artist} - ${names.title}` : names.title, 150) || 'Brano';
  const suffix = attempt > 1 ? ` (${attempt})` : '';
  return `${folder ? `${folder}/` : ''}${stem}${suffix}.mp3`;
}

// ── diritti.json / titoli.json ───────────────────────────────────────────────────────────────────

export type RightsEntryInput = {
  file: string;
  licenza: FeaturedRightsLicence;
  titolare: string;
  prova?: string;
  testo?: boolean;
  offline?: boolean;
  genere?: string;
};

export type ManifestEdit = { ok: true; json: string } | { ok: false; error: string };

/** Il manifest esistente come oggetto { versione: 1, brani: [...] }, o perché non si può toccare. */
function parseManifestObject(
  text: string | null,
  name: string,
):
  | { ok: true; value: { versione: 1; brani: unknown[] } & Record<string, unknown> }
  | {
      ok: false;
      error: string;
    } {
  if (text === null) return { ok: true, value: { versione: 1, brani: [] } };
  let value: unknown;
  try {
    value = JSON.parse(text.replace(/^﻿/, ''));
  } catch {
    return { ok: false, error: `${name} non è un JSON valido: correggilo prima` };
  }
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    (value as { versione?: unknown }).versione !== 1 ||
    !Array.isArray((value as { brani?: unknown }).brani)
  ) {
    return { ok: false, error: `${name} non ha la forma { "versione": 1, "brani": [...] }` };
  }
  return { ok: true, value: value as { versione: 1; brani: unknown[] } & Record<string, unknown> };
}

function serialize(value: unknown, maxBytes: number, name: string): ManifestEdit {
  const json = `${JSON.stringify(value, null, 2)}\n`;
  if (Buffer.byteLength(json, 'utf8') > maxBytes) {
    return { ok: false, error: `${name} supererebbe ${Math.round(maxBytes / 1024)} KB` };
  }
  return { ok: true, json };
}

/** diritti.json con la voce aggiunta in fondo (il resto del file resta com'è). */
export function appendRightsEntry(text: string | null, entry: RightsEntryInput): ManifestEdit {
  const parsed = parseManifestObject(text, 'diritti.json');
  if (!parsed.ok) return parsed;
  const manifest = parsed.value;
  if (manifest.brani.length >= RIGHTS_MAX_ENTRIES) {
    return { ok: false, error: `diritti.json ha già ${RIGHTS_MAX_ENTRIES} voci` };
  }
  // Solo i campi ammessi dallo schema (strict): un campo in più invaliderebbe la voce.
  const clean: Record<string, unknown> = {
    file: entry.file,
    licenza: entry.licenza,
    titolare: entry.titolare,
  };
  if (entry.prova) clean.prova = entry.prova;
  // Solo true: il player mostra il testo (file .lrc/.txt accanto al brano o tag incorporati).
  if (entry.testo) clean.testo = true;
  if (entry.offline !== undefined) clean.offline = entry.offline;
  if (entry.genere) clean.genere = entry.genere;
  return serialize(
    // Solo versione e brani: un campo in più in cima (strict) invaliderebbe TUTTO il file.
    { versione: 1, brani: [...manifest.brani, clean] },
    RIGHTS_MANIFEST_MAX_BYTES,
    'diritti.json',
  );
}

/** titoli.json con la voce aggiunta in fondo (artista "" = nessun artista mostrato). */
export function appendTitleEntry(
  text: string | null,
  entry: { file: string; titolo: string; artista: string | null },
): ManifestEdit {
  const parsed = parseManifestObject(text, 'titoli.json');
  if (!parsed.ok) return parsed;
  const manifest = parsed.value;
  if (manifest.brani.length >= TITLES_MAX_ENTRIES) {
    return { ok: false, error: `titoli.json ha già ${TITLES_MAX_ENTRIES} voci` };
  }
  return serialize(
    {
      ...manifest,
      brani: [
        ...manifest.brani,
        { file: entry.file, titolo: entry.titolo, artista: entry.artista ?? '' },
      ],
    },
    TITLES_MANIFEST_MAX_BYTES,
    'titoli.json',
  );
}

// ── Store ────────────────────────────────────────────────────────────────────────────────────────

type BlobAccess = 'public' | 'private';
type StoreFileState =
  | { exists: false }
  | { exists: true; access: BlobAccess; etag: string; text: string }
  | { error: string };

export type BlobDeps = {
  head: typeof head;
  get: typeof get;
  put: typeof put;
  del: typeof del;
};

export const realBlob: BlobDeps = { head, get, put, del };

function accessOf(url: string): BlobAccess {
  try {
    return new URL(url).hostname.endsWith('.public.blob.vercel-storage.com') ? 'public' : 'private';
  } catch {
    return 'private';
  }
}

/** Esiste già un oggetto con questo nome? null = non si è potuto sapere. */
async function blobExists(
  blob: BlobDeps,
  token: string,
  pathname: string,
): Promise<boolean | null> {
  try {
    await blob.head(pathname, { token, abortSignal: AbortSignal.timeout(MANIFEST_READ_MS) });
    return true;
  } catch (error) {
    return error instanceof BlobNotFoundError ? false : null;
  }
}

/** Legge un manifest con il suo ETag (per riscriverlo solo se nessuno l'ha cambiato nel frattempo). */
async function readManifest(
  blob: BlobDeps,
  token: string,
  pathname: string,
  maxBytes: number,
): Promise<StoreFileState> {
  let meta: Awaited<ReturnType<typeof head>>;
  try {
    meta = await blob.head(pathname, { token, abortSignal: AbortSignal.timeout(MANIFEST_READ_MS) });
  } catch (error) {
    if (error instanceof BlobNotFoundError) return { exists: false };
    return { error: `lettura di ${pathname} non riuscita` };
  }
  if (meta.size > maxBytes) return { error: `${pathname} è troppo grande` };
  const access = accessOf(meta.url);
  try {
    const result = await blob.get(pathname, {
      access,
      token,
      useCache: false,
      abortSignal: AbortSignal.timeout(MANIFEST_READ_MS),
    });
    if (!result || result.statusCode !== 200 || !result.stream) {
      return { error: `lettura di ${pathname} non riuscita` };
    }
    const bytes = await readUpTo(result.stream, maxBytes + 1);
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    return { exists: true, access, etag: meta.etag, text };
  } catch {
    return { error: `lettura di ${pathname} non riuscita` };
  }
}

/** Riscrive (o crea) un manifest: privato se nuovo, altrimenti com'era; solo se l'ETag è lo stesso. */
async function writeManifest(
  blob: BlobDeps,
  token: string,
  pathname: string,
  state: StoreFileState & { exists: boolean },
  json: string,
): Promise<string | null> {
  const existing = state.exists ? (state as Extract<StoreFileState, { exists: true }>) : null;
  try {
    await blob.put(pathname, json, {
      access: existing?.access ?? 'private',
      token,
      contentType: 'application/json; charset=utf-8',
      addRandomSuffix: false,
      allowOverwrite: existing !== null,
      ...(existing ? { ifMatch: existing.etag } : {}),
      cacheControlMaxAge: 60,
      abortSignal: AbortSignal.timeout(BLOB_WRITE_MS),
    });
    return null;
  } catch (error) {
    return blobErrorSummary(error);
  }
}

/** Legge, aggiorna e riscrive un manifest; se intanto qualcuno l'ha cambiato riprova una volta. */
export async function updateManifest(
  blob: BlobDeps,
  token: string,
  pathname: string,
  maxBytes: number,
  edit: (text: string | null) => ManifestEdit,
): Promise<string | null> {
  let lastError = 'errore sconosciuto';
  for (let attempt = 0; attempt < 2; attempt++) {
    const state = await readManifest(blob, token, pathname, maxBytes);
    if ('error' in state) return state.error;
    const next = edit(state.exists ? state.text : null);
    if (!next.ok) return next.error;
    const failure = await writeManifest(blob, token, pathname, state, next.json);
    if (!failure) return null;
    lastError = `${pathname}: ${failure}`;
  }
  return lastError;
}

// ── Flusso completo ──────────────────────────────────────────────────────────────────────────────

export type EvidenzaOutcome =
  | {
      status: 'ok';
      pathname: string;
      title: string;
      artist: string | null;
      byteLength: number;
      /** Copertina incorporata nell'MP3 (la Home la mostra). */
      cover: boolean;
      /** Problemi non bloccanti (titoli.json non aggiornato, catalogo non rinfrescato subito). */
      warnings: string[];
    }
  | { status: 'failed'; detail: string };

/** Controllo PRIMA di scaricare: i due manifest si possono leggere e aggiornare? Mai throw. */
export async function checkFeaturedManifests(
  env: Env = process.env,
  blob: BlobDeps = realBlob,
): Promise<string | null> {
  const token = env.BLOB_READ_WRITE_TOKEN;
  if (!token) return 'Vercel Blob non è configurato';
  const probe: RightsEntryInput = { file: 'x.mp3', licenza: 'propria', titolare: 'x' };
  const rights = await readManifest(
    blob,
    token,
    RIGHTS_MANIFEST_PATHNAME,
    RIGHTS_MANIFEST_MAX_BYTES,
  );
  if ('error' in rights) return rights.error;
  const r = appendRightsEntry(rights.exists ? rights.text : null, probe);
  if (!r.ok) return r.error;
  const titles = await readManifest(
    blob,
    token,
    TITLES_MANIFEST_PATHNAME,
    TITLES_MANIFEST_MAX_BYTES,
  );
  if ('error' in titles) return titles.error;
  const t = appendTitleEntry(titles.exists ? titles.text : null, {
    file: 'x.mp3',
    titolo: 'x',
    artista: null,
  });
  return t.ok ? null : t.error;
}

/**
 * Dal video già scaricato dal worker (`mediaUrl`) al brano in evidenza con le sue voci in
 * diritti.json e titoli.json. Mai throw. `budgetMs` = tempo rimasto alla route.
 */
export async function publishBotVideoAsFeatured(
  input: { request: EvidenzaRequest; videoTitle: string; mediaUrl: string; budgetMs: number },
  deps: {
    env?: Env;
    fetchImpl?: FetchLike;
    blob?: BlobDeps;
    refresh?: () => Promise<unknown>;
    now?: () => number;
  } = {},
): Promise<EvidenzaOutcome> {
  const env = deps.env ?? process.env;
  const fetchImpl = deps.fetchImpl ?? fetch;
  const blob = deps.blob ?? realBlob;
  const refresh = deps.refresh ?? refreshFeaturedCatalogNow;
  const now = deps.now ?? Date.now;
  const token = env.BLOB_READ_WRITE_TOKEN;
  if (!token) return { status: 'failed', detail: 'Vercel Blob non è configurato' };
  const deadline = now() + input.budgetMs;
  const { request } = input;

  // 1) MP3 dal worker (lasciando ~25 s per salvarlo e aggiornare i manifest).
  const mp3 = await convertAndFetchBotMp3(input.mediaUrl, {
    env,
    fetchImpl,
    deadline,
    now,
    reserveMs: 25_000,
    outOfTime: 'tempo esaurito: rilancia /evidenza tra poco (il worker è più veloce da sveglio)',
  });
  if (mp3.status !== 'ok') return { status: 'failed', detail: mp3.detail };

  // 2) Un nome libero nello store: [cartella/]Artista - Titolo.mp3, poi " (2)", " (3)"…
  const names = featuredNames(request, input.videoTitle);
  let pathname: string | null = null;
  for (let attempt = 1; attempt <= 5; attempt++) {
    const candidate = featuredPathname(names, request.cartella, attempt);
    if (!isHomeAudioBlob(candidate))
      return { status: 'failed', detail: 'nome del file non valido' };
    const exists = await blobExists(blob, token, candidate);
    if (exists === null) return { status: 'failed', detail: 'lo store non risponde' };
    if (!exists) {
      pathname = candidate;
      break;
    }
  }
  if (!pathname) return { status: 'failed', detail: 'c’è già un brano con questo nome' };

  // 3) Salvataggio dell'MP3 (store privato; uno store pubblico rifiuta il privato → pubblico).
  let saved: { url: string } | null = null;
  let lastError: unknown = null;
  for (const access of ['private', 'public'] as const) {
    try {
      saved = await blob.put(pathname, Buffer.from(mp3.bytes), {
        access,
        token,
        contentType: 'audio/mpeg',
        addRandomSuffix: false,
        allowOverwrite: false,
        abortSignal: AbortSignal.timeout(BLOB_WRITE_MS),
      });
      break;
    } catch (error) {
      lastError = error;
    }
  }
  if (!saved) {
    return {
      status: 'failed',
      detail: `salvataggio su Vercel Blob non riuscito (${blobErrorSummary(lastError)})`,
    };
  }

  // 4) diritti.json: senza la voce il brano non resta (la Home lo mostrerebbe senza diritti).
  const file = pathname;
  const rightsError = await updateManifest(
    blob,
    token,
    RIGHTS_MANIFEST_PATHNAME,
    RIGHTS_MANIFEST_MAX_BYTES,
    (text) =>
      appendRightsEntry(text, {
        file,
        licenza: request.licenza,
        titolare: request.titolare,
        ...(request.prova ? { prova: request.prova } : {}),
        ...(request.testo ? { testo: true } : {}),
        ...(request.offline !== undefined ? { offline: request.offline } : {}),
        ...(request.genere ? { genere: request.genere } : {}),
      }),
  );
  if (rightsError) {
    await blob.del(saved.url, { token }).catch(() => undefined);
    return {
      status: 'failed',
      detail: `diritti.json non aggiornato (${rightsError}): brano tolto`,
    };
  }

  // 5) titoli.json (solo i nomi mostrati): se non riesce, vale il nome del file.
  const warnings: string[] = [];
  const titlesError = await updateManifest(
    blob,
    token,
    TITLES_MANIFEST_PATHNAME,
    TITLES_MANIFEST_MAX_BYTES,
    (text) => appendTitleEntry(text, { file, titolo: names.title, artista: names.artist }),
  );
  if (titlesError) warnings.push(`titoli.json non aggiornato (${titlesError})`);

  // 6) Subito visibile: stesso «Aggiorna ora» della pagina admin.
  try {
    await refresh();
  } catch {
    warnings.push('catalogo non rinfrescato subito: comparirà entro qualche minuto');
  }

  return {
    status: 'ok',
    pathname,
    title: names.title,
    artist: names.artist,
    byteLength: mp3.bytes.byteLength,
    cover: mp3.cover,
    warnings,
  };
}
