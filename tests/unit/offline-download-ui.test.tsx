// @polsia:user-owned — "Scarica per offline" (UI parte 2): la playlist scarica SOLO gli elementi
// consentiti e segnala gli online-only; avanzamento; stati login/limite/dimensione; una copia
// scaricata in passato da una fonte rimossa mostra ancora i crediti salvati. Store e fetch sono finti: nessun download vero, nessun IndexedDB.
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MusicCollectionItem } from '@/lib/contracts/music';
import type { OfflineDownloadMeta } from '@/lib/contracts/offline';

const mocks = vi.hoisted(() => ({
  addDownloaded: vi.fn(),
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }),
  fetch: vi.fn(),
}));
vi.mock('@/lib/local-music', () => ({ addDownloadedTrack: mocks.addDownloaded }));
vi.mock('sonner', () => ({ toast: mocks.toast }));
vi.mock('next/link', () => ({
  default: ({ href, children }: { href: string; children: React.ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));

import { DownloadedTrackCredit } from '@/components/custom/music/downloaded-track-credit';
import {
  collectionDownloadPlan,
  downloadOne,
  type OfflineDownloadTarget,
  offlineBatchSummary,
  runOfflineDownloadBatch,
} from '@/components/custom/music/offline-download';
import { OfflineDownloadButton } from '@/components/custom/music/offline-download-button';

const OML_URL = 'https://openaudiofoundation.org/open-music-license.pdf';

const episodeMeta: OfflineDownloadMeta = {
  source: 'podcast-download',
  downloadKey: 'podcast:71~ep-71',
  title: 'Episodio uno',
  artist: 'Autrice',
  album: 'Il podcast',
  durationSeconds: 180,
  mimeType: 'audio/mpeg',
  attribution: {
    sourceName: 'Il podcast',
    sourceUrl: 'https://podcast.example/episodio-uno',
    licenseName: null,
    licenseUrl: null,
    creditLine: '© 2025 Autrice',
  },
};

/** Crediti salvati sul dispositivo con una copia scaricata in passato da una fonte rimossa. */
const legacyAttribution = {
  sourceName: 'Audius',
  sourceUrl: 'https://audius.co/artista/brano-oml',
  licenseName: 'Audius Open Music License',
  licenseUrl: OML_URL,
  creditLine: '© 2025 Artista',
};

function okResponse(meta: OfflineDownloadMeta, bytes = new Uint8Array([1, 2, 3, 4])) {
  const header = Buffer.from(JSON.stringify(meta), 'utf8').toString('base64');
  return new Response(bytes, {
    status: 200,
    headers: { 'content-type': meta.mimeType, 'x-solco-download': header },
  });
}

function errResponse(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

const episodeTarget: OfflineDownloadTarget = {
  id: 'item-episode',
  title: 'Episodio uno',
  endpoint: { kind: 'podcast', podcastId: '71', episodeKey: 'ep-71' },
};

function collectionItem(overrides: Partial<MusicCollectionItem>): MusicCollectionItem {
  return {
    id: 'x',
    source: 'youtube',
    sourceId: 'dQw4w9WgXcQ',
    title: 'Brano',
    creatorName: 'Artista',
    artworkUrl: null,
    sourceUrl: null,
    artistUrl: null,
    durationSeconds: 180,
    createdAt: '2026-11-10T00:00:00.000Z',
    expiresAt: null,
    ...overrides,
  };
}

describe('piano di download di una raccolta', () => {
  it('nessun elemento di una raccolta si scarica: YouTube, brani importati e fonte rimossa restano online, ciascuno con la sua nota', () => {
    const plan = collectionDownloadPlan([
      collectionItem({ id: 'y', source: 'youtube', sourceId: 'dQw4w9WgXcQ' }),
      collectionItem({ id: 's', source: 'song', sourceId: 'a'.repeat(32) }),
      collectionItem({ id: 'old', source: 'audius', sourceId: 'track-71' }),
    ]);
    expect(plan.downloadable).toEqual([]);
    expect(plan).not.toHaveProperty('resolvable');
    expect(plan.onlineOnly.map((item) => item.id)).toEqual(['y', 's', 'old']);
    expect(plan.onlineOnly[0]?.reason).toContain('YouTube');
    expect(plan.onlineOnly[1]?.reason).toContain('importato');
    expect(plan.onlineOnly[2]?.reason).toBe('Questo brano non è più disponibile su Solco.');
  });
});

describe('runner: scarica i soli elementi consentiti', () => {
  it('salva il brano con i metadati dell’header e segnala l’avanzamento n di m', async () => {
    mocks.addDownloaded.mockResolvedValue({ ok: true, track: { id: 'local-1' } });
    const fetcher = vi.fn(async (_url: RequestInfo | URL, _init?: RequestInit) =>
      okResponse(episodeMeta),
    );
    const progress: Array<{ processed: number; total: number }> = [];
    const second: OfflineDownloadTarget = {
      id: 'item-2',
      title: 'Secondo',
      endpoint: { kind: 'podcast', podcastId: '42', episodeKey: 'ep-1' },
    };
    const result = await runOfflineDownloadBatch([episodeTarget, second], {
      fetcher,
      addDownloaded: mocks.addDownloaded,
      onProgress: ({ processed, total }) => progress.push({ processed, total }),
    });

    expect(progress).toEqual([
      { processed: 1, total: 2 },
      { processed: 2, total: 2 },
    ]);
    expect(result.saved.map((target) => target.id)).toEqual(['item-episode', 'item-2']);
    expect(fetcher.mock.calls[0]?.[0]).toBe('/api/music/podcasts/71/episodes/ep-71/download');
    expect(fetcher.mock.calls[1]?.[0]).toBe('/api/music/podcasts/42/episodes/ep-1/download');
    // L'attribuzione con accenti/© viaggia dall'header allo store senza corrompersi.
    expect(mocks.addDownloaded).toHaveBeenCalledWith(
      expect.objectContaining({
        downloadKey: 'podcast:71~ep-71',
        source: 'podcast-download',
        title: 'Episodio uno',
        attribution: expect.objectContaining({
          creditLine: '© 2025 Autrice',
          sourceName: 'Il podcast',
        }),
      }),
    );
    expect(offlineBatchSummary(result).tone).toBe('success');
  });

  it('un brano già nella libreria conta come già presente, non come nuovo', async () => {
    mocks.addDownloaded.mockResolvedValue({ ok: false, reason: 'duplicate' });
    const result = await runOfflineDownloadBatch([episodeTarget], {
      fetcher: async () => okResponse(episodeMeta),
      addDownloaded: mocks.addDownloaded,
    });
    expect(result.already.map((target) => target.id)).toEqual(['item-episode']);
    expect(result.saved).toHaveLength(0);
  });

  it('senza login si ferma subito e chiede di accedere', async () => {
    const fetcher = vi.fn(async () =>
      errResponse(401, { error: 'unauthorized', message: 'Accesso richiesto.' }),
    );
    const result = await runOfflineDownloadBatch([episodeTarget, episodeTarget], {
      fetcher,
      addDownloaded: mocks.addDownloaded,
    });
    expect(result.stopped).toBe('login-required');
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(mocks.addDownloaded).not.toHaveBeenCalled();
    expect(offlineBatchSummary(result).message).toContain('accedere');
  });

  it('oltre il limite giornaliero riporta il messaggio del server e si ferma', async () => {
    const result = await runOfflineDownloadBatch([episodeTarget, episodeTarget], {
      fetcher: async () =>
        errResponse(429, {
          error: 'rate_limited',
          message: 'Hai raggiunto il limite di download di oggi.',
          retryAfterSeconds: 3600,
        }),
      addDownloaded: mocks.addDownloaded,
    });
    expect(result.stopped).toBe('limit-reached');
    expect(result.stopMessage).toContain('limite di download di oggi');
  });

  it('un brano oltre i 50 MB non ferma il lotto: resta tra i non riusciti', async () => {
    const result = await runOfflineDownloadBatch([episodeTarget], {
      fetcher: async () => errResponse(413, { error: 'too_large', message: '> 50 MB' }),
      addDownloaded: mocks.addDownloaded,
    });
    expect(result.stopped).toBeNull();
    expect(result.failed[0]?.message).toContain('50 MB');
  });

  it('un elemento che il server non lascia scaricare torna tra gli online-only', async () => {
    const outcome = await downloadOne(episodeTarget, {
      fetcher: async () =>
        errResponse(403, {
          error: 'not_downloadable',
          message: 'Questo episodio non è scaricabile.',
        }),
      addDownloaded: mocks.addDownloaded,
    });
    expect(outcome.status).toBe('online-only');
    if (outcome.status === 'online-only') expect(outcome.reason).toContain('scaricabile');
  });
});

const roots: Array<ReturnType<typeof createRoot>> = [];

async function render(node: React.ReactNode) {
  const container = document.createElement('div');
  const root = createRoot(container);
  roots.push(root);
  await act(async () => root.render(node));
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
  return container;
}

function findButton(container: HTMLElement, text: string) {
  return [...container.querySelectorAll<HTMLButtonElement>('button')].find((button) =>
    button.textContent?.includes(text),
  );
}

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('fetch', mocks.fetch);
  mocks.addDownloaded.mockReset();
  mocks.toast.success.mockReset();
  mocks.toast.error.mockReset();
  mocks.fetch.mockReset();
});

afterEach(async () => {
  for (const root of roots.splice(0)) await act(async () => root.unmount());
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('OfflineDownloadButton', () => {
  const plan = {
    downloadable: [episodeTarget],
    onlineOnly: [
      {
        id: 'yt',
        title: 'Video YouTube',
        reason: 'I brani di YouTube si possono solo ascoltare in streaming.',
      },
    ],
  };

  it('scarica gli elementi consentiti e mostra la nota online-only per gli altri', async () => {
    mocks.addDownloaded.mockResolvedValue({ ok: true, track: { id: 'local-1' } });
    mocks.fetch.mockResolvedValue(okResponse(episodeMeta));
    const container = await render(
      <OfflineDownloadButton label="Brani misti" plan={plan} signedIn />,
    );

    // La nota online-only cita il brano YouTube che resta in streaming.
    expect(container.textContent).toContain('Video YouTube');
    expect(container.textContent).toContain('streaming');

    const button = findButton(container, 'Scarica per offline');
    if (!button) throw new Error('Pulsante di download non trovato.');
    expect(button.getAttribute('aria-label')).toContain('Brani misti');

    await act(async () => {
      button.click();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(mocks.fetch).toHaveBeenCalledWith(
      '/api/music/podcasts/71/episodes/ep-71/download',
      expect.objectContaining({ method: 'POST' }),
    );
    expect(mocks.addDownloaded).toHaveBeenCalledTimes(1);
    expect(mocks.toast.success).toHaveBeenCalled();
    expect(container.textContent).toContain('disponibile offline');
  });

  it('senza login mostra la nota per accedere, non il pulsante di download', async () => {
    const container = await render(
      <OfflineDownloadButton label="Brani misti" plan={plan} signedIn={false} />,
    );
    expect(findButton(container, 'Scarica per offline')).toBeUndefined();
    expect(container.textContent).toContain('Accedi');
    expect(container.querySelector('a[href="/login"]')).not.toBeNull();
  });

  it('una playlist senza nulla di scaricabile lo dice chiaramente', async () => {
    const container = await render(
      <OfflineDownloadButton
        label="Solo YouTube"
        plan={{ downloadable: [], onlineOnly: plan.onlineOnly }}
        signedIn
      />,
    );
    expect(container.textContent).toContain('Nessun brano di questa playlist');
    expect(findButton(container, 'Scarica per offline')).toBeUndefined();
  });

  const notDownloadable: OfflineDownloadTarget = {
    id: 'item-episode-2',
    title: 'Episodio non scaricabile',
    endpoint: { kind: 'podcast', podcastId: '71', episodeKey: 'ep-72' },
  };

  it('dopo un lotto elenca con un motivo i candidati che il server lascia solo in streaming', async () => {
    mocks.addDownloaded.mockResolvedValue({ ok: true, track: { id: 'local-1' } });
    // ep-71 è scaricabile; ep-72 il server non lo lascia scaricare → 403 not_downloadable.
    mocks.fetch.mockImplementation(async (url: string) =>
      url === '/api/music/podcasts/71/episodes/ep-72/download'
        ? errResponse(403, {
            error: 'not_downloadable',
            message: 'Questo episodio non è scaricabile.',
          })
        : okResponse(episodeMeta),
    );
    const container = await render(
      <OfflineDownloadButton
        label="Episodi"
        plan={{ downloadable: [episodeTarget, notDownloadable], onlineOnly: [] }}
        signedIn
      />,
    );
    const button = findButton(container, 'Scarica per offline');
    if (!button) throw new Error('Pulsante di download non trovato.');
    await act(async () => {
      button.click();
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    // Uno salvato, uno riportato tra i soli-streaming: entrambi resi conto, nessuno sparito.
    expect(container.textContent).toContain('1 brano disponibile offline');
    expect(container.textContent).toContain('resta solo in streaming');
    expect(container.textContent).toContain('Episodio non scaricabile');
    expect(container.textContent).toContain('Questo episodio non è scaricabile.');
  });

  it('se il server lascia TUTTO solo in streaming, spiega perché invece del solo "Nessun brano scaricato"', async () => {
    mocks.fetch.mockResolvedValue(
      errResponse(403, {
        error: 'not_downloadable',
        message: 'Questo episodio non è scaricabile.',
      }),
    );
    const container = await render(
      <OfflineDownloadButton
        label="Episodi non scaricabili"
        plan={{ downloadable: [notDownloadable], onlineOnly: [] }}
        signedIn
      />,
    );
    const button = findButton(container, 'Scarica per offline');
    if (!button) throw new Error('Pulsante di download non trovato.');
    await act(async () => {
      button.click();
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(mocks.addDownloaded).not.toHaveBeenCalled();
    expect(container.textContent).toContain('restano solo in streaming');
    expect(container.textContent).toContain('Questo episodio non è scaricabile.');
    // Non deve restare la nota nuda e priva di spiegazione.
    expect(container.textContent).not.toContain('Nessun brano scaricato.');
  });
});

describe('DownloadedTrackCredit', () => {
  it('una copia scaricata in passato da una fonte rimossa mostra i crediti salvati, con etichette neutre', async () => {
    const container = await render(
      <DownloadedTrackCredit
        source="audius-download"
        attribution={legacyAttribution}
        title="Brano OML"
      />,
    );
    // Nessuna richiesta di rete: solo testo e link da toccare.
    expect(mocks.fetch).not.toHaveBeenCalled();
    expect(container.querySelector('img, audio, iframe')).toBeNull();
    expect(container.textContent).toContain('© 2025 Artista');
    expect(container.textContent).toContain('Audius Open Music License');
    const omlLink = container.querySelector<HTMLAnchorElement>(`a[href="${OML_URL}"]`);
    expect(omlLink?.target).toBe('_blank');
    expect(omlLink?.rel).toContain('noopener');
    expect(
      container.querySelector('a[href="https://audius.co/artista/brano-oml"]')?.textContent,
    ).toContain('Pagina originale del brano');
  });

  it('un file locale non porta nessun credito', async () => {
    const container = await render(<DownloadedTrackCredit source="local" attribution={null} />);
    expect(container.textContent).toBe('');
  });
});
