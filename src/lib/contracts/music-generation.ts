// @polsia:user-owned — contratto di «Crea musica con l'AI»: tipi di creazione, generi, durate e
// forme di richiesta/risposta condivise dalla route e dalla pagina.
import { z } from 'zod';

export const AI_MUSIC_KINDS = [
  'song',
  'instrumental',
  'beat',
  'jingle',
  'soundtrack',
  'loop',
  'sfx',
] as const;
export type AiMusicKind = (typeof AI_MUSIC_KINDS)[number];

export type AiMusicKindInfo = {
  label: string;
  description: string;
  minSeconds: number;
  maxSeconds: number;
  defaultSeconds: number;
  /** Lyrics can be written only for songs with vocals. */
  lyrics: boolean;
  /** Genres make sense for music, not for sound effects. */
  genres: boolean;
  placeholder: string;
};

export const AI_MUSIC_KIND_INFO: Record<AiMusicKind, AiMusicKindInfo> = {
  song: {
    label: 'Canzone con voce',
    description: 'Un brano cantato, con il tuo testo o con un testo scritto dall’AI.',
    minSeconds: 30,
    maxSeconds: 240,
    defaultSeconds: 120,
    lyrics: true,
    genres: true,
    placeholder: 'Una ballata estiva su un viaggio in treno lungo la costa, voce femminile calda.',
  },
  instrumental: {
    label: 'Strumentale',
    description: 'Musica senza voce: per studiare, rilassarti o fare da sottofondo.',
    minSeconds: 15,
    maxSeconds: 240,
    defaultSeconds: 90,
    lyrics: false,
    genres: true,
    placeholder: 'Piano morbido e archi leggeri, come una passeggiata serale dopo la pioggia.',
  },
  beat: {
    label: 'Base / beat',
    description: 'Una base ritmica su cui rappare o cantare.',
    minSeconds: 15,
    maxSeconds: 180,
    defaultSeconds: 60,
    lyrics: false,
    genres: true,
    placeholder: 'Beat scuro a 140 BPM con 808 profondi e hi-hat veloci.',
  },
  jingle: {
    label: 'Jingle',
    description: 'Un motivo breve e orecchiabile per video, podcast o pubblicità.',
    minSeconds: 5,
    maxSeconds: 60,
    defaultSeconds: 20,
    lyrics: false,
    genres: true,
    placeholder: 'Jingle allegro per l’apertura di un podcast di cucina.',
  },
  soundtrack: {
    label: 'Colonna sonora',
    description: 'Musica da film, videogiochi o trailer.',
    minSeconds: 15,
    maxSeconds: 240,
    defaultSeconds: 90,
    lyrics: false,
    genres: true,
    placeholder: 'Tema epico per un trailer fantasy: cori, percussioni e ottoni che crescono.',
  },
  loop: {
    label: 'Loop',
    description: 'Un frammento musicale che si ripete senza stacchi.',
    minSeconds: 2,
    maxSeconds: 30,
    defaultSeconds: 10,
    lyrics: false,
    genres: true,
    placeholder: 'Loop di chitarra funky a 110 BPM.',
  },
  sfx: {
    label: 'Effetto sonoro',
    description: 'Suoni e atmosfere: pioggia, applausi, porte, ambienti.',
    minSeconds: 1,
    maxSeconds: 30,
    defaultSeconds: 5,
    lyrics: false,
    genres: false,
    placeholder: 'Pioggia leggera su un tetto di lamiera, con tuoni lontani.',
  },
};

/** Genres offered as shortcuts: `prompt` is what the model reads, `label` what the page shows. */
export const AI_MUSIC_GENRES = [
  { id: 'pop', label: 'Pop', prompt: 'pop' },
  { id: 'rock', label: 'Rock', prompt: 'rock' },
  { id: 'indie', label: 'Indie', prompt: 'indie' },
  { id: 'cantautorato', label: 'Cantautorato italiano', prompt: 'Italian singer-songwriter' },
  { id: 'hip-hop', label: 'Hip hop', prompt: 'hip hop' },
  { id: 'trap', label: 'Trap', prompt: 'trap' },
  { id: 'rnb', label: 'R&B', prompt: 'R&B' },
  { id: 'soul', label: 'Soul', prompt: 'soul' },
  { id: 'funk', label: 'Funk', prompt: 'funk' },
  { id: 'disco', label: 'Disco', prompt: 'disco' },
  { id: 'jazz', label: 'Jazz', prompt: 'jazz' },
  { id: 'blues', label: 'Blues', prompt: 'blues' },
  { id: 'classica', label: 'Classica', prompt: 'classical' },
  { id: 'orchestrale', label: 'Orchestrale', prompt: 'orchestral' },
  { id: 'opera', label: 'Lirica', prompt: 'operatic' },
  { id: 'elettronica', label: 'Elettronica', prompt: 'electronic' },
  { id: 'house', label: 'House', prompt: 'house' },
  { id: 'techno', label: 'Techno', prompt: 'techno' },
  { id: 'trance', label: 'Trance', prompt: 'trance' },
  { id: 'dnb', label: 'Drum and bass', prompt: 'drum and bass' },
  { id: 'dubstep', label: 'Dubstep', prompt: 'dubstep' },
  { id: 'ambient', label: 'Ambient', prompt: 'ambient' },
  { id: 'lofi', label: 'Lo-fi', prompt: 'lo-fi' },
  { id: 'synthwave', label: 'Synthwave', prompt: 'synthwave' },
  { id: 'metal', label: 'Metal', prompt: 'metal' },
  { id: 'punk', label: 'Punk', prompt: 'punk' },
  { id: 'country', label: 'Country', prompt: 'country' },
  { id: 'folk', label: 'Folk', prompt: 'folk' },
  { id: 'reggae', label: 'Reggae', prompt: 'reggae' },
  { id: 'reggaeton', label: 'Reggaeton', prompt: 'reggaeton' },
  { id: 'latin', label: 'Latino', prompt: 'latin' },
  { id: 'bossa-nova', label: 'Bossa nova', prompt: 'bossa nova' },
  { id: 'tango', label: 'Tango', prompt: 'tango' },
  { id: 'flamenco', label: 'Flamenco', prompt: 'flamenco' },
  { id: 'afrobeat', label: 'Afrobeat', prompt: 'afrobeat' },
  { id: 'k-pop', label: 'K-pop', prompt: 'K-pop' },
  { id: 'gospel', label: 'Gospel', prompt: 'gospel' },
  { id: 'world', label: 'World / tradizionale', prompt: 'traditional world music' },
  { id: 'chiptune', label: 'Videogame / chiptune', prompt: 'chiptune video game' },
  { id: 'cinematic', label: 'Cinematica', prompt: 'cinematic' },
  { id: 'bambini', label: 'Per bambini', prompt: 'playful children’s' },
] as const;
export type AiMusicGenreId = (typeof AI_MUSIC_GENRES)[number]['id'];
const GENRE_IDS = AI_MUSIC_GENRES.map((g) => g.id) as [AiMusicGenreId, ...AiMusicGenreId[]];

export const AI_MUSIC_PROMPT_MAX = 1_000;
export const AI_MUSIC_LYRICS_MAX = 3_000;

export const createSongRequestSchema = z
  .object({
    kind: z.enum(AI_MUSIC_KINDS),
    genre: z.enum(GENRE_IDS).nullable().optional(),
    prompt: z
      .string()
      .trim()
      .min(10, 'Descrivi cosa vuoi creare (almeno 10 caratteri).')
      .max(AI_MUSIC_PROMPT_MAX, `Massimo ${AI_MUSIC_PROMPT_MAX} caratteri.`),
    lyrics: z
      .string()
      .trim()
      .max(AI_MUSIC_LYRICS_MAX, `Testo: massimo ${AI_MUSIC_LYRICS_MAX} caratteri.`)
      .optional(),
    durationSeconds: z.number().int(),
  })
  .superRefine((value, ctx) => {
    const info = AI_MUSIC_KIND_INFO[value.kind];
    if (value.durationSeconds < info.minSeconds || value.durationSeconds > info.maxSeconds) {
      ctx.addIssue({
        code: 'custom',
        path: ['durationSeconds'],
        message: `Durata tra ${info.minSeconds} e ${info.maxSeconds} secondi.`,
      });
    }
    if (value.lyrics && !info.lyrics) {
      ctx.addIssue({
        code: 'custom',
        path: ['lyrics'],
        message: 'Il testo si può scrivere solo per una canzone con voce.',
      });
    }
  });
export type CreateSongRequest = z.infer<typeof createSongRequestSchema>;

export const AiMusicCreationSchema = z.object({
  id: z.string(),
  kind: z.enum(AI_MUSIC_KINDS),
  genre: z.string().nullable(),
  title: z.string(),
  prompt: z.string(),
  durationSeconds: z.number(),
  createdAt: z.string(),
  audioUrl: z.string(),
});
export type AiMusicCreation = z.infer<typeof AiMusicCreationSchema>;

export const AiMusicQuotaSchema = z.object({
  used: z.number(),
  limit: z.number(),
  planName: z.string(),
});

export const AiMusicLibrarySchema = z.object({
  enabled: z.boolean(),
  quota: AiMusicQuotaSchema,
  items: z.array(AiMusicCreationSchema),
});
export type AiMusicLibrary = z.infer<typeof AiMusicLibrarySchema>;

export const CreateSongResponseSchema = z.object({
  item: AiMusicCreationSchema,
  quota: AiMusicQuotaSchema,
});

/** A short title from the request, shown in the library. */
export function creationTitle(kind: AiMusicKind, genre: string | null | undefined, prompt: string) {
  const genreLabel = AI_MUSIC_GENRES.find((g) => g.id === genre)?.label;
  const head = `${AI_MUSIC_KIND_INFO[kind].label}${genreLabel ? ` · ${genreLabel}` : ''}`;
  const words = prompt.replace(/\s+/g, ' ').trim();
  const short = words.length > 48 ? `${words.slice(0, 47).trimEnd()}…` : words;
  return `${head} — ${short}`;
}
