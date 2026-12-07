// @polsia:user-owned — pulizia dei brani in evidenza (comando segreto /evidenza-ripara del bot).
//
// Due tempi: ANTEPRIMA (legge store, diritti.json e titoli.json e calcola le modifiche, senza
// toccare nulla) e APPLICA (solo dopo la conferma dell'owner). Ripara solo ciò che si può riparare
// senza inventare niente:
//   - diritti.json: tiene solo "versione" e "brani" in cima (un campo in più invalida TUTTO il file),
//     toglie dalle voci i campi che lo schema non ammette (invalidano la voce), toglie le voci dei
//     doppioni cancellati e le voci ripetute per lo stesso file (vince la prima). Non scrive MAI
//     una licenza o un titolare: una voce senza resta da completare a mano (lo dice il riepilogo).
//   - doppioni: «Nome (2).mp3», «Nome (3).mp3»… quando c'è già «Nome.mp3» (o la copia col numero
//     più basso) nella stessa cartella: si cancellano, con le loro voci.
//   - titoli.json: titoli senza «(Official Video)», «[idYouTube]», «%20» e simili.
import 'server-only';
import { refreshFeaturedCatalogNow } from '@/lib/admin/featured-catalog-refresh.server';
import {
  type BlobDeps,
  type ManifestEdit,
  realBlob,
  updateManifest,
} from '@/lib/business/bot-featured.server';
import {
  diagnoseRightsManifestText,
  RIGHTS_MANIFEST_MAX_BYTES,
  RIGHTS_MANIFEST_PATHNAME,
  readStoreTextFile,
} from '@/lib/music/featured-rights.server';
import {
  parseHomeTrackNames,
  TITLE_MAX_LENGTH,
  TITLES_MANIFEST_MAX_BYTES,
  TITLES_MANIFEST_PATHNAME,
} from '@/lib/music/home-track-names';
import {
  collectHomeStore,
  type HomeStoreFile,
  trackNameFromPathname,
} from '@/lib/music/home-tracks.server';

type Env = Record<string, string | undefined>;

/** I campi che lo schema di una voce di diritti.json ammette (è strict). */
const RIGHTS_FIELDS = ['file', 'licenza', 'titolare', 'prova', 'testo', 'offline', 'genere'];
const READ_MS = 6_000;

export type StoreAudio = { pathname: string; url: string; size: number; uploadedAt: Date };

// ── Doppioni ─────────────────────────────────────────────────────────────────────────────────────

const COPY_RE = /^(.*?) \((\d{1,3})\)(\.[A-Za-z0-9]+)$/;

/** I file «Nome (n).ext» che ripetono un brano già presente nella stessa cartella. */
export function duplicateCopies(audio: readonly StoreAudio[]): StoreAudio[] {
  const groups = new Map<string, { copy: number; file: StoreAudio }[]>();
  for (const file of audio) {
    const match = COPY_RE.exec(file.pathname);
    const key = (match ? `${match[1]}${match[3]}` : file.pathname).normalize('NFC').toLowerCase();
    const copy = match ? Number(match[2]) : 1;
    const list = groups.get(key) ?? [];
    list.push({ copy, file });
    groups.set(key, list);
  }
  const remove: StoreAudio[] = [];
  for (const list of groups.values()) {
    if (list.length < 2) continue;
    // Si tiene l'originale (senza numero) o la copia col numero più basso.
    list.sort((a, b) => a.copy - b.copy);
    for (const { file } of list.slice(1)) remove.push(file);
  }
  return remove;
}

// ── Titoli ───────────────────────────────────────────────────────────────────────────────────────

const NOISE: RegExp[] = [
  // (Official Video), [Official Music Video], (Official Audio), (Lyric Video), (Visualizer), (Video ufficiale)…
  /\s*[([](?:official\s+)?(?:music\s+|lyrics?\s+|audio\s+|hd\s+|4k\s+)?(?:video|audio|visuali[sz]er)(?:\s+ufficiale)?(?:\s+hd)?[)\]]/gi,
  /\s*[([](?:video|audio)\s+ufficiale[)\]]/gi,
  /\s*[([](?:official|lyrics?|testo)[)\]]/gi,
  // L'id di YouTube che yt-dlp aggiunge: [6xnKHg0T2rA]
  /\s*\[[A-Za-z0-9_-]{11}\]/g,
];

/** Un titolo ripulito dal «rumore» dei video (e da %20 rimasti nel nome del file). */
export function cleanTrackTitle(title: string): string {
  let out = title.replace(/%20/g, ' ');
  for (const re of NOISE) out = out.replace(re, '');
  out = out.replace(/\s{2,}/g, ' ').trim();
  return (out || title.trim()).slice(0, TITLE_MAX_LENGTH);
}

// ── diritti.json ─────────────────────────────────────────────────────────────────────────────────

export type RightsRepair =
  | { status: 'ok'; json: string; changes: string[]; incomplete: string[] }
  | { status: 'unchanged'; incomplete: string[] }
  | { status: 'unrepairable'; reason: string };

/** diritti.json riparato (vedi testa del file), o perché non si può riparare in automatico. */
export function repairRightsText(text: string | null, removed: ReadonlySet<string>): RightsRepair {
  if (text === null) return { status: 'unchanged', incomplete: [] };
  let raw: unknown;
  try {
    raw = JSON.parse(text.replace(/^﻿/, ''));
  } catch {
    return {
      status: 'unrepairable',
      reason: 'diritti.json non è un JSON valido (errore di sintassi): va corretto a mano',
    };
  }
  const changes: string[] = [];
  let brani: unknown[];
  if (Array.isArray(raw)) {
    brani = raw;
    changes.push('il file era solo un elenco: ora è { "versione": 1, "brani": [...] }');
  } else if (raw && typeof raw === 'object' && Array.isArray((raw as { brani?: unknown }).brani)) {
    const obj = raw as Record<string, unknown>;
    brani = obj.brani as unknown[];
    const extra = Object.keys(obj).filter((k) => k !== 'versione' && k !== 'brani');
    if (extra.length > 0) {
      changes.push(`tolti i campi in cima che invalidavano tutto il file: ${extra.join(', ')}`);
    }
    if (obj.versione !== 1) changes.push('"versione" impostata a 1');
  } else {
    return { status: 'unrepairable', reason: 'diritti.json non ha un elenco "brani": va rifatto' };
  }

  const kept: Record<string, unknown>[] = [];
  const seen = new Set<string>();
  const incomplete: string[] = [];
  let strippedFields = 0;
  let droppedDuplicates = 0;
  let droppedRemoved = 0;
  let droppedJunk = 0;
  for (const item of brani) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      droppedJunk += 1;
      continue;
    }
    const entry = item as Record<string, unknown>;
    if (typeof entry.file !== 'string' || !entry.file) {
      droppedJunk += 1;
      continue;
    }
    const key = entry.file.normalize('NFC');
    if (removed.has(key)) {
      droppedRemoved += 1;
      continue;
    }
    if (seen.has(key)) {
      droppedDuplicates += 1;
      continue;
    }
    seen.add(key);
    const clean: Record<string, unknown> = {};
    for (const field of RIGHTS_FIELDS) if (field in entry) clean[field] = entry[field];
    if (Object.keys(entry).length !== Object.keys(clean).length) strippedFields += 1;
    if (typeof clean.licenza !== 'string' || typeof clean.titolare !== 'string') {
      incomplete.push(entry.file);
    }
    kept.push(clean);
  }
  if (strippedFields) changes.push(`${strippedFields} voci: tolti campi non ammessi`);
  if (droppedDuplicates) changes.push(`${droppedDuplicates} voci ripetute tolte`);
  if (droppedRemoved) changes.push(`${droppedRemoved} voci di doppioni cancellati tolte`);
  if (droppedJunk) changes.push(`${droppedJunk} voci illeggibili tolte`);
  if (changes.length === 0) return { status: 'unchanged', incomplete };
  const json = `${JSON.stringify({ versione: 1, brani: kept }, null, 2)}\n`;
  if (Buffer.byteLength(json) > RIGHTS_MANIFEST_MAX_BYTES) {
    return { status: 'unrepairable', reason: 'diritti.json resterebbe oltre 256 KB' };
  }
  return { status: 'ok', json, changes, incomplete };
}

// ── titoli.json ──────────────────────────────────────────────────────────────────────────────────

export type TitleChange = { file: string; from: string; to: string };

/** titoli.json con i titoli ripuliti (e senza le voci dei doppioni cancellati). */
export function repairTitlesText(
  text: string | null,
  audio: readonly StoreAudio[],
  removed: ReadonlySet<string>,
): { json: string | null; changes: TitleChange[]; error?: string } {
  let obj: { versione: 1; brani: Record<string, unknown>[] } = { versione: 1, brani: [] };
  if (text !== null) {
    try {
      const raw = JSON.parse(text.replace(/^﻿/, ''));
      if (!raw || typeof raw !== 'object' || !Array.isArray(raw.brani)) throw new Error('shape');
      obj = {
        versione: 1,
        brani: (raw.brani as unknown[]).filter(
          (e): e is Record<string, unknown> => !!e && typeof e === 'object' && !Array.isArray(e),
        ),
      };
    } catch {
      return { json: null, changes: [], error: 'titoli.json non è leggibile: lasciato com’è' };
    }
  }
  const parsed = text === null ? null : parseHomeTrackNames(text);
  const names = parsed?.ok ? parsed.names : new Map();
  let touched = false;
  const before = obj.brani.length;
  obj.brani = obj.brani.filter(
    (e) => !(typeof e.file === 'string' && removed.has(e.file.normalize('NFC'))),
  );
  if (obj.brani.length !== before) touched = true;

  const changes: TitleChange[] = [];
  for (const file of audio) {
    const key = file.pathname.normalize('NFC');
    if (removed.has(key)) continue;
    const fromFile = trackNameFromPathname(file.pathname);
    const custom = names.get(key) as { title?: string; artist?: string | null } | undefined;
    const current = custom?.title ?? fromFile.title;
    const cleaned = cleanTrackTitle(current);
    if (cleaned === current) continue;
    changes.push({ file: file.pathname, from: current, to: cleaned });
    const existing = obj.brani.find(
      (e) => typeof e.file === 'string' && e.file.normalize('NFC') === key,
    );
    if (existing) existing.titolo = cleaned;
    else {
      obj.brani.push({
        file: file.pathname,
        titolo: cleaned,
        artista: custom?.artist ?? fromFile.artist ?? '',
      });
    }
    touched = true;
  }
  if (!touched) return { json: null, changes };
  const json = `${JSON.stringify(obj, null, 2)}\n`;
  if (Buffer.byteLength(json) > TITLES_MANIFEST_MAX_BYTES) {
    return { json: null, changes: [], error: 'titoli.json resterebbe oltre 256 KB' };
  }
  return { json, changes };
}

// ── Anteprima e applicazione ─────────────────────────────────────────────────────────────────────

export type RepairPlan = {
  tracks: number;
  rightsStatus: string;
  rightsReasons: string[];
  declaredBefore: number;
  declaredAfter: number | null;
  rights: RightsRepair;
  duplicates: StoreAudio[];
  titles: TitleChange[];
  titlesError?: string;
  /** Brani senza una voce valida in diritti.json (dopo la riparazione): vanno dichiarati a mano. */
  undeclared: string[];
};

type Loaded = {
  token: string;
  audio: StoreAudio[];
  rightsText: string | null;
  titlesText: string | null;
};

async function load(env: Env): Promise<Loaded | { error: string }> {
  const token = env.BLOB_READ_WRITE_TOKEN;
  if (!token) return { error: 'Vercel Blob non è configurato' };
  const listing = await collectHomeStore(
    token,
    new Set([RIGHTS_MANIFEST_PATHNAME, TITLES_MANIFEST_PATHNAME]),
  );
  if (listing.failed || !listing.complete) {
    return { error: 'elenco dello store incompleto: riprova tra poco' };
  }
  const named = new Map<string, HomeStoreFile>(listing.named.map((f) => [f.pathname, f]));
  const read = async (name: string, max: number) => {
    const res = await readStoreTextFile(token, named.get(name) ?? null, READ_MS, max);
    if (res.status === 'text') return { text: res.text };
    if (res.status === 'missing') return { text: null };
    return { error: `${name}: lettura non riuscita (${res.status})` };
  };
  const rights = await read(RIGHTS_MANIFEST_PATHNAME, RIGHTS_MANIFEST_MAX_BYTES);
  if ('error' in rights) return { error: rights.error ?? 'diritti.json' };
  const titles = await read(TITLES_MANIFEST_PATHNAME, TITLES_MANIFEST_MAX_BYTES);
  if ('error' in titles) return { error: titles.error ?? 'titoli.json' };
  return {
    token,
    audio: listing.audio.map((b) => ({
      pathname: b.pathname,
      url: b.url,
      size: b.size,
      uploadedAt: b.uploadedAt,
    })),
    rightsText: rights.text,
    titlesText: titles.text,
  };
}

/** Il piano dai dati letti (senza rete: testabile). */
export function computeRepairPlan(data: Omit<Loaded, 'token'>): RepairPlan {
  const duplicates = duplicateCopies(data.audio);
  const removed = new Set(duplicates.map((d) => d.pathname.normalize('NFC')));
  const remaining = data.audio.filter((a) => !removed.has(a.pathname.normalize('NFC')));
  const paths = remaining.map((a) => a.pathname);

  const before =
    data.rightsText === null ? null : diagnoseRightsManifestText(data.rightsText, paths);
  const rights = repairRightsText(data.rightsText, removed);
  const afterText = rights.status === 'ok' ? rights.json : data.rightsText;
  const after = afterText === null ? null : diagnoseRightsManifestText(afterText, paths);
  const declared = after?.declared ?? new Map();
  const titles = repairTitlesText(data.titlesText, remaining, removed);
  return {
    tracks: data.audio.length,
    rightsStatus: before?.status ?? 'missing',
    rightsReasons: before?.reasons ?? ['diritti.json non c’è'],
    declaredBefore: before?.counts.valid ?? 0,
    declaredAfter: after ? after.counts.valid : null,
    rights,
    duplicates,
    titles: titles.changes,
    ...(titles.error ? { titlesError: titles.error } : {}),
    undeclared: remaining.map((a) => a.pathname).filter((p) => !declared.has(p)),
  };
}

export async function previewFeaturedRepair(
  env: Env = process.env,
): Promise<RepairPlan | { error: string }> {
  try {
    const data = await load(env);
    if ('error' in data) return data;
    return computeRepairPlan(data);
  } catch {
    return { error: 'anteprima non riuscita' };
  }
}

export type RepairResult = { plan: RepairPlan; done: string[]; failed: string[] };

/** Applica il piano ricalcolato SUBITO prima (sui dati di adesso, non su quelli dell'anteprima). */
export async function applyFeaturedRepair(
  env: Env = process.env,
  blob: BlobDeps = realBlob,
  refresh: () => Promise<unknown> = refreshFeaturedCatalogNow,
): Promise<RepairResult | { error: string }> {
  const data = await load(env).catch(() => ({ error: 'lettura non riuscita' }));
  if ('error' in data) return data;
  const plan = computeRepairPlan(data);
  const removed = new Set(plan.duplicates.map((d) => d.pathname.normalize('NFC')));
  const done: string[] = [];
  const failed: string[] = [];

  // 1) diritti.json (riletto e riparato al momento della scrittura, con ETag).
  if (plan.rights.status === 'ok') {
    const error = await updateManifest(
      blob,
      data.token,
      RIGHTS_MANIFEST_PATHNAME,
      RIGHTS_MANIFEST_MAX_BYTES,
      (text): ManifestEdit => {
        const r = repairRightsText(text, removed);
        if (r.status === 'ok') return { ok: true, json: r.json };
        return { ok: false, error: r.status === 'unrepairable' ? r.reason : 'già a posto' };
      },
    );
    if (error && error !== 'già a posto') failed.push(`diritti.json: ${error}`);
    else if (!error) done.push('diritti.json riparato');
  }

  // 2) titoli.json.
  const remaining = data.audio.filter((a) => !removed.has(a.pathname.normalize('NFC')));
  if (plan.titles.length > 0 || removed.size > 0) {
    const error = await updateManifest(
      blob,
      data.token,
      TITLES_MANIFEST_PATHNAME,
      TITLES_MANIFEST_MAX_BYTES,
      (text): ManifestEdit => {
        const r = repairTitlesText(text, remaining, removed);
        if (r.json) return { ok: true, json: r.json };
        return { ok: false, error: r.error ?? 'già a posto' };
      },
    );
    if (error && error !== 'già a posto') failed.push(`titoli.json: ${error}`);
    else if (!error) done.push(`titoli.json aggiornato (${plan.titles.length} titoli ripuliti)`);
  }

  // 3) Doppioni: cancellati DOPO che i manifest non li nominano più.
  let deleted = 0;
  for (const dup of plan.duplicates) {
    try {
      await blob.del(dup.url, { token: data.token });
      deleted += 1;
    } catch {
      failed.push(`non cancellato: ${dup.pathname}`);
    }
  }
  if (deleted) done.push(`${deleted} doppioni cancellati`);

  try {
    await refresh();
  } catch {
    failed.push('catalogo non rinfrescato subito: si aggiorna entro qualche minuto');
  }
  return { plan, done, failed };
}
