// @polsia:user-owned — ordine della classifica «Brani più ascoltati» (puro, usato dalla Home e dai
// test): tutti i brani in evidenza una volta sola, i più ascoltati prima; a parità di ascolti resta
// l'ordine dell'elenco del server (sezioni come in Home, brani più recenti prima).
import type { HomeTrack, HomeTrackSection } from '@/lib/contracts/home-tracks';

export type RankedHomeTrack = { track: HomeTrack; plays: number; rank: number };

export function rankFeaturedTracks(
  sections: readonly HomeTrackSection[],
  plays: Readonly<Record<string, number>>,
): RankedHomeTrack[] {
  const seen = new Set<string>();
  const tracks: HomeTrack[] = [];
  for (const section of sections) {
    for (const track of section.items) {
      if (seen.has(track.id)) continue;
      seen.add(track.id);
      tracks.push(track);
    }
  }
  return tracks
    .map((track, index) => ({ track, index, plays: Math.max(0, plays[track.id] ?? 0) }))
    .sort((a, b) => b.plays - a.plays || a.index - b.index)
    .map(({ track, plays: count }, position) => ({ track, plays: count, rank: position + 1 }));
}

/** «1 ascolto», «12 ascolti»; niente testo senza ascolti. */
export function playsLabel(plays: number): string | null {
  if (plays <= 0) return null;
  return plays === 1 ? '1 ascolto' : `${plays} ascolti`;
}
