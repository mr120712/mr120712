// Classifica «Brani più ascoltati» dei brani in evidenza: ordine, parità, doppioni ed etichette.
import { describe, expect, it } from 'vitest';
import type { HomeTrack } from '@/lib/contracts/home-tracks';
import { playsLabel, rankFeaturedTracks } from '@/lib/music/featured-chart';

const track = (id: string): HomeTrack => ({
  id,
  title: id,
  artist: null,
  streamUrl: `/api/music/home-tracks/stream?p=${id}`,
  durationSeconds: 0,
  artworkUrl: null,
});

describe('rankFeaturedTracks', () => {
  it('più ascolti prima; a parità resta l’ordine dell’elenco; ogni brano una volta', () => {
    const sections = [
      { id: '', title: 'In evidenza', items: [track('a'), track('b')] },
      { id: 'Rock', title: 'Rock', items: [track('c'), track('a'), track('d')] },
    ];
    const ranked = rankFeaturedTracks(sections, { d: 9, b: 2, c: 2 });
    expect(ranked.map((entry) => [entry.rank, entry.track.id, entry.plays])).toEqual([
      [1, 'd', 9],
      [2, 'b', 2],
      [3, 'c', 2],
      [4, 'a', 0],
    ]);
  });

  it('valori strani dal server non rompono l’ordine', () => {
    const ranked = rankFeaturedTracks([{ id: '', title: 'x', items: [track('a'), track('b')] }], {
      a: -3,
    });
    expect(ranked.map((entry) => entry.track.id)).toEqual(['a', 'b']);
    expect(ranked[0]?.plays).toBe(0);
  });
});

describe('playsLabel', () => {
  it('singolare, plurale e nessun testo senza ascolti', () => {
    expect(playsLabel(0)).toBeNull();
    expect(playsLabel(1)).toBe('1 ascolto');
    expect(playsLabel(12)).toBe('12 ascolti');
  });
});
