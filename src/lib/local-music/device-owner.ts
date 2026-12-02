// @polsia:user-owned — «La tua musica» appartiene a UN account per dispositivo.
//
// I brani offline (copie scaricate e file propri, IndexedDB `solco-local-music`) e le liste che li
// accompagnano vivono nel browser, non sul server. Prima non avevano proprietario: su un dispositivo
// condiviso chi entrava con un altro account (anche appena creato) o senza account vedeva e
// ascoltava i brani offline dell'utente precedente. Ora:
//   - il dispositivo ricorda l'account che lo usa (localStorage `solco:device-owner:v1`);
//   - all'accesso di un account DIVERSO si cancella tutto ciò che era dell'altro (brani offline,
//     elenco delle copie in evidenza, bozza di «Crea playlist», avanzamento delle flashcard);
//   - un dispositivo senza proprietario (dati di prima di questa regola): si tengono solo i brani
//     aggiunti DOPO la creazione dell'account che entra; quelli più vecchi erano di qualcun altro;
//   - da ospite confermato (il server risponde «nessun utente») su un dispositivo con proprietario,
//     «La tua musica» non si mostra; offline (sessione non verificabile) resta disponibile.
'use client';

import { useEffect, useState } from 'react';
import {
  FEATURED_OFFLINE_COPIES_KEY,
  FEATURED_OFFLINE_DISK_LOOK_KEY,
  forgetFeaturedCopies,
} from '@/components/custom/music/featured-offline-copies';
import { notifyLocalMusicChanged } from '@/components/custom/music/offline-download';
import { useSession } from '@/lib/auth-client';
import { DRAFT_STORAGE_KEY } from '@/lib/business/playlist-engine';
import { clearAll, isLocalMusicSupported, listTracks, removeTrack } from '@/lib/local-music/store';

export const DEVICE_OWNER_KEY = 'solco:device-owner:v1';
const FLASHCARDS_PREFIX = 'solco.flashcards.v1.';

function local(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
}

export function readDeviceOwner(): string | null {
  try {
    return local()?.getItem(DEVICE_OWNER_KEY) || null;
  } catch {
    return null;
  }
}

function writeDeviceOwner(userId: string) {
  try {
    local()?.setItem(DEVICE_OWNER_KEY, userId);
  } catch {
    // Storage non disponibile: al prossimo accesso si ricontrolla.
  }
}

/** Bozza di «Crea playlist» (sessionStorage): mai a chi entra dopo. Anche all'uscita. */
export function forgetPlaylistDraft() {
  try {
    window.sessionStorage.removeItem(DRAFT_STORAGE_KEY);
  } catch {
    // Storage non disponibile.
  }
}

function forgetAccountLocalState() {
  forgetPlaylistDraft();
  const storage = local();
  if (!storage) return;
  try {
    storage.removeItem(FEATURED_OFFLINE_COPIES_KEY);
    storage.removeItem(FEATURED_OFFLINE_DISK_LOOK_KEY);
    const keys: string[] = [];
    for (let i = 0; i < storage.length; i += 1) {
      const key = storage.key(i);
      if (key?.startsWith(FLASHCARDS_PREFIX)) keys.push(key);
    }
    for (const key of keys) storage.removeItem(key);
  } catch {
    // Storage non disponibile.
  }
}

function toMillis(value: unknown): number | null {
  if (value instanceof Date) return Number.isFinite(value.getTime()) ? value.getTime() : null;
  if (typeof value === 'string' || typeof value === 'number') {
    const ms = new Date(value).getTime();
    return Number.isFinite(ms) ? ms : null;
  }
  return null;
}

export type DeviceUser = { id: string; createdAt?: unknown };

/** Cancella i brani offline e lo stato locale di un altro account. */
async function wipeDeviceLibrary() {
  forgetAccountLocalState();
  if (isLocalMusicSupported()) await clearAll();
}

/** Dispositivo senza proprietario: via i brani aggiunti prima che l'account esistesse. */
async function dropTracksOlderThan(createdAtMs: number) {
  if (!isLocalMusicSupported()) return;
  const tracks = await listTracks();
  const old = tracks.filter((track) => track.addedAt < createdAtMs).map((track) => track.id);
  if (old.length === 0) return;
  if (old.length === tracks.length) {
    await wipeDeviceLibrary();
    return;
  }
  for (const id of old) await removeTrack(id);
  forgetFeaturedCopies(old);
}

let claim: { userId: string; done: Promise<void> } | null = null;

/**
 * Assegna il dispositivo all'account che ha fatto l'accesso, cancellando prima i dati di un altro
 * account. Una sola esecuzione per account e pagina (la condividono tutti i componenti).
 */
export function claimDevice(user: DeviceUser): Promise<void> {
  if (claim?.userId === user.id) return claim.done;
  const done = (async () => {
    const owner = readDeviceOwner();
    try {
      if (owner && owner !== user.id) {
        await wipeDeviceLibrary();
        notifyLocalMusicChanged();
      } else if (!owner) {
        const createdAt = toMillis(user.createdAt);
        if (createdAt !== null) {
          await dropTracksOlderThan(createdAt);
          notifyLocalMusicChanged();
        }
      }
    } catch {
      // IndexedDB non disponibile: niente da mostrare comunque. Il proprietario si aggiorna lo
      // stesso solo se la pulizia non serviva; altrimenti si riprova al prossimo caricamento.
      if (owner && owner !== user.id) throw new Error('device_wipe_failed');
    }
    writeDeviceOwner(user.id);
  })();
  claim = { userId: user.id, done };
  done.catch(() => {
    if (claim?.done === done) claim = null;
  });
  return done;
}

/** Account eliminato: via i suoi brani offline e il proprietario del dispositivo. */
export async function forgetDeviceLibrary(): Promise<void> {
  claim = null;
  try {
    await wipeDeviceLibrary();
  } catch {
    // IndexedDB non disponibile: il prossimo account diverso farà la pulizia all'accesso.
  }
  try {
    local()?.removeItem(DEVICE_OWNER_KEY);
  } catch {
    // Storage non disponibile.
  }
  notifyLocalMusicChanged();
}

/** Solo per i test: dimentica l'assegnazione in corso. */
export function resetDeviceClaimForTests() {
  claim = null;
}

export type DeviceLibraryAccess = 'wait' | 'show' | 'hide';

/**
 * Se «La tua musica» si può mostrare a chi sta usando la pagina:
 * - account: 'wait' finché il dispositivo non è suo (dati di altri cancellati), poi 'show';
 * - ospite confermato: 'hide' se il dispositivo ha un proprietario, altrimenti 'show';
 * - sessione non verificabile (offline): 'show', è il caso d'uso dei brani offline.
 */
export function useDeviceLibraryAccess(): DeviceLibraryAccess {
  const { data, isPending, error } = useSession();
  const user = data?.user ?? null;
  const userId = user?.id ?? null;
  const createdAt = (user as { createdAt?: unknown } | null)?.createdAt;
  const [claimedFor, setClaimedFor] = useState<string | null>(null);
  const [owner, setOwner] = useState<string | null>(null);

  useEffect(() => {
    if (!userId) {
      setOwner(readDeviceOwner());
      return;
    }
    let active = true;
    claimDevice({ id: userId, createdAt })
      .then(() => {
        if (active) setClaimedFor(userId);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [userId, createdAt]);

  if (isPending) return 'wait';
  if (userId) return claimedFor === userId ? 'show' : 'wait';
  if (error) return 'show';
  return owner ? 'hide' : 'show';
}

/** Monta il controllo in ogni pagina (global-mounts): pulizia anche senza aprire la Libreria. */
export function DeviceOwnerSync() {
  useDeviceLibraryAccess();
  return null;
}
