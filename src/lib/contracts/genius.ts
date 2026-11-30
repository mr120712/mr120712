// @polsia:user-owned
import { z } from 'zod';

export const GeniusSearchQuery = z
  .object({
    title: z.string().trim().min(1).max(400),
    artist: z.string().trim().min(1).max(400),
  })
  .strict();

export const GeniusSearchResponse = z
  .object({
    matches: z.array(GeniusSearchQuery.extend({ url: z.string().url() }).strict()).max(3),
  })
  .strict();
