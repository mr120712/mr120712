// @polsia:user-owned
import { describe, expect, it } from 'vitest';
import {
  sourceStatus,
  withSourceSearchOutcomes,
  YOUTUBE_PREREQUISITE,
} from '@/lib/music/source-policy';

describe('stato delle fonti musicali Solco', () => {
  it('distingue una chiave YouTube assente da quota e errore reale', () => {
    const missing = sourceStatus({
      id: 'youtube',
      active: false,
      unavailableReason: 'not_configured',
      youtubeConfigured: false,
    });
    const quota = sourceStatus({
      id: 'youtube',
      active: true,
      outcome: 'unavailable',
      unavailableReason: 'quota_exceeded',
      youtubeConfigured: true,
    });
    const apiError = sourceStatus({
      id: 'youtube',
      active: true,
      outcome: 'unavailable',
      unavailableReason: 'api_error',
      youtubeConfigured: true,
    });

    expect(missing).toMatchObject({
      active: false,
      searchOutcome: 'inactive',
      unavailableReason: 'not_configured',
    });
    expect(missing.prerequisite).toContain('YOUTUBE_DATA_API_KEY');
    expect(quota).toMatchObject({
      searchOutcome: 'unavailable',
      unavailableReason: 'quota_exceeded',
    });
    expect(apiError).toMatchObject({
      searchOutcome: 'unavailable',
      unavailableReason: 'api_error',
    });
    expect(JSON.stringify([missing, quota, apiError])).not.toContain('test-key');
  });

  it('espone solo YouTube', () => {
    const statuses = withSourceSearchOutcomes(
      { youtube: 'no_results' },
      { youtubeConfigured: true },
    );
    expect(statuses.map((item) => item.id)).toEqual(['youtube']);
    expect(statuses[0]).toMatchObject({
      label: 'YouTube',
      active: true,
      searchOutcome: 'no_results',
    });
    expect(YOUTUBE_PREREQUISITE).toContain('YOUTUBE_DATA_API_KEY');
  });
});
