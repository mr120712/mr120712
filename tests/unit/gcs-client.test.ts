// @polsia:user-owned — client Google Cloud Storage: configurazione, JWT dell'account di servizio,
// richieste all'API JSON (server finto, nessuna rete reale).
// @vitest-environment node
import { createVerify, generateKeyPairSync } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import {
  createGcsClient,
  GcsError,
  gcsConfig,
  resetGcsTokenCache,
  serviceAccountJwt,
} from '@/lib/storage/gcs.server';

const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const PEM = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
const KEY_JSON = JSON.stringify({
  client_email: 'solco@p.iam.gserviceaccount.com',
  private_key: PEM,
});
const CONFIG = {
  bucket: 'solco-media',
  clientEmail: 'solco@p.iam.gserviceaccount.com',
  privateKey: PEM,
};

beforeEach(() => resetGcsTokenCache());

describe('configurazione', () => {
  it('legge bucket e chiave (anche in base64 o con \\n letterali)', () => {
    expect(gcsConfig({ GCS_BUCKET: 'solco-media', GCS_SERVICE_ACCOUNT_JSON: KEY_JSON })).toEqual(
      CONFIG,
    );
    expect(
      gcsConfig({
        GCS_BUCKET: 'solco-media',
        GCS_SERVICE_ACCOUNT_JSON: Buffer.from(KEY_JSON).toString('base64'),
      }),
    ).toEqual(CONFIG);
    const escaped = JSON.stringify({
      client_email: CONFIG.clientEmail,
      private_key: PEM.replace(/\n/g, '\\n'),
    });
    expect(
      gcsConfig({ GCS_BUCKET: 'solco-media', GCS_SERVICE_ACCOUNT_JSON: escaped })?.privateKey,
    ).toBe(PEM);
  });

  it('il bucket di Solco (solco_bucket, con trattino basso) è valido', () => {
    expect(
      gcsConfig({ GCS_BUCKET: 'solco_bucket', GCS_SERVICE_ACCOUNT_JSON: KEY_JSON })?.bucket,
    ).toBe('solco_bucket');
  });

  it('senza bucket o chiave valida → null (il sito resta su Vercel Blob)', () => {
    expect(gcsConfig({})).toBeNull();
    expect(gcsConfig({ GCS_BUCKET: 'solco-media' })).toBeNull();
    expect(
      gcsConfig({ GCS_BUCKET: 'solco-media', GCS_SERVICE_ACCOUNT_JSON: '{"x":1}' }),
    ).toBeNull();
    expect(gcsConfig({ GCS_BUCKET: 'Bad Bucket!', GCS_SERVICE_ACCOUNT_JSON: KEY_JSON })).toBeNull();
  });
});

describe('JWT dell’account di servizio', () => {
  it('firmato RS256 e verificabile con la chiave pubblica', () => {
    const jwt = serviceAccountJwt(CONFIG, 1_800_000_000);
    const [h, c, sig] = jwt.split('.');
    const verify = createVerify('RSA-SHA256');
    verify.update(`${h}.${c}`);
    expect(verify.verify(publicKey, Buffer.from(sig ?? '', 'base64url'))).toBe(true);
    const claims = JSON.parse(Buffer.from(c ?? '', 'base64url').toString());
    expect(claims).toMatchObject({
      iss: CONFIG.clientEmail,
      aud: 'https://oauth2.googleapis.com/token',
      iat: 1_800_000_000,
      exp: 1_800_003_600,
    });
    expect(claims.scope).toContain('devstorage.read_write');
  });
});

type Call = { url: string; init?: RequestInit };

function fakeGoogle(routes: (call: Call) => Response | undefined) {
  const calls: Call[] = [];
  const fetchImpl = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    const call = { url: String(url), init };
    calls.push(call);
    if (call.url === 'https://oauth2.googleapis.com/token') {
      return Response.json({ access_token: 'tok-1', expires_in: 3600 });
    }
    return routes(call) ?? new Response('not found', { status: 404 });
  }) as unknown as typeof fetch;
  return { calls, client: createGcsClient(CONFIG, { fetchImpl, now: () => 1_800_000_000_000 }) };
}

describe('API JSON', () => {
  it('stat/read/list con il token, null per un oggetto assente', async () => {
    const g = fakeGoogle((c) => {
      if (c.url.endsWith('/o/Pop%2FCanzone.mp3')) {
        return Response.json({ name: 'Pop/Canzone.mp3', size: '3', generation: '7' });
      }
      if (c.url.endsWith('/o/Pop%2FCanzone.mp3?alt=media')) {
        return new Response('abc', { status: 206, headers: { 'content-range': 'bytes 0-2/3' } });
      }
      if (c.url.includes('/o?')) {
        return Response.json({ items: [{ name: 'a.mp3', size: '1', generation: '1' }] });
      }
      return undefined;
    });
    expect(await g.client.stat('Pop/Canzone.mp3')).toMatchObject({ generation: '7' });
    expect(await g.client.stat('manca.mp3')).toBeNull();
    const part = await g.client.read('Pop/Canzone.mp3', { range: 'bytes=0-2' });
    expect(part?.status).toBe(206);
    expect(await part?.text()).toBe('abc');
    expect((await g.client.list({ prefix: 'public-uploads/' })).items).toHaveLength(1);
    // Un solo token per tutte le chiamate (in memoria).
    expect(g.calls.filter((c) => c.url.includes('oauth2')).length).toBe(1);
    const authed = g.calls.filter((c) => !c.url.includes('oauth2'));
    for (const c of authed) {
      expect(new Headers(c.init?.headers).get('authorization')).toBe('Bearer tok-1');
    }
    expect(authed.find((c) => c.url.includes('alt=media'))?.init?.headers).toBeDefined();
    expect(
      new Headers(authed.find((c) => c.url.includes('alt=media'))?.init?.headers).get('range'),
    ).toBe('bytes=0-2');
    expect(g.calls.some((c) => c.url.includes('prefix=public-uploads%2F'))).toBe(true);
  });

  it('write multipart con metadati e precondizione; 412 → GcsError', async () => {
    const g = fakeGoogle((c) => {
      if (c.url.includes('/upload/') && c.url.includes('ifGenerationMatch=0')) {
        return new Response('', { status: 412 });
      }
      if (c.url.includes('/upload/'))
        return Response.json({ name: 'x.json', size: '2', generation: '9' });
      return undefined;
    });
    const out = await g.client.write('x.json', '{}', {
      contentType: 'application/json',
      metadata: { vercelEtag: '"e1"' },
      ifGenerationMatch: '8',
    });
    expect(out.generation).toBe('9');
    const call = g.calls.find((c) => c.url.includes('/upload/'));
    expect(call?.url).toContain('uploadType=multipart');
    expect(call?.url).toContain('ifGenerationMatch=8');
    const body = Buffer.from(call?.init?.body as Uint8Array).toString();
    expect(body).toContain('"name":"x.json"');
    expect(body).toContain('"vercelEtag":"\\"e1\\""');
    expect(body).toContain('\r\n{}\r\n');
    await expect(g.client.write('x.json', '{}', { ifGenerationMatch: '0' })).rejects.toMatchObject({
      status: 412,
    });
    await expect(g.client.write('x.json', '{}', { ifGenerationMatch: '0' })).rejects.toBeInstanceOf(
      GcsError,
    );
  });

  it('remove: true se c’era, false se no; URL dell’oggetto', async () => {
    const g = fakeGoogle((c) =>
      c.init?.method === 'DELETE' && c.url.endsWith('/o/a.mp3')
        ? new Response(null, { status: 204 })
        : undefined,
    );
    expect(await g.client.remove('a.mp3')).toBe(true);
    expect(await g.client.remove('b.mp3')).toBe(false);
    expect(g.client.objectUrl('Pop/Una canzone.mp3')).toBe(
      'https://storage.googleapis.com/solco-media/Pop/Una%20canzone.mp3',
    );
  });
});
