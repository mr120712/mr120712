// @polsia:user-owned — segnale «ascolto avviato»: quando un brano ha suonato davvero, il player lo
// dice UNA volta per pagina caricata a POST /api/visits/listen, con il solo tipo di sorgente e, se
// questa scheda è arrivata da una campagna (utm_*), le sue etichette. Nessun brano, nessun utente.
// Stesse esclusioni del segnale di visita (Do Not Track, Global Privacy Control, automazioni).
import { visitTrackingAllowed } from '@/components/custom/visit-beacon';
import { recallCampaign } from '@/lib/campaign';
import { LISTEN_SOURCES, type ListenStartBeacon } from '@/lib/contracts/site-visit';

export const LISTEN_ENDPOINT = '/api/visits/listen';

let reported = false;

/** Solo per i test: riapre il segnale. */
export function resetListenBeaconForTests() {
  reported = false;
}

export function reportListenStart(playbackMode: string | null | undefined): void {
  if (reported || typeof window === 'undefined') return;
  // Un file dell'ascoltatore non manda nulla: resta sul dispositivo.
  if (playbackMode === 'local') return;
  const source = (LISTEN_SOURCES as readonly string[]).includes(playbackMode ?? '')
    ? (playbackMode as ListenStartBeacon['source'])
    : 'other';
  if (!visitTrackingAllowed(navigator)) return;
  reported = true;
  const utm = recallCampaign();
  const body: ListenStartBeacon = { source, ...(utm ? { utm } : {}) };
  fetch(LISTEN_ENDPOINT, {
    method: 'POST',
    credentials: 'same-origin',
    keepalive: true,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  }).catch(() => undefined);
}
