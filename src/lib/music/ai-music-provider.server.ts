// @polsia:user-owned — motore di «Crea musica con l'AI»: ElevenLabs.
//   • Music (POST /v1/music): canzoni con voce, strumentali, beat, jingle, colonne sonore;
//   • Sound effects (POST /v1/sound-generation): effetti sonori e loop che si ripetono senza stacchi.
// La chiave è ELEVENLABS_API_KEY (la stessa delle trascrizioni). Non logga mai la chiave, la
// descrizione o il testo: solo lo stato della risposta.
import 'server-only';
import {
  AI_MUSIC_GENRES,
  type AiMusicKind,
  type CreateSongRequest,
} from '@/lib/contracts/music-generation';

const API = 'https://api.elevenlabs.io/v1';
const OUTPUT_FORMAT = 'mp3_44100_128';
/** Hard cap on what is read from the provider (a 4-minute 128 kbps MP3 is ~4 MB). */
const MAX_AUDIO_BYTES = 25 * 1024 * 1024;
// Long songs can take a couple of minutes to compose; the route allows 300 s.
const MUSIC_TIMEOUT_MS = 270_000;
const SFX_TIMEOUT_MS = 90_000;

export function aiMusicProviderKey(env: Record<string, string | undefined> = process.env) {
  return env.ELEVENLABS_API_KEY?.trim() || undefined;
}

export type ProviderError = 'not_configured' | 'refused' | 'busy' | 'failed';
export type ProviderResult =
  | { ok: true; audio: Uint8Array; mimeType: string }
  | { ok: false; error: ProviderError };

type ProviderCall = { path: string; body: Record<string, unknown>; timeoutMs: number };

const MUSIC_STYLE: Record<Exclude<AiMusicKind, 'loop' | 'sfx'>, (genre: string) => string> = {
  song: (g) => `A ${g} song with vocals.`,
  instrumental: (g) => `An instrumental ${g} track, no vocals.`,
  beat: (g) =>
    `An instrumental ${g} beat to rap or sing over: strong drums and bass, steady groove, no vocals.`,
  jingle: (g) => `A short, catchy ${g} jingle with a memorable hook.`,
  soundtrack: (g) => `A cinematic ${g} soundtrack cue, no vocals.`,
};

const INSTRUMENTAL: ReadonlySet<AiMusicKind> = new Set(['instrumental', 'beat', 'soundtrack']);

function genrePrompt(genre: string | null | undefined) {
  return AI_MUSIC_GENRES.find((g) => g.id === genre)?.prompt ?? '';
}

/** The provider request for a creation (pure: tested without the network). */
export function providerCall(
  request: CreateSongRequest,
  env: Record<string, string | undefined> = process.env,
): ProviderCall {
  const genre = genrePrompt(request.genre);
  if (request.kind === 'sfx' || request.kind === 'loop') {
    const text =
      request.kind === 'loop'
        ? `Seamless ${genre ? `${genre} ` : ''}music loop. ${request.prompt}`
        : request.prompt;
    return {
      path: '/sound-generation',
      body: {
        text,
        duration_seconds: request.durationSeconds,
        loop: request.kind === 'loop',
        prompt_influence: 0.5,
      },
      timeoutMs: SFX_TIMEOUT_MS,
    };
  }
  const style = MUSIC_STYLE[request.kind](genre).replace(/\s+/g, ' ');
  const lyrics =
    request.kind === 'song' && request.lyrics
      ? `\nUse exactly these lyrics:\n${request.lyrics}`
      : '';
  const model = env.ELEVENLABS_MUSIC_MODEL?.trim();
  return {
    path: '/music',
    body: {
      prompt: `${style} ${request.prompt}${lyrics}`,
      music_length_ms: request.durationSeconds * 1000,
      force_instrumental: INSTRUMENTAL.has(request.kind),
      ...(model ? { model_id: model } : {}),
    },
    timeoutMs: MUSIC_TIMEOUT_MS,
  };
}

async function readCapped(response: Response): Promise<Uint8Array | null> {
  if (!response.body) return null;
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_AUDIO_BYTES) {
      await reader.cancel().catch(() => undefined);
      return null;
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

/** ElevenLabs answers `bad_prompt` (e.g. a real artist's name or copyrighted lyrics) with 4xx. */
async function isPromptRefusal(response: Response) {
  const text = await response.text().catch(() => '');
  return /bad_prompt|bad_composition_plan|copyright|terms of service/i.test(text);
}

export async function generateAiMusic(
  request: CreateSongRequest,
  fetchImpl: typeof fetch = fetch,
): Promise<ProviderResult> {
  const key = aiMusicProviderKey();
  if (!key) return { ok: false, error: 'not_configured' };
  const call = providerCall(request);
  let response: Response;
  try {
    response = await fetchImpl(`${API}${call.path}?output_format=${OUTPUT_FORMAT}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'xi-api-key': key, accept: 'audio/mpeg' },
      body: JSON.stringify(call.body),
      signal: AbortSignal.timeout(call.timeoutMs),
      cache: 'no-store',
    });
  } catch (error) {
    // biome-ignore lint/suspicious/noConsole: server log of the failure kind only.
    console.error('ai-music: request failed', {
      kind: error instanceof Error ? error.name : 'unknown',
    });
    return { ok: false, error: 'failed' };
  }
  if (!response.ok) {
    // biome-ignore lint/suspicious/noConsole: server log of the status only (no body, no key).
    console.error('ai-music: provider status', { status: response.status, path: call.path });
    if (response.status === 401 || response.status === 403) {
      return { ok: false, error: 'not_configured' };
    }
    if (response.status === 429 || response.status === 503) return { ok: false, error: 'busy' };
    if (response.status === 400 || response.status === 422) {
      return { ok: false, error: (await isPromptRefusal(response)) ? 'refused' : 'failed' };
    }
    return { ok: false, error: 'failed' };
  }
  const audio = await readCapped(response).catch(() => null);
  if (!audio || audio.byteLength < 1_000) return { ok: false, error: 'failed' };
  return { ok: true, audio, mimeType: 'audio/mpeg' };
}
