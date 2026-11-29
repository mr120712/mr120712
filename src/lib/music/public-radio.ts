// @polsia:user-owned — vetrina pubblica delle radio (/ascolta/radio): costanti e funzioni pure,
// usate sia dalla pagina server sia dal componente client (nessun import server-only).
import { isSafeAuthDestination } from '@/lib/business/auth-form';
import { strictEncode } from '@/lib/business/social-share';
import type { RadioStation } from '@/lib/contracts/library';

export const PUBLIC_RADIO_PATH = '/ascolta/radio';
/** La vetrina parte dal mercato italiano. */
export const PUBLIC_RADIO_COUNTRY = 'IT';
export const PUBLIC_RADIO_LIMIT = 48;
/** Come la ricerca di /radio: oltre, il nome viene troncato. */
const QUERY_MAX = 80;

/** Dove si ascolta la stazione dentro l'app: la ricerca radio già filtrata sul suo nome. */
export function stationListenPath(name: string): string {
  const query = Array.from(name.trim()).slice(0, QUERY_MAX).join('');
  const destination = query ? `/radio?q=${strictEncode(query)}` : '/radio';
  return isSafeAuthDestination(destination) ? destination : '/radio';
}

/** Registrazione che, completata, riporta alla stazione scelta. */
export function stationSignupHref(name: string): string {
  return `/signup?callbackURL=${encodeURIComponent(stationListenPath(name))}`;
}

/** I generi più presenti nell'elenco (per i filtri), dal più frequente. */
export function topStationTags(stations: readonly RadioStation[], max = 8): string[] {
  const counts = new Map<string, number>();
  for (const station of stations) {
    for (const tag of new Set(station.tags)) counts.set(tag, (counts.get(tag) ?? 0) + 1);
  }
  return [...counts.entries()]
    .filter(([, count]) => count >= 2)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, max)
    .map(([tag]) => tag);
}

/** Filtro locale per testo (nome o genere) e genere scelto. */
export function filterStations(
  stations: readonly RadioStation[],
  text: string,
  tag: string | null,
): RadioStation[] {
  const needle = text.trim().toLowerCase();
  return stations.filter((station) => {
    if (tag && !station.tags.includes(tag)) return false;
    if (!needle) return true;
    return (
      station.name.toLowerCase().includes(needle) ||
      station.tags.some((item) => item.includes(needle))
    );
  });
}
