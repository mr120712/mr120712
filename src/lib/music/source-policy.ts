// @polsia:user-owned

export type SearchOutcome =
  | 'idle'
  | 'results'
  | 'no_results'
  | 'partial'
  | 'unavailable'
  | 'inactive';

export type MusicSourceId = 'youtube';

export const YOUTUBE_PREREQUISITE =
  'Configurare YOUTUBE_DATA_API_KEY nei segreti server-side, con un progetto dedicato, YouTube Data API v3 abilitata e quota disponibile. La chiave resta sul server.';

export function sourceStatus(input: {
  id: MusicSourceId;
  active: boolean;
  outcome?: SearchOutcome;
  unavailableReason?: 'not_configured' | 'quota_exceeded' | 'api_error';
  youtubeConfigured?: boolean;
}) {
  const configured = Boolean(input.youtubeConfigured);
  return {
    id: 'youtube' as const,
    label: 'YouTube',
    active: configured,
    searchOutcome: input.outcome ?? (configured ? 'idle' : 'inactive'),
    ...(input.unavailableReason ? { unavailableReason: input.unavailableReason } : {}),
    summary: configured
      ? 'La chiave server-side è presente; la disponibilità effettiva dipende dalla risposta della YouTube Data API.'
      : 'Ricerca YouTube inattiva: manca la chiave server-side richiesta.',
    prerequisite: YOUTUBE_PREREQUISITE,
  };
}

export function withSourceSearchOutcomes(
  outcomes: Partial<Record<MusicSourceId, SearchOutcome>>,
  input: { youtubeConfigured: boolean },
) {
  return [
    sourceStatus({
      id: 'youtube',
      active: input.youtubeConfigured,
      outcome: outcomes.youtube,
      youtubeConfigured: input.youtubeConfigured,
    }),
  ];
}
