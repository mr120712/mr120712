// @polsia:user-owned — pannello /admin/storage: migrazione Vercel Blob → Google Cloud Storage.
// 1) prova a vuoto (conta i file da copiare), 2) copia a lotti finché finisce (riprende dal
// cursore), 3) aggiorna i riferimenti (prima in prova). Nulla viene cancellato da Vercel Blob.
'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { apiFetch } from '@/lib/api-client';
import {
  type StorageCopyBatch,
  StorageCopyBatchSchema,
  type StorageMigrationStatus,
  StorageMigrationStatusSchema,
  type StorageRewrite,
  StorageRewriteSchema,
} from '@/lib/contracts/storage-migration';

const ENDPOINT = '/api/admin/storage/migrate';

/** Il messaggio della route (apiFetch mette il corpo della risposta in `cause`). */
function errorText(error: unknown, fallback: string): string {
  const cause =
    error instanceof Error ? (error.cause as { message?: unknown } | undefined) : undefined;
  if (cause && typeof cause.message === 'string' && cause.message) return cause.message;
  if (error instanceof Error && error.message) return `${fallback} (${error.message})`;
  return fallback;
}

type Totals = {
  dryRun: boolean;
  batches: number;
  scanned: number;
  copied: number;
  skipped: number;
  bytes: number;
  failures: StorageCopyBatch['failures'];
  done: boolean;
};

function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
}

export function StorageMigrationPanel() {
  const [status, setStatus] = useState<StorageMigrationStatus | null>(null);
  const [totals, setTotals] = useState<Totals | null>(null);
  const [rewrite, setRewrite] = useState<StorageRewrite | null>(null);
  const [busy, setBusy] = useState(false);
  const [lastError, setLastError] = useState<string | null>(null);
  const stop = useRef(false);

  const load = useCallback(async () => {
    try {
      setStatus(await apiFetch(ENDPOINT, { schema: StorageMigrationStatusSchema }));
    } catch {
      toast.error('Stato della migrazione non disponibile.');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function runCopy(dryRun: boolean) {
    setBusy(true);
    setLastError(null);
    stop.current = false;
    const sum: Totals = {
      dryRun,
      batches: 0,
      scanned: 0,
      copied: 0,
      skipped: 0,
      bytes: 0,
      failures: [],
      done: false,
    };
    let cursor: string | null = null;
    try {
      while (!stop.current) {
        const batch: StorageCopyBatch = await apiFetch(ENDPOINT, {
          method: 'POST',
          body: JSON.stringify({ action: 'copy', cursor, dryRun }),
          schema: StorageCopyBatchSchema,
        });
        sum.batches += 1;
        sum.scanned += batch.scanned;
        sum.copied += batch.copied;
        sum.skipped += batch.skipped;
        sum.bytes += batch.bytes;
        sum.failures = [...sum.failures, ...batch.failures].slice(0, 50);
        sum.done = batch.done;
        setTotals({ ...sum });
        if (batch.done) break;
        cursor = batch.cursor;
      }
      toast.success(
        sum.done
          ? dryRun
            ? `Prova finita: ${sum.copied} file da copiare (${formatBytes(sum.bytes)}).`
            : `Copia finita: ${sum.copied} file copiati, ${sum.skipped} già presenti.`
          : 'Copia fermata: riprendi quando vuoi (i file già copiati si saltano).',
      );
    } catch (error) {
      const text = errorText(error, 'Un lotto non è riuscito');
      setLastError(text);
      toast.error(`${text} — riavvia: i file già copiati si saltano.`);
    } finally {
      setBusy(false);
      void load();
    }
  }

  async function runRewrite(dryRun: boolean) {
    setBusy(true);
    try {
      const result = await apiFetch(ENDPOINT, {
        method: 'POST',
        body: JSON.stringify({ action: 'rewrite', dryRun }),
        schema: StorageRewriteSchema,
      });
      setRewrite(result);
      toast.success(
        dryRun
          ? `Prova: ${result.uploads.rewritten} brani pronti, ${result.uploads.missing.length} ancora da copiare.`
          : `Riferimenti aggiornati: ${result.uploads.rewritten} brani.`,
      );
    } catch (error) {
      const text = errorText(error, 'Aggiornamento dei riferimenti non riuscito');
      setLastError(text);
      toast.error(text);
    } finally {
      setBusy(false);
      void load();
    }
  }

  return (
    <section className="mx-auto grid w-full max-w-3xl gap-6 px-4 py-8">
      <header className="grid gap-2">
        <h1 className="text-2xl font-semibold">Storage: Vercel Blob → Google Cloud</h1>
        <p className="text-sm text-muted-foreground">
          Copia i file nel bucket privato di Solco senza cancellare nulla da Vercel Blob. Il sito
          passa a Google Cloud solo quando la variabile STORAGE_DRIVER su Vercel vale «gcs».
        </p>
      </header>

      <article className="grid gap-1 rounded-xl border border-border bg-card p-5 text-sm">
        {status ? (
          <>
            <p>
              Configurazione: <strong>{status.configured ? 'pronta' : 'incompleta'}</strong> ·
              storage in uso:{' '}
              <strong>{status.driver === 'gcs' ? 'Google Cloud' : 'Vercel Blob'}</strong>
            </p>
            <p>
              Brani della libreria pubblica: {status.uploadsOnGcs} su Google Cloud,{' '}
              {status.uploadsOnBlob} ancora su Vercel Blob.
            </p>
          </>
        ) : (
          <p className="text-muted-foreground">Caricamento dello stato…</p>
        )}
      </article>

      {lastError ? (
        <p
          role="alert"
          className="rounded-xl border border-destructive p-4 text-sm text-destructive"
        >
          Ultimo errore: {lastError}
        </p>
      ) : null}

      <article className="grid gap-3 rounded-xl border border-border bg-card p-5">
        <h2 className="font-semibold">1–2. Copia dei file</h2>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" disabled={busy} onClick={() => void runCopy(true)}>
            Prova a vuoto
          </Button>
          <Button disabled={busy} onClick={() => void runCopy(false)}>
            Copia i file
          </Button>
          <Button
            variant="ghost"
            disabled={!busy}
            onClick={() => {
              stop.current = true;
            }}
          >
            Ferma
          </Button>
        </div>
        {totals ? (
          <div className="grid gap-1 text-sm" aria-live="polite">
            <p>
              {totals.dryRun ? 'Prova' : 'Copia'} · lotti {totals.batches} · esaminati{' '}
              {totals.scanned} · {totals.dryRun ? 'da copiare' : 'copiati'} {totals.copied} (
              {formatBytes(totals.bytes)}) · già presenti {totals.skipped}
              {totals.done ? ' · finito' : ''}
            </p>
            {totals.failures.length > 0 ? (
              <ul className="list-disc pl-5 text-destructive">
                {totals.failures.map((f) => (
                  <li key={`${f.pathname}-${f.reason}`}>
                    {f.pathname}: {f.reason}
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        ) : null}
      </article>

      <article className="grid gap-3 rounded-xl border border-border bg-card p-5">
        <h2 className="font-semibold">3. Riferimenti</h2>
        <p className="text-sm text-muted-foreground">
          Dopo la copia completa: i brani caricati dagli utenti e l’app iOS puntano agli oggetti su
          Google Cloud (solo quelli già copiati e verificati).
        </p>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" disabled={busy} onClick={() => void runRewrite(true)}>
            Prova
          </Button>
          <Button disabled={busy} onClick={() => void runRewrite(false)}>
            Aggiorna i riferimenti
          </Button>
        </div>
        {rewrite ? (
          <p className="text-sm" aria-live="polite">
            {rewrite.dryRun ? 'Prova' : 'Fatto'}: {rewrite.uploads.rewritten}/
            {rewrite.uploads.total} brani · mancanti {rewrite.uploads.missing.length} · app iOS:{' '}
            {rewrite.iosRecord}
          </p>
        ) : null}
      </article>
    </section>
  );
}
