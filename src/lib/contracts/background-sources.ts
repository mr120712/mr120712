// @polsia:user-owned — contratto di GET /api/music/background-sources: le fonti in più di «Ascolta
// in background» oltre ad Audius e Jamendo, cioè i brani in evidenza del catalogo Solco (diritti
// dichiarati) e i brani di audio.com. Ogni fonte ha il suo stato, così una fonte ferma non nasconde
// l'altra; il client tiene solo le corrispondenze sicure e, per audio.com, solo le licenze che
// permettono la riproduzione in Solco.
import { z } from 'zod';
import { AudioComSourceStatusSchema, AudioComTrackSchema } from '@/lib/contracts/audiocom';
import { HomeTrackResultSchema } from '@/lib/contracts/home-tracks';
import { UnifiedSourceStatusSchema } from '@/lib/contracts/unified-search';

export const BackgroundSourcesResponseSchema = z.object({
  featured: z.object({
    status: UnifiedSourceStatusSchema,
    tracks: z.array(HomeTrackResultSchema),
  }),
  audiocom: z.object({
    status: AudioComSourceStatusSchema,
    tracks: z.array(AudioComTrackSchema),
  }),
});
export type BackgroundSourcesResponse = z.infer<typeof BackgroundSourcesResponseSchema>;
