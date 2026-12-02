// @polsia:user-owned — automazione AI di pubblicazione su YouTube (scripts/youtube/publish.ts):
// cartella, testi per YouTube, Claude finto, upload resumable e giro completo con bucket finto.
// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import {
  type Bucket,
  DONE,
  generateMetadata,
  INBOX,
  inboxItems,
  MAX_PER_RUN,
  METADATA_SYSTEM_PROMPT,
  missingSecrets,
  parseServiceAccount,
  runOnce,
  sanitizeMetadata,
  titleFromFilename,
  uploadToYoutube,
} from '../../scripts/youtube/publish';

describe('cartella da pubblicare', () => {
  it('solo i video della cartella, con la nota .txt dello stesso nome', () => {
    const items = inboxItems([
      { name: `${INBOX}Concerto live.mp4`, size: '100' },
      { name: `${INBOX}Concerto live.txt`, size: '10' },
      { name: `${INBOX}clip.MOV`, size: '50' },
      { name: `${INBOX}copertina.jpg`, size: '5' },
      { name: `${INBOX}vecchi/altro.mp4`, size: '5' },
      { name: `${DONE}fatto.mp4`, size: '5' },
    ]);
    expect(items).toEqual([
      { video: `${INBOX}clip.MOV`, size: 50, note: null, contentType: 'video/quicktime' },
      {
        video: `${INBOX}Concerto live.mp4`,
        size: 100,
        note: `${INBOX}Concerto live.txt`,
        contentType: 'video/mp4',
      },
    ]);
  });

  it('titolo di riserva dal nome del file', () => {
    expect(titleFromFilename(`${INBOX}Il_mio__video finale.mp4`)).toBe('Il mio video finale');
  });
});

describe('testi per YouTube', () => {
  it('niente < >, titolo entro 100 caratteri, tag senza doppioni ed entro 500 caratteri', () => {
    const out = sanitizeMetadata(
      {
        title: `<b>${'a'.repeat(150)}</b>`,
        description: 'Ciao <script>\r\nmondo',
        tags: [
          'Solco',
          'solco',
          'musica, live',
          ...Array.from({ length: 60 }, (_, i) => `tag numero ${i}`),
        ],
      },
      'riserva',
    );
    expect(out.title.length).toBe(100);
    expect(out.title).not.toMatch(/[<>]/);
    expect(out.description).toBe('Ciao script\nmondo');
    expect(out.tags.slice(0, 2)).toEqual(['Solco', 'musica live']);
    const cost = out.tags.reduce(
      (n, t, i) => n + t.length + (t.includes(' ') ? 2 : 0) + (i ? 1 : 0),
      0,
    );
    expect(cost).toBeLessThanOrEqual(500);
  });

  it('descrizione oltre 5000 byte tagliata', () => {
    const out = sanitizeMetadata({ title: 't', description: 'è'.repeat(4000), tags: [] }, 'r');
    expect(Buffer.byteLength(out.description)).toBeLessThanOrEqual(5000);
  });
});

describe('Claude scrive titolo, descrizione e tag', () => {
  const item = { video: `${INBOX}Tramonto a Napoli.mp4` };

  it('richiesta: Claude Opus 5.5, riserva in caso di rifiuto, output JSON, nome file e nota', async () => {
    const parse = vi.fn(async (_params: unknown) => ({
      stop_reason: 'end_turn',
      parsed_output: {
        title: 'Tramonto a Napoli',
        description: 'Un video.',
        tags: ['Napoli', 'tramonto'],
      },
    }));
    const client = { beta: { messages: { parse } } } as never;
    const out = await generateMetadata(item, 'Artista: Io', { client });
    expect(out).toEqual({
      title: 'Tramonto a Napoli',
      description: 'Un video.',
      tags: ['Napoli', 'tramonto'],
      byAi: true,
    });
    const params = parse.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(params).toMatchObject({
      model: 'claude-opus-5-5',
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      system: METADATA_SYSTEM_PROMPT,
    });
    expect((params.output_config as { format?: unknown }).format).toBeDefined();
    expect(JSON.stringify(params.messages)).toContain('Tramonto a Napoli');
    expect(JSON.stringify(params.messages)).toContain('Artista: Io');
  });

  it('rifiuto, errore o nessuna chiave → testi di riserva dal nome del file', async () => {
    const refused = {
      beta: { messages: { parse: async () => ({ stop_reason: 'refusal', parsed_output: null }) } },
    } as never;
    expect(await generateMetadata(item, null, { client: refused })).toMatchObject({
      title: 'Tramonto a Napoli',
      byAi: false,
    });
    const broken = {
      beta: {
        messages: {
          parse: async () => {
            throw new Error('rete');
          },
        },
      },
    } as never;
    expect((await generateMetadata(item, null, { client: broken })).byAi).toBe(false);
    expect((await generateMetadata(item, null, { client: null })).description).toContain(
      'solcomusic.online',
    );
  });
});

describe('upload resumable', () => {
  it('sessione con metadati (Musica, italiano, pubblico), poi il file in streaming', async () => {
    const calls: { url: string; init?: RequestInit }[] = [];
    const fetchImpl = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(url), init });
      if (String(url).includes('uploadType=resumable')) {
        return new Response(null, {
          status: 200,
          headers: { location: 'https://upload.example/session' },
        });
      }
      return Response.json({
        id: 'abc123',
        status: { privacyStatus: 'public', uploadStatus: 'uploaded' },
      });
    }) as unknown as typeof fetch;
    const out = await uploadToYoutube(
      {
        token: 'tok',
        metadata: { title: 'T', description: 'D', tags: ['a'] },
        privacy: 'public',
        body: new Response('VIDEO').body as ReadableStream<Uint8Array>,
        size: 5,
        contentType: 'video/mp4',
      },
      fetchImpl,
    );
    expect(out).toEqual({ id: 'abc123', privacyStatus: 'public', uploadStatus: 'uploaded' });
    const start = calls[0];
    expect(new Headers(start?.init?.headers).get('x-upload-content-length')).toBe('5');
    expect(JSON.parse(String(start?.init?.body))).toEqual({
      snippet: {
        title: 'T',
        description: 'D',
        tags: ['a'],
        categoryId: '10',
        defaultLanguage: 'it',
        defaultAudioLanguage: 'it',
      },
      status: { privacyStatus: 'public', selfDeclaredMadeForKids: false },
    });
    expect(calls[1]?.url).toBe('https://upload.example/session');
    expect(calls[1]?.init?.method).toBe('PUT');
  });

  it('rifiuto di YouTube → errore con lo stato', async () => {
    const fetchImpl = (async () =>
      new Response('quota', { status: 403 })) as unknown as typeof fetch;
    await expect(
      uploadToYoutube(
        {
          token: 't',
          metadata: { title: 'T', description: '', tags: [] },
          privacy: 'public',
          body: new Response('x').body as ReadableStream<Uint8Array>,
          size: 1,
          contentType: 'video/mp4',
        },
        fetchImpl,
      ),
    ).rejects.toThrow('HTTP 403');
  });
});

function fakeBucket(files: Record<string, string>) {
  const store = new Map(Object.entries(files));
  const bucket = {
    list: vi.fn(async (prefix: string) =>
      [...store]
        .filter(([n]) => n.startsWith(prefix))
        .map(([name, body]) => ({ name, size: String(body.length) })),
    ),
    readText: vi.fn(async (name: string) => store.get(name) ?? ''),
    stream: vi.fn(
      async (name: string) => new Response(store.get(name)).body as ReadableStream<Uint8Array>,
    ),
    writeJson: vi.fn(async (name: string, value: unknown) => {
      store.set(name, JSON.stringify(value));
    }),
    move: vi.fn(async (from: string, to: string) => {
      store.set(to, store.get(from) ?? '');
      store.delete(from);
    }),
  };
  return { store, bucket: bucket as unknown as Bucket, raw: bucket };
}

describe('un giro completo', () => {
  const metadata = async () => ({
    title: 'Titolo AI',
    description: 'Desc',
    tags: ['x'],
    byAi: true,
  });
  const upload = vi.fn(async () => ({
    id: 'vid1',
    privacyStatus: 'public',
    uploadStatus: 'uploaded',
  }));

  it('pubblica, registra e sposta video e nota in pubblicati/', async () => {
    const b = fakeBucket({ [`${INBOX}a.mp4`]: 'VIDEO', [`${INBOX}a.txt`]: 'nota' });
    const report = await runOnce({
      bucket: b.bucket,
      youtubeToken: async () => 'tok',
      upload,
      metadata,
      privacy: 'public',
      now: () => new Date('2026-12-02T10:00:00Z'),
    });
    expect(report.published).toEqual([
      {
        video: 'a.mp4',
        id: 'vid1',
        url: 'https://youtu.be/vid1',
        title: 'Titolo AI',
        privacy: 'public',
        byAi: true,
      },
    ]);
    expect([...b.store.keys()].sort()).toEqual([`${DONE}a.json`, `${DONE}a.mp4`, `${DONE}a.txt`]);
    expect(JSON.parse(b.store.get(`${DONE}a.json`) ?? '{}')).toMatchObject({
      youtubeId: 'vid1',
      url: 'https://youtu.be/vid1',
      publishedAt: '2026-12-02T10:00:00.000Z',
    });
  });

  it('già pubblicato (registro presente): non ricarica, sposta soltanto', async () => {
    upload.mockClear();
    const b = fakeBucket({ [`${INBOX}a.mp4`]: 'VIDEO', [`${DONE}a.json`]: '{}' });
    const report = await runOnce({
      bucket: b.bucket,
      youtubeToken: async () => 'tok',
      upload,
      metadata,
      privacy: 'public',
    });
    expect(upload).not.toHaveBeenCalled();
    expect(report.skipped).toEqual([`${INBOX}a.mp4`]);
    expect(b.store.has(`${DONE}a.mp4`)).toBe(true);
  });

  it(`al più ${MAX_PER_RUN} video per giro (quota YouTube); un errore non ferma gli altri`, async () => {
    const files = Object.fromEntries(
      Array.from({ length: 5 }, (_, i) => [`${INBOX}v${i}.mp4`, 'V']),
    );
    const b = fakeBucket(files);
    let n = 0;
    const flaky = vi.fn(async () => {
      n += 1;
      if (n === 1) throw new Error('YouTube: caricamento non riuscito (HTTP 500)');
      return { id: `id${n}`, privacyStatus: 'public', uploadStatus: 'uploaded' };
    });
    const report = await runOnce({
      bucket: b.bucket,
      youtubeToken: async () => 'tok',
      upload: flaky,
      metadata,
      privacy: 'public',
    });
    expect(report.failed).toEqual([
      { video: 'v0.mp4', reason: 'YouTube: caricamento non riuscito (HTTP 500)' },
    ]);
    expect(report.published).toHaveLength(MAX_PER_RUN);
    expect(b.store.has(`${INBOX}v0.mp4`)).toBe(true); // resta per il giro dopo
  });

  it('cartella vuota: nessuna chiamata a YouTube', async () => {
    const token = vi.fn(async () => 'tok');
    const b = fakeBucket({});
    await runOnce({ bucket: b.bucket, youtubeToken: token, upload, metadata, privacy: 'public' });
    expect(token).not.toHaveBeenCalled();
  });
});

describe('configurazione', () => {
  it('elenca i secret mancanti e legge la chiave del bucket', () => {
    expect(missingSecrets({ GCS_BUCKET: 'solco_bucket' })).toEqual([
      'GCS_SERVICE_ACCOUNT_JSON',
      'YOUTUBE_CLIENT_ID',
      'YOUTUBE_CLIENT_SECRET',
      'YOUTUBE_REFRESH_TOKEN',
    ]);
    const json = JSON.stringify({
      client_email: 'a@b',
      private_key: '-----BEGIN PRIVATE KEY-----\\nX',
    });
    expect(parseServiceAccount(json)?.private_key).toContain('\nX');
    expect(parseServiceAccount(Buffer.from(json).toString('base64'))?.client_email).toBe('a@b');
    expect(parseServiceAccount('nope')).toBeNull();
  });
});
