// @polsia:user-owned — adattatore Google Cloud Storage (src/lib/storage): auth senza chiavi,
// compatibilità con l'API di @vercel/blob, chiavi/URL e URL firmati. Nessuna rete reale.
// @vitest-environment node
import { createHash } from 'node:crypto';
import { BlobNotFoundError, BlobPreconditionFailedError } from '@vercel/blob';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import { isOwnStorageUrl, storageDriver } from '@/lib/storage/blob-api.server';
import { gcpAccessToken, gcpConfig, resetGcpTokenCache } from '@/lib/storage/gcp-auth.server';
import * as gcs from '@/lib/storage/gcs.server';

/** Valore presente (o il test fallisce qui). */
function must<T>(value: T): NonNullable<T> {
  if (value === null || value === undefined) throw new Error('valore mancante nel test');
  return value as NonNullable<T>;
}

const ENV = {
  GCS_BUCKET: 'solco_bucket',
  GCP_PROJECT_NUMBER: '1073451228412',
  GCP_WIF_POOL: 'vercel',
  GCP_WIF_PROVIDER: 'vercel',
  GCP_SERVICE_ACCOUNT: 'solco-storage@p.iam.gserviceaccount.com',
};
const API = 'https://storage.googleapis.com/storage/v1/b/solco_bucket/o';

type Call = { url: string; init?: RequestInit };
let calls: Call[];
let handler: (url: string, init?: RequestInit) => Response;

function json(body: unknown, status = 200, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });
}

beforeEach(() => {
  for (const [k, v] of Object.entries(ENV)) vi.stubEnv(k, v);
  resetGcpTokenCache();
  calls = [];
  handler = () => json({});
  gcs.setGcsTestDeps({
    oidcToken: async () => 'vercel-oidc-jwt',
    fetchImpl: (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      calls.push({ url, init });
      if (url === 'https://sts.googleapis.com/v1/token') return json({ access_token: 'federated' });
      if (url.endsWith(':generateAccessToken')) {
        return json({
          accessToken: 'sa-token',
          expireTime: new Date(Date.now() + 3_600_000).toISOString(),
        });
      }
      if (url.endsWith(':signBlob'))
        return json({ signedBlob: Buffer.from('firma').toString('base64') });
      return handler(url, init);
    }) as typeof fetch,
  });
});

afterEach(() => {
  vi.unstubAllEnvs();
  gcs.setGcsTestDeps({});
});

describe('configurazione e driver', () => {
  it('GCS solo se richiesto E configurato', () => {
    expect(gcpConfig({})).toBeNull();
    expect(storageDriver({ ...ENV })).toBe('blob');
    expect(storageDriver({ ...ENV, STORAGE_DRIVER: 'gcs' })).toBe('gcs');
    expect(storageDriver({ STORAGE_DRIVER: 'gcs' })).toBe('blob');
  });
});

describe('auth senza chiavi', () => {
  it('OIDC Vercel → STS → impersonazione, poi token in cache', async () => {
    const cfg = must(gcpConfig());
    const deps = {
      oidcToken: async () => 'vercel-oidc-jwt',
      fetchImpl: (async (input: RequestInfo | URL, init?: RequestInit) => {
        calls.push({ url: String(input), init });
        return String(input).includes('sts.')
          ? json({ access_token: 'federated' })
          : json({
              accessToken: 'sa-token',
              expireTime: new Date(Date.now() + 3_600_000).toISOString(),
            });
      }) as typeof fetch,
    };
    expect(await gcpAccessToken(cfg, deps)).toBe('sa-token');
    expect(await gcpAccessToken(cfg, deps)).toBe('sa-token');
    expect(calls).toHaveLength(2);
    const sts = JSON.parse(String(must(must(calls[0]).init).body));
    expect(sts.subjectToken).toBe('vercel-oidc-jwt');
    expect(sts.audience).toBe(
      '//iam.googleapis.com/projects/1073451228412/locations/global/workloadIdentityPools/vercel/providers/vercel',
    );
    expect(must(calls[1]).url).toContain(encodeURIComponent(ENV.GCP_SERVICE_ACCOUNT));
    expect(new Headers(must(must(calls[1]).init).headers).get('authorization')).toBe(
      'Bearer federated',
    );
  });

  it('un errore di Google non espone il corpo della risposta', async () => {
    const cfg = must(gcpConfig());
    const p = gcpAccessToken(cfg, {
      oidcToken: async () => 'x',
      fetchImpl: (async () => new Response('segreto-nel-corpo', { status: 403 })) as typeof fetch,
    });
    await expect(p).rejects.toThrow('HTTP 403');
    await expect(p).rejects.not.toThrow(/segreto/);
  });
});

describe('chiavi e URL', () => {
  it('riconosce solo il nostro bucket, con host esatto', () => {
    expect(gcs.gcsKeyFromUrl('https://storage.googleapis.com/solco_bucket/a/b%20c.mp3')).toBe(
      'a/b c.mp3',
    );
    expect(gcs.gcsKeyFromUrl('https://storage.googleapis.com/altro_bucket/a.mp3')).toBeNull();
    expect(
      gcs.gcsKeyFromUrl('https://storage.googleapis.com.evil.com/solco_bucket/a.mp3'),
    ).toBeNull();
    expect(gcs.gcsKeyFromUrl('http://storage.googleapis.com/solco_bucket/a.mp3')).toBeNull();
    expect(gcs.gcsKeyFromUrl('https://storage.googleapis.com:8443/solco_bucket/a.mp3')).toBeNull();
    expect(gcs.gcsKeyFromUrl('https://u:p@storage.googleapis.com/solco_bucket/a.mp3')).toBeNull();
    // "..": il parser URL lo risolve; uscire dal bucket non porta mai a una chiave valida.
    expect(
      gcs.gcsKeyFromUrl('https://storage.googleapis.com/solco_bucket/%2E%2E/altro/x'),
    ).toBeNull();
    expect(isOwnStorageUrl('https://abc.public.blob.vercel-storage.com/x.mp3')).toBe(true);
    expect(isOwnStorageUrl('https://storage.googleapis.com/altro_bucket/x.mp3')).toBe(false);
  });

  it('vecchi URL Vercel Blob e pathname codificati portano alla stessa chiave', () => {
    expect(gcs.toObjectKey('https://s.private.blob.vercel-storage.com/Rock/A%20-%20B.mp3')).toBe(
      'Rock/A - B.mp3',
    );
    expect(gcs.toObjectKey('Rock/A%20-%20B.mp3')).toBe('Rock/A - B.mp3');
    expect(gcs.toObjectKey('diritti.json')).toBe('diritti.json');
    expect(() => gcs.toObjectKey('https://example.com/x.mp3')).toThrow();
  });

  it('suffisso casuale prima dell’estensione, cartella invariata', () => {
    expect(gcs.withRandomSuffix('public-uploads/brano.mp3', 'AbC123')).toBe(
      'public-uploads/brano-AbC123.mp3',
    );
    expect(gcs.withRandomSuffix('ios-app/Solco', 'x9')).toBe('ios-app/Solco-x9');
  });
});

describe('API compatibile con @vercel/blob', () => {
  it('head: metadati con etag = generation; 404 → BlobNotFoundError', async () => {
    handler = (url) =>
      url.includes('nope')
        ? new Response('', { status: 404 })
        : json({
            name: 'diritti.json',
            size: '12',
            contentType: 'application/json',
            generation: '42',
            updated: '2026-12-01T10:00:00Z',
          });
    const meta = await gcs.head('diritti.json');
    expect(meta).toMatchObject({ size: 12, pathname: 'diritti.json', etag: '42' });
    expect(meta.url).toBe('https://storage.googleapis.com/solco_bucket/diritti.json');
    expect(new Headers(must(must(calls.at(-1)).init).headers).get('authorization')).toBe(
      'Bearer sa-token',
    );
    await expect(gcs.head('nope.json')).rejects.toBeInstanceOf(BlobNotFoundError);
  });

  it('get: null se manca, Range inoltrato, dimensione totale dal content-range', async () => {
    handler = (url, init) => {
      if (url.includes('manca')) return new Response('', { status: 404 });
      expect(new Headers(init?.headers).get('range')).toBe('bytes=0-3');
      return new Response('ciao', {
        status: 206,
        headers: {
          'content-type': 'audio/mpeg',
          'content-range': 'bytes 0-3/100',
          'x-goog-generation': '7',
        },
      });
    };
    expect(await gcs.get('manca.mp3', { access: 'private' })).toBeNull();
    const r = await gcs.get('Rock/A%20B.mp3', {
      access: 'private',
      headers: { range: 'bytes=0-3' },
    });
    expect(must(calls.at(-1)).url).toBe(`${API}/${encodeURIComponent('Rock/A B.mp3')}?alt=media`);
    expect(r?.statusCode).toBe(200);
    expect(r?.blob).toMatchObject({ size: 100, contentType: 'audio/mpeg', etag: '7' });
    expect(await new Response(must(r).stream).text()).toBe('ciao');
  });

  it('put: sola creazione, CAS con ifMatch e messaggi d’errore di Vercel Blob', async () => {
    handler = (url) => {
      const q = new URL(url).searchParams;
      if (q.get('ifGenerationMatch') === '0' && url.includes('name') === false)
        return new Response('', { status: 412 });
      if (q.get('ifGenerationMatch') === '5') return new Response('', { status: 412 });
      return json({
        name: 'diritti.json',
        size: '2',
        contentType: 'application/json',
        generation: '6',
      });
    };
    const ok = await gcs.put('diritti.json', '{}', {
      contentType: 'application/json',
      allowOverwrite: true,
      ifMatch: '9',
    });
    expect(ok.etag).toBe('6');
    expect(new URL(must(calls.at(-1)).url).searchParams.get('ifGenerationMatch')).toBe('9');
    await expect(
      gcs.put('diritti.json', '{}', {
        contentType: 'application/json',
        allowOverwrite: true,
        ifMatch: '5',
      }),
    ).rejects.toBeInstanceOf(BlobPreconditionFailedError);

    handler = () => new Response('', { status: 412 });
    await expect(gcs.put('a.lrc', 'x', { contentType: 'text/plain' })).rejects.toThrow(
      /already exists/,
    );
    expect(new URL(must(calls.at(-1)).url).searchParams.get('ifGenerationMatch')).toBe('0');
  });

  it('put con suffisso casuale: multipart con metadati e chiave nuova', async () => {
    handler = (url, init) => {
      const body = String(Buffer.from(must(init).body as Buffer));
      const meta = JSON.parse(must(must(body.split('\r\n\r\n')[1]).split('\r\n')[0]));
      return json({ name: meta.name, size: '3', contentType: meta.contentType, generation: '1' });
    };
    const r = await gcs.put('public-uploads/telegram/canzone.mp3', Buffer.from('mp3'), {
      contentType: 'audio/mpeg',
      addRandomSuffix: true,
      cacheControlMaxAge: 60,
    });
    expect(r.pathname).toMatch(/^public-uploads\/telegram\/canzone-[A-Za-z0-9]{10,20}\.mp3$/);
    expect(String(Buffer.from(must(must(calls.at(-1)).init).body as Buffer))).toContain(
      '"cacheControl":"private, max-age=60"',
    );
  });

  it('del: più oggetti, un 404 non è un errore', async () => {
    handler = (url) =>
      url.includes('sparito')
        ? new Response('', { status: 404 })
        : new Response(null, { status: 204 });
    await gcs.del(['a.mp3', 'https://storage.googleapis.com/solco_bucket/sparito.mp3']);
    expect(calls.filter((c) => c.init?.method === 'DELETE')).toHaveLength(2);
  });

  it('list: pagine con cursore, formato di Vercel Blob', async () => {
    handler = (url) => {
      const q = new URL(url).searchParams;
      expect(q.get('prefix')).toBe('ios-app/');
      return json({
        items: [
          {
            name: 'ios-app/current.json',
            size: '10',
            generation: '3',
            updated: '2026-12-01T10:00:00Z',
          },
        ],
        nextPageToken: 'pagina2',
      });
    };
    const r = await gcs.list({ prefix: 'ios-app/', limit: 200 });
    expect(r.hasMore).toBe(true);
    expect(r.cursor).toBe('pagina2');
    expect(r.blobs[0]).toMatchObject({ pathname: 'ios-app/current.json', size: 10, etag: '3' });
  });
});

describe('URL firmati V4 (signBlob, nessuna chiave)', () => {
  it('lettura: firma la stringa canonica e vincola host e scadenza', async () => {
    const url = await gcs.signedReadUrl('https://storage.googleapis.com/solco_bucket/a/b c.mp3', {
      expiresInSeconds: 600,
      download: 'Brano bello.mp3',
    });
    const u = new URL(url);
    expect(u.origin + u.pathname).toBe('https://storage.googleapis.com/solco_bucket/a/b%20c.mp3');
    expect(u.searchParams.get('X-Goog-Algorithm')).toBe('GOOG4-RSA-SHA256');
    expect(u.searchParams.get('X-Goog-Expires')).toBe('600');
    expect(u.searchParams.get('X-Goog-SignedHeaders')).toBe('host');
    expect(u.searchParams.get('X-Goog-Credential')).toMatch(
      /^solco-storage@p\.iam\.gserviceaccount\.com\/\d{8}\/auto\/storage\/goog4_request$/,
    );
    expect(u.searchParams.get('X-Goog-Signature')).toBe(Buffer.from('firma').toString('hex'));
    // La stringa firmata contiene l'hash della richiesta canonica (GET, percorso, query ordinata).
    const signCall = must(calls.find((c) => c.url.endsWith(':signBlob')));
    const toSign = Buffer.from(
      JSON.parse(String(must(signCall.init).body)).payload,
      'base64',
    ).toString();
    const [algo, stamp, scope, hash] = toSign.split('\n');
    expect(algo).toBe('GOOG4-RSA-SHA256');
    expect(scope).toBe(`${must(stamp).slice(0, 8)}/auto/storage/goog4_request`);
    const query = must(url.split('?')[1]).replace(/&X-Goog-Signature=.*/, '');
    const canonical = [
      'GET',
      '/solco_bucket/a/b%20c.mp3',
      query,
      'host:storage.googleapis.com\n',
      'host',
      'UNSIGNED-PAYLOAD',
    ].join('\n');
    expect(hash).toBe(createHash('sha256').update(canonical).digest('hex'));
  });

  it('upload: tipo, dimensione massima e sola creazione negli header firmati', async () => {
    const r = await gcs.signedUploadUrl('public-uploads/x-Ab1.mp3', {
      contentType: 'audio/mpeg',
      maxBytes: 1000,
    });
    expect(r.headers).toEqual({
      'content-type': 'audio/mpeg',
      'x-goog-content-length-range': '0,1000',
      'x-goog-if-generation-match': '0',
    });
    expect(new URL(r.url).searchParams.get('X-Goog-SignedHeaders')).toBe(
      'content-type;host;x-goog-content-length-range;x-goog-if-generation-match',
    );
  });
});
