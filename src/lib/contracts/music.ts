// @polsia:user-owned
import { z } from 'zod';
import {
  normalizePlaylistDescription,
  PLAYLIST_DESCRIPTION_MAX_LENGTH,
  PLAYLIST_DESCRIPTION_RAW_MAX_LENGTH,
  SHARE_ID_PATTERN,
} from '@/lib/music/playlist-share';

const videoId = z.string().regex(/^[A-Za-z0-9_-]{11}$/);
const safeDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Inserisci una data valida.')
  .refine((value) => {
    const parsed = new Date(`${value}T00:00:00.000Z`);
    return !Number.isNaN(parsed.valueOf()) && parsed.toISOString().slice(0, 10) === value;
  }, 'Inserisci una data valida.');

const httpsUrl = z
  .string()
  .url()
  .refine((value) => {
    try {
      return new URL(value).protocol === 'https:';
    } catch {
      return false;
    }
  }, 'Il link deve usare HTTPS.');

export const YouTubeVideoSearchResultSchema = z.object({
  provider: z.literal('youtube'),
  videoId,
  title: z.string().min(1),
  channelTitle: z.string().min(1),
  channelId: z.string().min(1).nullable(),
  description: z.string().nullable(),
  publishedAt: z.string().datetime({ offset: true }).nullable(),
  thumbnailUrl: httpsUrl.nullable(),
});

export const YouTubeChartResponseSchema = z.object({
  outcome: z.enum(['results', 'no_results', 'unavailable']),
  regionCode: z.string().regex(/^[A-Z]{2}$/),
  videos: z.array(
    YouTubeVideoSearchResultSchema.extend({
      durationSeconds: z.number().int().positive().nullable(),
    }),
  ),
});
export type YouTubeChartResponse = z.infer<typeof YouTubeChartResponseSchema>;

export const MusicSearchSourceSchema = z.object({
  id: z.literal('youtube'),
  label: z.string().min(1),
  active: z.boolean(),
  searchOutcome: z.enum(['idle', 'results', 'no_results', 'partial', 'unavailable', 'inactive']),
  unavailableReason: z.enum(['not_configured', 'quota_exceeded', 'api_error']).optional(),
  blockers: z.array(z.enum(['credential_missing'])).optional(),
  retryAfterSeconds: z.number().int().positive().optional(),
  summary: z.string().min(1),
  prerequisite: z.string().min(1),
});

export const MusicSourceStatusListSchema = z.object({
  sources: z.array(MusicSearchSourceSchema).length(1),
});

export const MusicSearchResponseSchema = z.object({
  source: z.literal('youtube'),
  outcome: z.enum(['results', 'no_results', 'partial', 'unavailable', 'inactive']),
  videos: z.array(YouTubeVideoSearchResultSchema),
  sourceStatus: MusicSearchSourceSchema,
});

export const YouTubeVideoEligibilitySchema = z.object({
  videoId,
  eligibility: z.enum(['playable', 'made_for_kids', 'unknown', 'unavailable']),
  message: z.string().min(1),
  video: YouTubeVideoSearchResultSchema.optional(),
});

/** Esito di una verifica di riproduzione (GET …/playback): mai un ascolto contato. */
export const PlaybackCheckSchema = z.discriminatedUnion('allowed', [
  z.object({ allowed: z.literal(true) }),
  z.object({ allowed: z.literal(false), reason: z.string().min(1) }),
]);

export const MusicCollectionKindSchema = z.enum(['favorites', 'playlist']);
export const MusicCollectionItemSchema = z.object({
  id: z.string().min(1),
  // 'song': imported from a track list (artist + title), found on YouTube when played.
  // 'audius': solo voci salvate in passato, elencate ma non più riproducibili né aggiungibili.
  source: z.enum(['audius', 'youtube', 'song']),
  sourceId: z.string().min(1),
  title: z.string().min(1).nullable(),
  creatorName: z.string().min(1).nullable(),
  artworkUrl: httpsUrl.nullable(),
  sourceUrl: httpsUrl.nullable(),
  artistUrl: httpsUrl.nullable(),
  durationSeconds: z.number().int().nonnegative().nullable(),
  createdAt: z.string().datetime(),
  expiresAt: z.string().datetime().nullable(),
});

export const MusicCollectionSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  kind: MusicCollectionKindSchema,
  folderId: z.string().min(1).nullable().optional(),
  /** Link pubblico /playlist/<shareId> (solo playlist condivise; null = privata). */
  shareId: z.string().regex(SHARE_ID_PATTERN).nullable().optional(),
  sharedAt: z.string().datetime().nullable().optional(),
  /**
   * Descrizione scritta dal proprietario (solo playlist; null = nessuna). Facoltativa: le risposte
   * dei server precedenti non la contengono.
   */
  description: z.string().min(1).nullable().optional(),
  createdAt: z.string().datetime(),
  items: z.array(MusicCollectionItemSchema),
});

export const PLAYLIST_DESCRIPTION_TOO_LONG = `La descrizione può avere al massimo ${PLAYLIST_DESCRIPTION_MAX_LENGTH} caratteri.`;

/**
 * Descrizione inviata dal proprietario: testo grezzo (limitato) oppure null per toglierla. La
 * trasformazione la ripulisce come la salva il server (normalizePlaylistDescription): un testo
 * vuoto o fatto solo di spazi diventa null. Il limite di 300 vale sul testo ripulito.
 */
export const PlaylistDescriptionInputSchema = z
  .union([
    z.string().max(PLAYLIST_DESCRIPTION_RAW_MAX_LENGTH, PLAYLIST_DESCRIPTION_TOO_LONG),
    z.null(),
  ])
  .transform((value) => normalizePlaylistDescription(value))
  .refine(
    (value) => value === null || value.length <= PLAYLIST_DESCRIPTION_MAX_LENGTH,
    PLAYLIST_DESCRIPTION_TOO_LONG,
  );

export const MusicCollectionsSchema = z.object({ collections: z.array(MusicCollectionSchema) });

export const CollectionMutationSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('create_playlist'), name: z.string().trim().min(1).max(50) }),
  z.object({
    action: z.literal('favorite'),
    source: z.literal('youtube'),
    sourceId: z.string().min(1),
  }),
  z.object({
    action: z.literal('add'),
    collectionId: z.string().min(1),
    source: z.literal('youtube'),
    sourceId: z.string().min(1),
  }),
  z.object({
    action: z.literal('remove_item'),
    collectionId: z.string().min(1),
    itemId: z.string().min(1),
  }),
  z.object({ action: z.literal('delete_playlist'), collectionId: z.string().min(1) }),
  // Link pubblico di una playlist (mai dei Preferiti): share è idempotente, unshare lo invalida.
  z.object({ action: z.literal('share'), collectionId: z.string().min(1) }),
  z.object({ action: z.literal('unshare'), collectionId: z.string().min(1) }),
  // Descrizione di una playlist (mai dei Preferiti): null o testo vuoto la tolgono.
  z.object({
    action: z.literal('update_playlist'),
    collectionId: z.string().min(1),
    description: PlaylistDescriptionInputSchema,
  }),
]);

export const CollectionMutationResponseSchema = z.object({
  collections: z.array(MusicCollectionSchema),
  message: z.string().optional(),
});

export const CollectionShareResponseSchema = z.object({
  shareId: z.string().regex(SHARE_ID_PATTERN),
  url: z.string().url(),
  collections: z.array(MusicCollectionSchema),
});

export const ListeningEntrySchema = z.object({
  id: z.string(),
  albumId: z.string(),
  catalogProvider: z.string().max(40),
  albumName: z.string().min(1),
  artistName: z.string().min(1),
  artworkUrl: httpsUrl.nullable(),
  releaseDate: z.string().nullable(),
  genre: z.string().nullable(),
  trackCount: z.number().int().nonnegative().nullable(),
  rating: z.number().min(1).max(5).multipleOf(0.5),
  note: z.string().min(1).max(2000),
  listenedOn: safeDate,
  context: z.string().max(80).nullable(),
  createdAt: z.string().datetime(),
});

export const ListeningEntryListSchema = z.object({ entries: z.array(ListeningEntrySchema) });
export const ListeningUsageSchema = z.object({
  used: z.number().int().nonnegative(),
  limit: z.number().int().positive(),
  remaining: z.number().int().nonnegative(),
  month: z.string().min(1),
});
export const ListeningUsageResponseSchema = z.object({ usage: ListeningUsageSchema });

const listeningFields = {
  albumId: z.string().trim().min(1).max(128),
  catalogProvider: z.string().trim().min(1).max(40),
  albumName: z.string().trim().min(1, 'Titolo richiesto.').max(200),
  artistName: z.string().trim().min(1, 'Artista richiesto.').max(160),
  artworkUrl: httpsUrl.nullable(),
  releaseDate: z.string().nullable(),
  genre: z.string().nullable(),
  trackCount: z.number().int().nonnegative().nullable(),
  rating: z.number().min(1).max(5).multipleOf(0.5, 'Il voto cresce di mezza stella.'),
  note: z.string().trim().min(1, 'Aggiungi una nota.').max(2000),
  listenedOn: safeDate,
  context: z.union([z.string().trim().max(80), z.null()]).optional(),
};

export const CreateListeningEntrySchema = z.object(listeningFields);
export const UpdateListeningEntrySchema = z
  .object({
    rating: listeningFields.rating.optional(),
    note: listeningFields.note.optional(),
    listenedOn: listeningFields.listenedOn.optional(),
    context: listeningFields.context,
  })
  .refine((value) => Object.keys(value).length > 0, 'Indica almeno un campo da modificare.');
export const ListeningEntryResponseSchema = z.object({ entry: ListeningEntrySchema });
export const CreatedListeningEntryResponseSchema = z.object({
  entry: ListeningEntrySchema,
  usage: ListeningUsageSchema,
});

export type YouTubeVideoSearchResult = z.infer<typeof YouTubeVideoSearchResultSchema>;
export type MusicSearchSource = z.infer<typeof MusicSearchSourceSchema>;
export type MusicSearchResponse = z.infer<typeof MusicSearchResponseSchema>;
export type MusicCollectionItem = z.infer<typeof MusicCollectionItemSchema>;
export type MusicCollection = z.infer<typeof MusicCollectionSchema>;
export type MusicCollections = z.infer<typeof MusicCollectionsSchema>;
export type CollectionShareResponse = z.infer<typeof CollectionShareResponseSchema>;
export type CollectionMutation = z.input<typeof CollectionMutationSchema>;
export type YouTubeVideoEligibility = z.infer<typeof YouTubeVideoEligibilitySchema>;
export type ListeningEntry = z.infer<typeof ListeningEntrySchema>;
export type ListeningUsage = z.infer<typeof ListeningUsageSchema>;
export type CreateListeningEntry = z.infer<typeof CreateListeningEntrySchema>;
export type UpdateListeningEntry = z.infer<typeof UpdateListeningEntrySchema>;
