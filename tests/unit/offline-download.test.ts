// @polsia:user-owned
// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/db', () => ({ prisma: {} }));

import { OFFLINE_DOWNLOAD_META_HEADER } from '@/lib/contracts/offline';
import {
  fetchBoundedAudio,
  offlineDownloadError,
  offlineDownloadResponse,
  readBoundedBody,
  resolveDownloadMime,
} from '@/lib/music/offline-download.server';

function audioResponse(bytes: number[], contentType = 'audio/mpeg', status = 200) {
  return new Response(new Uint8Array(bytes), { status, headers: { 'content-type': contentType } });
}

// Un host che risolve a un indirizzo pubblico (nessun DNS reale nei test).
const publicResolve = async () => ['93.184.216.34'];

describe('readBoundedBody', () => {
  it('legge tutti i byte entro il tetto', async () => {
    const body = await readBoundedBody(audioResponse([1, 2, 3, 4]), 10);
    expect(body).toEqual(new Uint8Array([1, 2, 3, 4]));
  });

  it('interrompe e segnala too_large oltre il tetto', async () => {
    expect(await readBoundedBody(audioResponse([1, 2, 3]), 2)).toBe('too_large');
  });

  it('segnala error su corpo vuoto o assente', async () => {
    expect(await readBoundedBody(audioResponse([]), 10)).toBe('error');
    expect(await readBoundedBody(new Response(null, { status: 200 }), 10)).toBe('error');
  });
});

describe('fetchBoundedAudio (SSRF-safe, limitato)', () => {
  it('rifiuta un host che risolve a un indirizzo privato senza mai chiamare fetch', async () => {
    const fetcher = vi.fn();
    const result = await fetchBoundedAudio('https://cdn.example.com/ep.mp3', {
      fetcher: fetcher as unknown as typeof fetch,
      resolve: async () => ['10.0.0.5'],
    });
    expect(result).toEqual({ ok: false, reason: 'blocked_host' });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('rifiuta gli URL non HTTPS (protezione SSRF)', async () => {
    const result = await fetchBoundedAudio('http://cdn.example.com/ep.mp3', {
      resolve: publicResolve,
      fetcher: vi.fn() as unknown as typeof fetch,
    });
    expect(result).toEqual({ ok: false, reason: 'blocked_host' });
  });

  it('scarica l’audio da un host pubblico entro il tetto', async () => {
    const fetcher = vi.fn(async () => audioResponse([1, 2, 3, 4, 5]));
    const result = await fetchBoundedAudio('https://cdn.example.com/ep.mp3', {
      fetcher: fetcher as unknown as typeof fetch,
      resolve: publicResolve,
    });
    expect(result).toEqual({
      ok: true,
      bytes: new Uint8Array([1, 2, 3, 4, 5]),
      contentType: 'audio/mpeg',
    });
  });

  it('rifiuta un file più grande del tetto', async () => {
    const fetcher = vi.fn(async () => audioResponse([1, 2, 3, 4]));
    const result = await fetchBoundedAudio('https://cdn.example.com/ep.mp3', {
      maxBytes: 2,
      fetcher: fetcher as unknown as typeof fetch,
      resolve: publicResolve,
    });
    expect(result).toEqual({ ok: false, reason: 'too_large' });
  });

  it('rifiuta un contenuto che non è audio', async () => {
    const fetcher = vi.fn(async () => audioResponse([1], 'text/html'));
    const result = await fetchBoundedAudio('https://cdn.example.com/ep', {
      fetcher: fetcher as unknown as typeof fetch,
      resolve: publicResolve,
    });
    expect(result).toEqual({ ok: false, reason: 'not_audio' });
  });

  it('segue i reindirizzamenti (http→https) con la stessa protezione a ogni salto', async () => {
    const seen: string[] = [];
    const fetcher = vi.fn(async (input: URL | string) => {
      const url = input.toString();
      seen.push(url);
      if (url === 'https://redir.example.com/ep.mp3') {
        return new Response(null, {
          status: 302,
          headers: { location: 'http://cdn.example.com/final.mp3' },
        });
      }
      return audioResponse([9, 9]);
    });
    const result = await fetchBoundedAudio('https://redir.example.com/ep.mp3', {
      fetcher: fetcher as unknown as typeof fetch,
      resolve: publicResolve,
    });
    expect(result).toEqual({ ok: true, bytes: new Uint8Array([9, 9]), contentType: 'audio/mpeg' });
    expect(seen).toEqual(['https://redir.example.com/ep.mp3', 'https://cdn.example.com/final.mp3']);
  });
});

describe('resolveDownloadMime', () => {
  it('usa il content-type audio concreto', () => {
    expect(resolveDownloadMime('audio/mp4; codecs=mp4a', 'https://x/y.m4a')).toBe('audio/mp4');
  });
  it('ricade sull’estensione dell’URL quando il tipo è generico', () => {
    expect(resolveDownloadMime('application/octet-stream', 'https://x/y.m4a')).toBe('audio/mp4');
    expect(resolveDownloadMime(null, 'https://x/y.flac')).toBe('audio/flac');
  });
  it('ripiega su audio/mpeg quando non sa decidere', () => {
    expect(resolveDownloadMime(null, 'https://x/senza-estensione')).toBe('audio/mpeg');
  });
});

describe('risposte HTTP del download', () => {
  it('restituisce i byte con i metadati validati nell’header', async () => {
    const response = offlineDownloadResponse(new Uint8Array([1, 2, 3]), 'audio/mpeg', {
      source: 'podcast-download',
      downloadKey: 'podcast:42~ep-1',
      title: 'Episodio aperto',
      artist: 'Autore',
      album: 'Il podcast',
      durationSeconds: 200,
      mimeType: 'audio/mpeg',
      attribution: {
        sourceName: 'Il podcast',
        sourceUrl: 'https://podcast.example/ep-1',
        licenseName: null,
        licenseUrl: null,
        creditLine: 'Autore',
      },
    });
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('audio/mpeg');
    const header = response.headers.get(OFFLINE_DOWNLOAD_META_HEADER);
    const meta = JSON.parse(Buffer.from(header ?? '', 'base64').toString('utf8'));
    expect(meta.source).toBe('podcast-download');
    expect(meta.downloadKey).toBe('podcast:42~ep-1');
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3]));
  });

  it('costruisce un errore JSON privato con Retry-After', async () => {
    const response = offlineDownloadError('rate_limited', 'Troppo veloce.', 429, 30);
    expect(response.status).toBe(429);
    expect(response.headers.get('retry-after')).toBe('30');
    expect(response.headers.get('cache-control')).toContain('no-store');
    expect(await response.json()).toEqual({
      error: 'rate_limited',
      message: 'Troppo veloce.',
      retryAfterSeconds: 30,
    });
  });
});
