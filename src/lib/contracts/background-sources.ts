// @polsia:user-owned — contratto di GET /api/music/background-sources: la fonte in più di «Ascolta
// in background» oltre ad Audius e Jamendo, cioè i brani in evidenza del catalogo Solco (diritti
// dichiarati), con il suo stato; il client tiene solo le corrispondenze sicure.
import { z } from 'zod';
import { HomeTrackResultSchema } from '@/lib/contracts/home-tracks';
import { UnifiedSourceStatusSchema } from '@/lib/contracts/unified-search';

export const BackgroundSourcesResponseSchema = z.object({
  featured: z.object({
    status: UnifiedSourceStatusSchema,
    tracks: z.array(HomeTrackResultSchema),
  }),
});
export type BackgroundSourcesResponse = z.infer<typeof BackgroundSourcesResponseSchema>;
