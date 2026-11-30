// @polsia:user-owned
// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { collectionDownloadPlan } from '@/components/custom/music/offline-download';
import type { MusicCollectionItem } from '@/lib/contracts/music';
import { OFFLINE_INELIGIBLE_REASONS } from '@/lib/music/offline-eligibility';
import { REMOVED_SOURCE_MESSAGE } from '@/lib/music/player-messages';

function item(
  over: Partial<MusicCollectionItem> & Pick<MusicCollectionItem, 'id' | 'source'>,
): MusicCollectionItem {
  return {
    sourceId: over.id,
    title: null,
    creatorName: null,
    artworkUrl: null,
    sourceUrl: null,
    artistUrl: null,
    durationSeconds: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    expiresAt: null,
    ...over,
  };
}

describe('collectionDownloadPlan', () => {
  it('nessun elemento di una raccolta è scaricabile: ognuno resta online con la sua nota', () => {
    const plan = collectionDownloadPlan([
      // Voce salvata in passato da una fonte rimossa: resta in elenco, non si scarica.
      item({
        id: 'au',
        source: 'audius',
        sourceId: 'track-1',
        title: 'Open Track',
        creatorName: 'Indie',
      }),
      item({ id: 'yt', source: 'youtube', title: 'Video', creatorName: 'Ch' }),
      item({ id: 'sp', source: 'song', title: 'Blinding Lights', creatorName: 'The Weeknd' }),
      item({ id: 'nocreator', source: 'song', title: 'Sconosciuto', creatorName: null }),
    ]);
    expect(plan.downloadable).toEqual([]);
    expect(plan.onlineOnly.map((o) => o.id)).toEqual(['au', 'yt', 'sp', 'nocreator']);
    const reason = (id: string) => plan.onlineOnly.find((o) => o.id === id)?.reason;
    expect(reason('au')).toBe(REMOVED_SOURCE_MESSAGE);
    expect(reason('yt')).toBe(OFFLINE_INELIGIBLE_REASONS.youtube);
    expect(reason('sp')).toBe(OFFLINE_INELIGIBLE_REASONS.song);
    expect(reason('nocreator')).toBe(OFFLINE_INELIGIBLE_REASONS.song);
  });
});
