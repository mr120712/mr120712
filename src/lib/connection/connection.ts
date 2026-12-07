// @polsia:user-owned — stato della connessione fra il browser e il server di Solco (client e test).
// Tre stati: 'online' (il server risponde), 'offline' (il dispositivo è senza rete),
// 'unreachable' (c'è rete ma il server non risponde: Wi-Fi con portale, rete mobile appesa,
// deploy in corso). Al ritorno a 'online' parte l'evento RECONNECTED_EVENT: le sezioni che
// mostrano dati del server (Home, classifica) si aggiornano subito invece di aspettare il
// prossimo controllo periodico.

export type ConnectionState = 'online' | 'offline' | 'unreachable';

/** Evento su `window` quando la connessione col server torna dopo un'interruzione. */
export const RECONNECTED_EVENT = 'solco:reconnected';

/** Endpoint leggero (nessun dato utente, nessun database) per sapere se il server risponde. */
export const PING_ENDPOINT = '/api/ping';

/** Oltre questo tempo un ping senza risposta conta come server non raggiungibile. */
export const PING_TIMEOUT_MS = 6_000;

const BACKOFF_BASE_MS = 2_000;
const BACKOFF_MAX_MS = 30_000;

/**
 * Attesa prima del tentativo n (0, 1, 2…): 2 s, 4 s, 8 s… fino a 30 s, con un ±20% casuale così
 * tanti dispositivi che perdono la rete insieme (deploy, guasto) non tornano tutti nello stesso
 * istante.
 */
export function reconnectDelay(attempt: number, random: () => number = Math.random): number {
  const n = Math.max(0, Math.trunc(attempt));
  const base = Math.min(BACKOFF_MAX_MS, BACKOFF_BASE_MS * 2 ** Math.min(n, 10));
  const jitter = 0.8 + random() * 0.4;
  return Math.round(Math.min(BACKOFF_MAX_MS, base * jitter));
}

/** true se il server risponde entro PING_TIMEOUT_MS (qualunque risposta HTTP 2xx). */
export async function pingServer(
  fetchImpl: typeof fetch = fetch,
  timeoutMs: number = PING_TIMEOUT_MS,
): Promise<boolean> {
  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = setTimeout(() => controller?.abort(), timeoutMs);
  try {
    const response = await fetchImpl(PING_ENDPOINT, {
      cache: 'no-store',
      credentials: 'same-origin',
      signal: controller?.signal,
    });
    return response.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

/** Avvisa le sezioni che la connessione col server è tornata. */
export function announceReconnected(target: EventTarget | undefined = globalThis.window): void {
  target?.dispatchEvent(new Event(RECONNECTED_EVENT));
}

/** Evento su `window`: una richiesta al server è fallita per rete o tempo scaduto (non per un 4xx/5xx). */
export const REQUEST_FAILED_EVENT = 'solco:request-failed';

/** true per un errore di rete o una richiesta interrotta per tempo scaduto (fetch/AbortController). */
export function isNetworkFailure(error: unknown): boolean {
  if (error instanceof TypeError) return true;
  return (
    typeof error === 'object' &&
    error !== null &&
    'name' in error &&
    ((error as { name: unknown }).name === 'AbortError' ||
      (error as { name: unknown }).name === 'TimeoutError')
  );
}

/**
 * Da chiamare nel `catch` di una richiesta: se è un errore di rete, l'indicatore di connessione
 * controlla subito il server (e, se serve, mostra l'avviso). Gli errori HTTP non contano.
 */
export function reportRequestFailure(
  error: unknown,
  target: EventTarget | undefined = globalThis.window,
): void {
  if (isNetworkFailure(error)) target?.dispatchEvent(new Event(REQUEST_FAILED_EVENT));
}
