// @polsia:user-owned — upload firmati e migrazione Vercel Blob → GCS (src/lib/storage).
// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

const mocks = vi.hoisted(() => ({
  list: vi.fn(),
  get: vi.fn(),
  gcsHead: vi.fn(),
  gcsPut: vi.fn(),
  signedUploadUrl: vi.fn(),
}));

vi.mock('@vercel/blob', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@vercel/blob')>()),
  list: mocks.list,
  get: mocks.get,
}));
vi.mock('@/lib/db', () => ({ prisma: {} }));
vi.mock('@/lib/storage/gcs.server', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/storage/gcs.server')>()),
  head: mocks.gcsHead,
  put: mocks.gcsPut,
  signedUploadUrl: mocks.signedUploadUrl,
}));

import { BlobNotFoundError } from '@vercel/blob';
import { signDirectUpload } from '@/lib/storage/direct-upload.server';
import { copyBlobBatch } from '@/lib/storage/migrate-blob-to-gcs.server';

const ENV = {
  GCS_BUCKET: 'solco_bucket',
  GCP_PROJECT_NUMBER: '1073451228412',
  GCP_WIF_POOL: 'vercel',
  GCP_WIF_PROVIDER: 'vercel',
  GCP_SERVICE_ACCOUNT: 'solco-storage@p.iam.gserviceaccount.com',
  BLOB_READ_WRITE_TOKEN: 'vercel_blob_rw_store_x',
};

const RULES = {
  allowed: ['audio/mpeg'],
  maxBytes: 1000,
  validPathname: (p: string) => p.startsWith('public-uploads/') && !p.slice(15).includes('/'),
};

beforeEach(() => {
  vi.unstubAllEnvs();
  for (const [k, v] of Object.entries(ENV)) vi.stubEnv(k, v);
  for (const m of Object.values(mocks)) m.mockReset();
  mocks.signedUploadUrl.mockResolvedValue({
    url: 'https://firmato',
    headers: { 'content-type': 'audio/mpeg' },
  });
});

describe('signDirectUpload', () => {
  const body = {
    type: 'gcs.signed-upload',
    pathname: 'public-uploads/brano.mp3',
    contentType: 'audio/mpeg',
    size: 500,
  };

  it('con Vercel Blob attivo il client ripiega sul vecchio caricamento', async () => {
    expect(await signDirectUpload(body, RULES)).toEqual({ driver: 'blob' });
    expect(mocks.signedUploadUrl).not.toHaveBeenCalled();
  });

  it('con GCS: suffisso casuale lato server nella stessa cartella e URL del bucket', async () => {
    vi.stubEnv('STORAGE_DRIVER', 'gcs');
    const r = await signDirectUpload(body, RULES);
    if (r.driver !== 'gcs') throw new Error('atteso gcs');
    expect(r.pathname).toMatch(/^public-uploads\/brano-[A-Za-z0-9]+\.mp3$/);
    expect(r.url).toBe(`https://storage.googleapis.com/solco_bucket/${r.pathname}`);
    expect(mocks.signedUploadUrl).toHaveBeenCalledWith(r.pathname, {
      contentType: 'audio/mpeg',
      maxBytes: 1000,
    });
  });

  it('rifiuta percorso, tipo e dimensione fuori regola', async () => {
    vi.stubEnv('STORAGE_DRIVER', 'gcs');
    await expect(signDirectUpload({ ...body, pathname: 'evidenza/x.mp3' }, RULES)).rejects.toThrow(
      'Percorso',
    );
    await expect(signDirectUpload({ ...body, contentType: 'text/html' }, RULES)).rejects.toThrow(
      'Tipo',
    );
    await expect(signDirectUpload({ ...body, size: 5000 }, RULES)).rejects.toThrow('grande');
    await expect(signDirectUpload({ type: 'gcs.signed-upload' }, RULES)).rejects.toThrow();
  });
});

describe('copyBlobBatch', () => {
  const page = {
    blobs: [
      { url: 'https://s.public.blob.vercel-storage.com/a.mp3', pathname: 'a.mp3', size: 3 },
      {
        url: 'https://s.private.blob.vercel-storage.com/diritti.json',
        pathname: 'diritti.json',
        size: 2,
      },
    ],
    cursor: 'c2',
    hasMore: false,
  };

  it('prova a vuoto: conta senza scrivere, salta ciò che è già copiato', async () => {
    mocks.list.mockResolvedValue(page);
    mocks.gcsHead.mockImplementation(async (key: string) => {
      if (key === 'diritti.json') return { size: 2 };
      throw new BlobNotFoundError();
    });
    const r = await copyBlobBatch({ dryRun: true });
    expect(r).toMatchObject({
      dryRun: true,
      done: true,
      scanned: 2,
      copied: 1,
      skipped: 1,
      bytes: 3,
    });
    expect(mocks.gcsPut).not.toHaveBeenCalled();
    expect(mocks.get).not.toHaveBeenCalled();
  });

  it('copia: pubblico dal CDN senza token, privato con get(pathname codificato)', async () => {
    const mixed = {
      blobs: [
        { url: 'https://s.public.blob.vercel-storage.com/a.mp3', pathname: 'a.mp3', size: 3 },
        {
          url: 'https://s.private.blob.vercel-storage.com/Rock/A%20B.mp3',
          pathname: 'Rock/A B.mp3',
          size: 4,
        },
      ],
      hasMore: false,
    };
    mocks.list.mockResolvedValue(mixed);
    const copied = new Map<string, number>();
    mocks.gcsHead.mockImplementation(async (key: string) => {
      const size = copied.get(key);
      if (size === undefined) throw new BlobNotFoundError();
      return { size };
    });
    const fetchMock = vi.fn(
      async () => new Response('mp3', { headers: { 'content-type': 'audio/mpeg' } }),
    );
    vi.stubGlobal('fetch', fetchMock);
    mocks.get.mockResolvedValue({
      statusCode: 200,
      stream: new Response('priv').body,
      blob: { contentType: 'audio/mp4', cacheControl: '' },
    });
    mocks.gcsPut.mockImplementation(async (key: string, bytes: Buffer) => {
      copied.set(key, bytes.length);
      return { pathname: key };
    });
    const r = await copyBlobBatch({ dryRun: false });
    vi.unstubAllGlobals();
    expect(r.failures).toEqual([]);
    expect(r.copied).toBe(2);
    expect(fetchMock).toHaveBeenCalledWith(
      mixed.blobs[0]?.url,
      expect.objectContaining({ cache: 'no-store', redirect: 'error', signal: expect.anything() }),
    );
    expect(mocks.get).toHaveBeenCalledTimes(1);
    expect(mocks.get).toHaveBeenCalledWith(
      'Rock/A%20B.mp3',
      expect.objectContaining({
        access: 'private',
        token: ENV.BLOB_READ_WRITE_TOKEN,
        useCache: false,
        abortSignal: expect.anything(),
      }),
    );
    expect(mocks.gcsPut).toHaveBeenCalledWith(
      'a.mp3',
      expect.any(Buffer),
      expect.objectContaining({ contentType: 'audio/mpeg', allowOverwrite: true }),
    );
    expect(mocks.gcsPut).toHaveBeenCalledWith(
      'Rock/A B.mp3',
      expect.any(Buffer),
      expect.objectContaining({ contentType: 'audio/mp4', allowOverwrite: true }),
    );
  });

  it('scadenza a metà pagina: riparte dallo stesso cursore', async () => {
    mocks.list.mockResolvedValue({ ...page, hasMore: true });
    mocks.gcsHead.mockRejectedValue(new BlobNotFoundError());
    let t = 0;
    const r = await copyBlobBatch({ dryRun: true, cursor: 'c1', deadlineMs: 2, now: () => t++ });
    expect(r.done).toBe(false);
    expect(r.cursor).toBe('c1');
    // Almeno un file per lotto, anche con poco tempo: il lotto non resta mai fermo.
    expect(r.scanned).toBe(1);
  });

  it('un errore su un file non ferma il lotto e non espone il token', async () => {
    mocks.list.mockResolvedValue(page);
    mocks.gcsHead.mockRejectedValue(new BlobNotFoundError());
    mocks.get.mockRejectedValue(new Error('Access denied vercel_blob_rw_SEGRETO'));
    vi.stubGlobal('fetch', async () => new Response('', { status: 403 }));
    const r = await copyBlobBatch({ dryRun: false });
    vi.unstubAllGlobals();
    expect(r.failures).toHaveLength(2);
    expect(JSON.stringify(r.failures)).not.toContain('SEGRETO');
    expect(r.failures[0]?.reason).toContain('lettura da Vercel Blob non riuscita');
  });
});
