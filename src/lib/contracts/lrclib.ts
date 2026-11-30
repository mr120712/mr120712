// @polsia:user-owned
import { z } from 'zod';

const metadata = z.string().trim().min(1).max(400);
const duration = z.number().finite().positive().max(86400);

export const LrcLibCandidateQuery = z.object({ title: metadata, artist: metadata }).strict();

export const LrcLibQuery = z
  .object({
    title: metadata,
    artist: metadata,
    album: metadata,
    duration: duration.int(),
  })
  .strict();

export const LrcLibMatch = LrcLibQuery.extend({
  duration,
  lrc: z.string().min(1).max(65536),
}).strict();

export const LrcLibResponse = z.object({ match: LrcLibMatch.nullable() }).strict();
