// @polsia:user-owned — automazione AI: pubblica su YouTube i video caricati in Google Cloud Storage.
// Eseguito da GitHub Actions (.github/workflows/youtube-publish.yml) con
// `node scripts/youtube/publish.ts` su Node 24 (type stripping: solo TypeScript cancellabile).
//
// Ogni giro:
//   1. elenca gs://<GCS_BUCKET>/youtube/da-pubblicare/ (video: mp4, mov, m4v, webm, mkv, avi);
//      un file di testo con lo STESSO nome (es. «Concerto.txt» per «Concerto.mp4») è la nota per l'AI;
//   2. Claude scrive titolo, descrizione e tag in italiano (output JSON validato);
//   3. carica il video sul canale YouTube (upload «resumable» in streaming da Google Cloud, nessuna
//      copia su disco) come PUBBLICO;
//   4. scrive youtube/pubblicati/<nome>.json (id, link, testi) e sposta lì il video e la nota.
// Un video con già il suo .json in youtube/pubblicati/ non viene ricaricato (solo spostato).
//
// Variabili (secret del repository GitHub, mai nel codice):
//   GCS_BUCKET, GCS_SERVICE_ACCOUNT_JSON                    → Google Cloud Storage (come il sito)
//   YOUTUBE_CLIENT_ID, YOUTUBE_CLIENT_SECRET, YOUTUBE_REFRESH_TOKEN → il tuo canale (scripts/youtube/authorize.ts)
//   ANTHROPIC_API_KEY                                       → Claude (titolo, descrizione, tag)
//   YOUTUBE_PRIVACY (facoltativa: public | unlisted | private; predefinita public)
import { createSign } from 'node:crypto';
import { appendFile } from 'node:fs/promises';
import { realpathSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import { z } from 'zod/v4';

type Env = Record<string, string | undefined>;
type FetchLike = typeof fetch;

export const INBOX = 'youtube/da-pubblicare/';
export const DONE = 'youtube/pubblicati/';
export const VIDEO_EXTENSIONS = ['mp4', 'mov', 'm4v', 'webm', 'mkv', 'avi'];
/** Limiti di YouTube (titolo 100 caratteri, descrizione 5000 byte, tag 500 caratteri in tutto). */
export const TITLE_MAX = 100;
export const DESCRIPTION_MAX_BYTES = 5000;
export const TAGS_MAX_CHARS = 500;
/** Massimo di video per giro: l'upload API costa 1600 unità e la quota base è 10 000 al giorno. */
export const MAX_PER_RUN = 3;

// ── Nomi e metadati (funzioni pure, testate) ─────────────────────────────────────────────────────

const extOf = (name: string) => name.slice(name.lastIndexOf('.') + 1).toLowerCase();
const stemOf = (name: string) => {
  const base = name.slice(name.lastIndexOf('/') + 1);
  const dot = base.lastIndexOf('.');
  return dot > 0 ? base.slice(0, dot) : base;
};

export type InboxItem = { video: string; size: number; note: string | null; contentType: string };

const CONTENT_TYPES: Record<string, string> = {
  mp4: 'video/mp4',
  m4v: 'video/mp4',
  mov: 'video/quicktime',
  webm: 'video/webm',
  mkv: 'video/x-matroska',
  avi: 'video/x-msvideo',
};

/** I video da pubblicare (solo nella cartella, non nelle sottocartelle), con la loro nota .txt. */
export function inboxItems(objects: readonly { name: string; size: string }[]): InboxItem[] {
  const names = new Set(objects.map((o) => o.name));
  return objects
    .filter((o) => o.name.startsWith(INBOX) && !o.name.slice(INBOX.length).includes('/'))
    .filter((o) => VIDEO_EXTENSIONS.includes(extOf(o.name)))
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((o) => {
      const note = `${INBOX}${stemOf(o.name)}.txt`;
      return {
        video: o.name,
        size: Number(o.size),
        note: names.has(note) ? note : null,
        contentType: CONTENT_TYPES[extOf(o.name)] ?? 'application/octet-stream',
      };
    });
}

/** Il titolo «di riserva» dal nome del file (se l'AI non risponde). */
export function titleFromFilename(name: string): string {
  return stemOf(name).replace(/[_]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, TITLE_MAX) || 'Video';
}

export type VideoMetadata = { title: string; description: string; tags: string[] };

/** Testi pronti per YouTube: niente «<» «>» (rifiutati), entro i limiti, tag senza doppioni. */
export function sanitizeMetadata(raw: VideoMetadata, fallbackTitle: string): VideoMetadata {
  const clean = (s: string) => s.replace(/[<>]/g, '').replace(/\r/g, '').trim();
  let title = clean(raw.title).replace(/\s+/g, ' ');
  if (!title) title = fallbackTitle;
  title = [...title].slice(0, TITLE_MAX).join('');
  let description = clean(raw.description);
  while (Buffer.byteLength(description, 'utf8') > DESCRIPTION_MAX_BYTES) {
    description = description.slice(0, -50);
  }
  const tags: string[] = [];
  let used = 0;
  const seen = new Set<string>();
  for (const tag of raw.tags) {
    const t = clean(tag).replace(/,/g, ' ').replace(/\s+/g, ' ').slice(0, 30);
    if (!t || seen.has(t.toLowerCase())) continue;
    // YouTube conta le virgolette dei tag con spazi.
    const cost = t.length + (t.includes(' ') ? 2 : 0) + (tags.length ? 1 : 0);
    if (used + cost > TAGS_MAX_CHARS) break;
    seen.add(t.toLowerCase());
    tags.push(t);
    used += cost;
  }
  return { title, description, tags };
}

// ── Claude: titolo, descrizione, tag ─────────────────────────────────────────────────────────────

export const MetadataSchema = z.object({
  title: z.string().describe('Titolo YouTube, massimo 100 caratteri'),
  description: z.string().describe('Descrizione YouTube in italiano'),
  tags: z.array(z.string()).describe('Da 5 a 15 tag YouTube'),
});

export const METADATA_SYSTEM_PROMPT = `Scrivi i testi per pubblicare un video sul canale YouTube di Solco Music (solcomusic.online), un'app italiana di musica, radio e podcast.

Ricevi il nome del file del video e, a volte, una nota dell'autore. Restituisci:
- title: un titolo in italiano chiaro e invitante, al massimo 100 caratteri, senza clickbait e senza emoji in eccesso;
- description: 2-4 brevi paragrafi in italiano che descrivono il video, poi una riga «Ascolta su Solco: https://www.solcomusic.online» e 3-5 hashtag pertinenti;
- tags: da 5 a 15 tag brevi (italiano, più qualche termine inglese se utile alla ricerca).

Usa solo ciò che sai dal nome del file e dalla nota: non inventare artisti, date, luoghi o fatti. Se la nota indica artista, titolo o crediti, rispettali esattamente. Non usare i caratteri < e >.`;

/** I testi scritti da Claude; se Claude non è configurato o non risponde, quelli di riserva. */
export async function generateMetadata(
  item: Pick<InboxItem, 'video'>,
  note: string | null,
  deps: { client?: Anthropic | null; log?: (line: string) => void } = {},
): Promise<VideoMetadata & { byAi: boolean }> {
  const fallbackTitle = titleFromFilename(item.video);
  const fallback = {
    title: fallbackTitle,
    description: `${fallbackTitle}\n\nAscolta su Solco: https://www.solcomusic.online`,
    tags: ['Solco', 'Solco Music', 'musica'],
  };
  const client = deps.client === undefined ? defaultClient() : deps.client;
  if (!client) return { ...sanitizeMetadata(fallback, fallbackTitle), byAi: false };
  try {
    const response = await client.beta.messages.parse({
      model: 'claude-opus-5-5',
      max_tokens: 16000,
      // Se Claude declina la richiesta, il server la riprova su un modello di riserva.
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: 'low', format: betaZodOutputFormat(MetadataSchema) },
      system: METADATA_SYSTEM_PROMPT,
      messages: [
        {
          role: 'user',
          content: `Nome del file: ${stemOf(item.video)}\n\nNota dell'autore:\n${note?.trim() || '(nessuna)'}`,
        },
      ],
    });
    if (response.stop_reason === 'refusal' || !response.parsed_output) {
      deps.log?.(`AI: nessun testo (${response.stop_reason}), uso quelli di riserva`);
      return { ...sanitizeMetadata(fallback, fallbackTitle), byAi: false };
    }
    return { ...sanitizeMetadata(response.parsed_output, fallbackTitle), byAi: true };
  } catch (error) {
    const reason =
      error instanceof Anthropic.APIError ? `HTTP ${error.status}` : (error as Error).name;
    deps.log?.(`AI non disponibile (${reason}), uso i testi di riserva`);
    return { ...sanitizeMetadata(fallback, fallbackTitle), byAi: false };
  }
}

function defaultClient(env: Env = process.env): Anthropic | null {
  return env.ANTHROPIC_API_KEY?.trim() ? new Anthropic() : null;
}

// ── Google Cloud Storage (account di servizio) ───────────────────────────────────────────────────

type GcsKey = { client_email: string; private_key: string };

export function parseServiceAccount(raw: string | undefined): GcsKey | null {
  if (!raw?.trim()) return null;
  let text = raw.trim();
  if (!text.startsWith('{')) text = Buffer.from(text, 'base64').toString('utf8');
  try {
    const key = JSON.parse(text) as Partial<GcsKey>;
    if (!key.client_email || !key.private_key) return null;
    return { client_email: key.client_email, private_key: key.private_key.replace(/\\n/g, '\n') };
  } catch {
    return null;
  }
}

async function gcsToken(key: GcsKey, fetchImpl: FetchLike): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const b64 = (v: string | Buffer) => Buffer.from(v).toString('base64url');
  const head = b64(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claims = b64(
    JSON.stringify({
      iss: key.client_email,
      scope: 'https://www.googleapis.com/auth/devstorage.read_write',
      aud: 'https://oauth2.googleapis.com/token',
      iat: now,
      exp: now + 3600,
    }),
  );
  const signer = createSign('RSA-SHA256');
  signer.update(`${head}.${claims}`);
  const jwt = `${head}.${claims}.${b64(signer.sign(key.private_key))}`;
  const res = await fetchImpl('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: jwt }),
  });
  if (!res.ok) throw new Error(`Google Cloud: chiave rifiutata (HTTP ${res.status})`);
  return ((await res.json()) as { access_token: string }).access_token;
}

export function createBucket(bucket: string, token: string, fetchImpl: FetchLike = fetch) {
  const api = `https://storage.googleapis.com/storage/v1/b/${encodeURIComponent(bucket)}/o`;
  const auth = { authorization: `Bearer ${token}` };
  const must = async (res: Response, what: string) => {
    if (!res.ok) throw new Error(`${what}: HTTP ${res.status}`);
    return res;
  };
  return {
    async list(prefix: string) {
      const out: { name: string; size: string }[] = [];
      let pageToken: string | undefined;
      do {
        const q = new URLSearchParams({ prefix, fields: 'items(name,size),nextPageToken' });
        if (pageToken) q.set('pageToken', pageToken);
        const res = await must(await fetchImpl(`${api}?${q}`, { headers: auth }), 'elenco');
        const data = (await res.json()) as { items?: { name: string; size: string }[]; nextPageToken?: string };
        out.push(...(data.items ?? []));
        pageToken = data.nextPageToken;
      } while (pageToken);
      return out;
    },
    async readText(name: string) {
      const res = await must(
        await fetchImpl(`${api}/${encodeURIComponent(name)}?alt=media`, { headers: auth }),
        `lettura di ${name}`,
      );
      return (await res.text()).slice(0, 5000);
    },
    async stream(name: string) {
      const res = await must(
        await fetchImpl(`${api}/${encodeURIComponent(name)}?alt=media`, { headers: auth }),
        `lettura di ${name}`,
      );
      if (!res.body) throw new Error(`lettura di ${name}: vuoto`);
      return res.body;
    },
    async writeJson(name: string, value: unknown) {
      const upload = `https://storage.googleapis.com/upload/storage/v1/b/${encodeURIComponent(bucket)}/o`;
      await must(
        await fetchImpl(`${upload}?${new URLSearchParams({ uploadType: 'media', name })}`, {
          method: 'POST',
          headers: { ...auth, 'content-type': 'application/json; charset=utf-8' },
          body: `${JSON.stringify(value, null, 2)}\n`,
        }),
        `scrittura di ${name}`,
      );
    },
    /** Sposta (copia lato server, anche file grandi a più passi, poi cancella l'originale). */
    async move(from: string, to: string) {
      let rewriteToken: string | undefined;
      for (let i = 0; i < 100; i++) {
        const q = rewriteToken ? `?${new URLSearchParams({ rewriteToken })}` : '';
        const res = await must(
          await fetchImpl(
            `${api}/${encodeURIComponent(from)}/rewriteTo/b/${encodeURIComponent(bucket)}/o/${encodeURIComponent(to)}${q}`,
            { method: 'POST', headers: auth },
          ),
          `copia di ${from}`,
        );
        const data = (await res.json()) as { done: boolean; rewriteToken?: string };
        if (data.done) break;
        rewriteToken = data.rewriteToken;
      }
      await must(
        await fetchImpl(`${api}/${encodeURIComponent(from)}`, { method: 'DELETE', headers: auth }),
        `cancellazione di ${from}`,
      );
    },
  };
}

export type Bucket = ReturnType<typeof createBucket>;

// ── YouTube ──────────────────────────────────────────────────────────────────────────────────────

export async function youtubeToken(env: Env, fetchImpl: FetchLike = fetch): Promise<string> {
  const res = await fetchImpl('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'refresh_token',
      client_id: env.YOUTUBE_CLIENT_ID ?? '',
      client_secret: env.YOUTUBE_CLIENT_SECRET ?? '',
      refresh_token: env.YOUTUBE_REFRESH_TOKEN ?? '',
    }),
  });
  if (!res.ok) {
    throw new Error(
      `YouTube: autorizzazione rifiutata (HTTP ${res.status}). Rigenera YOUTUBE_REFRESH_TOKEN con scripts/youtube/authorize.ts`,
    );
  }
  return ((await res.json()) as { access_token: string }).access_token;
}

export type UploadResult = { id: string; privacyStatus: string; uploadStatus: string };

/** Upload «resumable»: prima la sessione con i metadati, poi il file in streaming. */
export async function uploadToYoutube(
  input: {
    token: string;
    metadata: VideoMetadata;
    privacy: 'public' | 'unlisted' | 'private';
    body: ReadableStream<Uint8Array>;
    size: number;
    contentType: string;
  },
  fetchImpl: FetchLike = fetch,
): Promise<UploadResult> {
  const start = await fetchImpl(
    'https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status',
    {
      method: 'POST',
      headers: {
        authorization: `Bearer ${input.token}`,
        'content-type': 'application/json; charset=utf-8',
        'x-upload-content-length': String(input.size),
        'x-upload-content-type': input.contentType,
      },
      body: JSON.stringify({
        snippet: {
          title: input.metadata.title,
          description: input.metadata.description,
          tags: input.metadata.tags,
          categoryId: '10', // Musica
          defaultLanguage: 'it',
          defaultAudioLanguage: 'it',
        },
        status: { privacyStatus: input.privacy, selfDeclaredMadeForKids: false },
      }),
    },
  );
  const session = start.headers.get('location');
  if (!start.ok || !session) {
    const detail = await start.text().catch(() => '');
    throw new Error(`YouTube: upload rifiutato (HTTP ${start.status}) ${detail.slice(0, 300)}`);
  }
  const res = await fetchImpl(session, {
    method: 'PUT',
    headers: { 'content-type': input.contentType, 'content-length': String(input.size) },
    body: input.body,
    duplex: 'half',
  } as RequestInit);
  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    throw new Error(`YouTube: caricamento non riuscito (HTTP ${res.status}) ${detail.slice(0, 300)}`);
  }
  const data = (await res.json()) as {
    id: string;
    status?: { privacyStatus?: string; uploadStatus?: string };
  };
  return {
    id: data.id,
    privacyStatus: data.status?.privacyStatus ?? input.privacy,
    uploadStatus: data.status?.uploadStatus ?? 'uploaded',
  };
}

// ── Un giro ──────────────────────────────────────────────────────────────────────────────────────

export type RunReport = {
  published: { video: string; id: string; url: string; title: string; privacy: string; byAi: boolean }[];
  skipped: string[];
  failed: { video: string; reason: string }[];
};

export async function runOnce(deps: {
  bucket: Bucket;
  youtubeToken: () => Promise<string>;
  upload: typeof uploadToYoutube;
  metadata: (item: InboxItem, note: string | null) => Promise<VideoMetadata & { byAi: boolean }>;
  privacy: 'public' | 'unlisted' | 'private';
  now?: () => Date;
  log?: (line: string) => void;
}): Promise<RunReport> {
  const log = deps.log ?? (() => undefined);
  const now = deps.now ?? (() => new Date());
  const report: RunReport = { published: [], skipped: [], failed: [] };
  const [inbox, done] = await Promise.all([deps.bucket.list(INBOX), deps.bucket.list(DONE)]);
  const doneNames = new Set(done.map((o) => o.name));
  const items = inboxItems(inbox);
  if (items.length === 0) {
    log('Nessun video da pubblicare.');
    return report;
  }
  let token: string | null = null;
  for (const item of items) {
    const base = item.video.slice(INBOX.length);
    const marker = `${DONE}${stemOf(base)}.json`;
    // Già pubblicato (un giro precedente si è fermato dopo l'upload): solo da spostare.
    if (doneNames.has(marker)) {
      try {
        await deps.bucket.move(item.video, `${DONE}${base}`);
        if (item.note) await deps.bucket.move(item.note, `${DONE}${stemOf(base)}.txt`);
        report.skipped.push(item.video);
      } catch (error) {
        report.failed.push({ video: item.video, reason: (error as Error).message });
      }
      continue;
    }
    if (report.published.length >= MAX_PER_RUN) break;
    try {
      const note = item.note ? await deps.bucket.readText(item.note) : null;
      const metadata = await deps.metadata(item, note);
      log(`${base}: «${metadata.title}»${metadata.byAi ? '' : ' (testi di riserva)'}`);
      token ??= await deps.youtubeToken();
      const result = await deps.upload({
        token,
        metadata,
        privacy: deps.privacy,
        body: await deps.bucket.stream(item.video),
        size: item.size,
        contentType: item.contentType,
      });
      const url = `https://youtu.be/${result.id}`;
      // Prima il registro (così un giro interrotto non ricarica il video), poi lo spostamento.
      await deps.bucket.writeJson(marker, {
        video: base,
        youtubeId: result.id,
        url,
        privacy: result.privacyStatus,
        title: metadata.title,
        description: metadata.description,
        tags: metadata.tags,
        textsByAi: metadata.byAi,
        publishedAt: now().toISOString(),
      });
      await deps.bucket.move(item.video, `${DONE}${base}`);
      if (item.note) await deps.bucket.move(item.note, `${DONE}${stemOf(base)}.txt`);
      report.published.push({
        video: base,
        id: result.id,
        url,
        title: metadata.title,
        privacy: result.privacyStatus,
        byAi: metadata.byAi,
      });
      log(`${base}: pubblicato ${url} (${result.privacyStatus})`);
    } catch (error) {
      report.failed.push({ video: base, reason: (error as Error).message });
      log(`${base}: NON pubblicato — ${(error as Error).message}`);
    }
  }
  return report;
}

// ── Avvio da GitHub Actions ──────────────────────────────────────────────────────────────────────

export function missingSecrets(env: Env): string[] {
  return [
    'GCS_BUCKET',
    'GCS_SERVICE_ACCOUNT_JSON',
    'YOUTUBE_CLIENT_ID',
    'YOUTUBE_CLIENT_SECRET',
    'YOUTUBE_REFRESH_TOKEN',
  ].filter((name) => !env[name]?.trim());
}

async function main(env: Env = process.env): Promise<number> {
  const missing = missingSecrets(env);
  if (missing.length > 0) {
    console.log(`::warning::Mancano i secret: ${missing.join(', ')}. Nessun video pubblicato.`);
    return 0;
  }
  const key = parseServiceAccount(env.GCS_SERVICE_ACCOUNT_JSON);
  if (!key) {
    console.log('::error::GCS_SERVICE_ACCOUNT_JSON non è una chiave JSON di account di servizio valida.');
    return 1;
  }
  if (!env.ANTHROPIC_API_KEY?.trim()) {
    console.log('::warning::Manca ANTHROPIC_API_KEY: titoli e descrizioni presi dal nome del file.');
  }
  const privacyRaw = (env.YOUTUBE_PRIVACY ?? 'public').trim().toLowerCase();
  const privacy = (['public', 'unlisted', 'private'].includes(privacyRaw) ? privacyRaw : 'public') as
    | 'public'
    | 'unlisted'
    | 'private';
  const bucket = createBucket(env.GCS_BUCKET as string, await gcsToken(key, fetch));
  const report = await runOnce({
    bucket,
    youtubeToken: () => youtubeToken(env),
    upload: uploadToYoutube,
    metadata: (item, note) => generateMetadata(item, note, { log: console.log }),
    privacy,
    log: console.log,
  });

  const summary = [
    '## Pubblicazione su YouTube',
    ...report.published.map(
      (p) =>
        `- ✅ **${p.title}** — ${p.url} (${p.privacy}${p.byAi ? '' : ', testi di riserva'})${
          p.privacy !== privacy
            ? ' ⚠️ YouTube l’ha messo privato: il progetto API non è ancora verificato (vedi docs/youtube-publish.md)'
            : ''
        }`,
    ),
    ...report.skipped.map((s) => `- ↪️ ${s}: già pubblicato, solo spostato`),
    ...report.failed.map((f) => `- ❌ ${f.video}: ${f.reason}`),
  ];
  if (summary.length === 1) summary.push('Nessun video da pubblicare.');
  if (env.GITHUB_STEP_SUMMARY) await appendFile(env.GITHUB_STEP_SUMMARY, `${summary.join('\n')}\n`);
  return report.failed.length > 0 ? 1 : 0;
}

const isMain = (() => {
  try {
    return import.meta.url === pathToFileURL(realpathSync(process.argv[1] ?? '')).href;
  } catch {
    return false;
  }
})();
if (isMain) {
  main().then(
    (code) => process.exit(code),
    (error) => {
      console.log(`::error::${(error as Error).message}`);
      process.exit(2);
    },
  );
}
