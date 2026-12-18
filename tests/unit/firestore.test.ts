// @polsia:user-owned — client Firestore (src/lib/firestore): configurazione, codifica dei valori,
// percorsi sicuri, richieste REST con l'identità senza chiavi. Nessuna rete reale.
// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import * as fs from '@/lib/firestore/firestore.server';
import { resetGcpTokenCache } from '@/lib/storage/gcp-auth.server';

const ENV = {
  FIRESTORE_PROJECT_ID: 'future-depth-516212-r2',
  FIRESTORE_DATABASE: 'solcodatmr12',
  GCP_PROJECT_NUMBER: '1073451228412',
  GCP_WIF_POOL: 'vercel',
  GCP_WIF_PROVIDER: 'vercel',
  GCP_SERVICE_ACCOUNT: 'solco-storage@p.iam.gserviceaccount.com',
};
const DOCS =
  'https://firestore.googleapis.com/v1/projects/future-depth-516212-r2/databases/solcodatmr12/documents';

type Call = { url: string; init?: RequestInit };
let calls: Call[];
let handler: (url: string, init?: RequestInit) => Response;

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

beforeEach(() => {
  for (const [k, v] of Object.entries(ENV)) vi.stubEnv(k, v);
  resetGcpTokenCache();
  calls = [];
  handler = () => json({});
  fs.setFirestoreTestDeps({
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
      return handler(url, init);
    }) as typeof fetch,
  });
});

afterEach(() => {
  vi.unstubAllEnvs();
  fs.setFirestoreTestDeps({});
});

describe('configurazione', () => {
  it('serve progetto + GCP_*; il database predefinito è "(default)"', () => {
    expect(fs.firestoreConfig({ ...ENV, FIRESTORE_DATABASE: undefined })?.database).toBe(
      '(default)',
    );
    expect(fs.firestoreConfig({ ...ENV, FIRESTORE_PROJECT_ID: undefined })).toBeNull();
    expect(fs.firestoreConfig({ ...ENV, GCP_WIF_POOL: ' ' })).toBeNull();
  });

  it('riporta solo quali variabili ci sono, mai i valori', () => {
    const presence = fs.firestoreEnvPresence({ ...ENV, FIRESTORE_DATABASE: undefined });
    expect(presence).toEqual({
      FIRESTORE_PROJECT_ID: true,
      FIRESTORE_DATABASE: false,
      GCP_PROJECT_NUMBER: true,
      GCP_WIF_POOL: true,
      GCP_WIF_PROVIDER: true,
      GCP_SERVICE_ACCOUNT: true,
    });
    expect(JSON.stringify(presence)).not.toContain('solco-storage');
  });
});

describe('valori', () => {
  it('codifica e decodifica tutti i tipi in andata e ritorno', () => {
    const data: fs.FirestoreData = {
      n: null,
      b: true,
      i: 42,
      d: 1.5,
      s: 'ciao',
      t: new Date('2026-12-18T10:00:00.000Z'),
      a: [1, 'x'],
      m: { inner: { deep: false } },
    };
    const wire = fs.encodeFields(data);
    expect(wire.i).toEqual({ integerValue: '42' });
    expect(wire.d).toEqual({ doubleValue: 1.5 });
    expect(fs.decodeFields(wire)).toEqual(data);
  });

  it('rifiuta numeri non finiti', () => {
    expect(() => fs.encodeValue(Number.NaN)).toThrow();
  });
});

describe('percorsi', () => {
  it('accetta documenti e raccolte ben formati', () => {
    expect(fs.checkPath('utenti/abc', 'document')).toBe('utenti/abc');
    expect(fs.checkPath('utenti/abc/brani', 'collection')).toBe('utenti/abc/brani');
  });

  it('rifiuta percorsi pericolosi o del tipo sbagliato', () => {
    expect(() => fs.checkPath('utenti', 'document')).toThrow();
    expect(() => fs.checkPath('utenti/abc', 'collection')).toThrow();
    expect(() => fs.checkPath('utenti/..', 'document')).toThrow();
    expect(() => fs.checkPath('utenti/a?b', 'document')).toThrow();
    expect(() => fs.checkPath('__x__/a', 'document')).toThrow();
    expect(() => fs.checkPath('utenti//a/b', 'document')).toThrow();
  });
});

describe('richieste', () => {
  it('legge un documento con il token del service account', async () => {
    handler = () =>
      json({
        name: 'projects/p/databases/d/documents/utenti/abc',
        fields: { nome: { stringValue: 'Ada' } },
        updateTime: '2026-12-18T10:00:00Z',
      });
    const doc = await fs.getDocument('utenti/abc');
    expect(doc).toEqual({ id: 'abc', data: { nome: 'Ada' }, updateTime: '2026-12-18T10:00:00Z' });
    const last = calls.at(-1);
    expect(last?.url).toBe(`${DOCS}/utenti/abc`);
    expect(new Headers(last?.init?.headers).get('authorization')).toBe('Bearer sa-token');
    // Lo scambio del token passa da STS con il token OIDC di Vercel.
    expect(String(calls[0]?.init?.body)).toContain('vercel-oidc-jwt');
  });

  it('un documento mancante è null', async () => {
    handler = () => json({ error: { status: 'NOT_FOUND' } }, 404);
    expect(await fs.getDocument('utenti/nessuno')).toBeNull();
  });

  it('scrittura solo se assente con precondizione', async () => {
    handler = (_url, init) =>
      json({ name: 'x/utenti/abc', fields: JSON.parse(String(init?.body)).fields });
    await fs.setDocument('utenti/abc', { nome: 'Ada' }, { onlyIfMissing: true });
    const last = calls.at(-1);
    expect(last?.init?.method).toBe('PATCH');
    expect(last?.url).toBe(`${DOCS}/utenti/abc?currentDocument.exists=false`);
  });

  it('gli errori riportano solo codice e stato, mai il corpo', async () => {
    handler = () =>
      json({ error: { status: 'PERMISSION_DENIED', message: 'dettaglio segreto' } }, 403);
    const err = await fs.setDocument('utenti/abc', { a: 1 }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(fs.FirestoreError);
    expect((err as Error).message).toBe('Firestore HTTP 403 PERMISSION_DENIED');
  });

  it('incremento atomico via commit', async () => {
    await fs.incrementFields('contatori/ascolti', { totale: 1 });
    const last = calls.at(-1);
    expect(last?.url).toBe(`${DOCS}:commit`);
    const body = JSON.parse(String(last?.init?.body));
    expect(body.writes[0].transform.fieldTransforms).toEqual([
      { fieldPath: 'totale', increment: { integerValue: '1' } },
    ]);
    await expect(fs.incrementFields('contatori/x', { 'a.b': 1 })).rejects.toThrow();
  });

  it('la verifica scrive e rilegge lo stesso istante', async () => {
    let stored: unknown = null;
    handler = (_url, init) => {
      if (init?.method === 'PATCH') {
        stored = JSON.parse(String(init.body)).fields;
        return json({ name: 'x/_solco/health', fields: stored });
      }
      return json({ name: 'x/_solco/health', fields: stored });
    };
    const res = await fs.pingFirestore();
    expect(res.latencyMs).toBeGreaterThanOrEqual(0);
  });

  it('senza configurazione non parte nessuna richiesta', async () => {
    vi.stubEnv('FIRESTORE_PROJECT_ID', '');
    await expect(fs.getDocument('utenti/abc')).rejects.toBeInstanceOf(fs.FirestoreNotConfigured);
    expect(calls).toHaveLength(0);
  });
});
