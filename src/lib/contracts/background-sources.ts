// @polsia:user-owned — contratto di GET /api/music/background-sources: la prima fonte di «Ascolta
// in background» (poi Jamendo), cioè i brani in evidenza del catalogo Solco (diritti dichiarati),
// con il suo stato; il client tiene solo le corrispondenze sicure.
import { z } from 'zod';
import { HomeTrackResultSchema } from '@/lib/contracts/home-tracks';
import { UnifiedSourceStatusSchema } from '@/lib/contracts/unified-search';

export const BackgroundSourcesResponseSchema = z.object({
  featured: z.object({
    status: UnifiedSourceStatusSchema,
    tracks: z.array(HomeTrackResultSchema),
    /**
     * Lo store dei brani in evidenza è configurato: con questo (o con Jamendo) il pulsante
     * «Ascolta in background» si mostra. Diverso da `status`, che può essere 'unavailable' anche
     * per un ritardo passeggero.
     */
    configured: z.boolean(),
  }),
});
export type BackgroundSourcesResponse = z.infer<typeof BackgroundSourcesResponseSchema>;
