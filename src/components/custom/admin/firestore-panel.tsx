// @polsia:user-owned — pannello /admin/firestore: stato e verifica del database Firestore (Firebase),
// usato accanto a Postgres. La verifica usa la stessa identità senza chiavi dello storage, quindi
// dice anche se il collegamento Vercel → Google Cloud funziona.
'use client';

import { CheckCircle2, CircleAlert } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { apiFetch } from '@/lib/api-client';
import {
  FirestorePingSchema,
  type FirestoreStatus,
  FirestoreStatusSchema,
} from '@/lib/contracts/firestore-status';

const ENDPOINT = '/api/admin/firestore';

function errorText(error: unknown, fallback: string): string {
  const cause =
    error instanceof Error ? (error.cause as { message?: unknown } | undefined) : undefined;
  if (cause && typeof cause.message === 'string' && cause.message) return cause.message;
  if (error instanceof Error && error.message) return `${fallback} (${error.message})`;
  return fallback;
}

export function FirestorePanel() {
  const [status, setStatus] = useState<FirestoreStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(async () => {
    try {
      setStatus(await apiFetch(ENDPOINT, { schema: FirestoreStatusSchema }));
    } catch {
      toast.error('Stato di Firestore non disponibile.');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function ping() {
    setBusy(true);
    try {
      const res = await apiFetch(ENDPOINT, {
        method: 'POST',
        body: JSON.stringify({ action: 'ping' }),
        schema: FirestorePingSchema,
      });
      const text = `Collegamento riuscito: scrittura e lettura in ${Math.round(res.latencyMs)} ms.`;
      setResult({ ok: true, text });
      toast.success(text);
    } catch (error) {
      const text = errorText(error, 'Collegamento non riuscito');
      setResult({ ok: false, text });
      toast.error(text);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="mx-auto grid w-full max-w-3xl gap-6 px-4 py-8">
      <header className="grid gap-2">
        <h1 className="text-2xl font-semibold">Firestore (Firebase)</h1>
        <p className="text-sm text-muted-foreground">
          Database Firestore accanto a Postgres, per funzioni nuove o in tempo reale. Il sito vi
          accede solo dal server, senza chiavi; i browser non possono leggerlo né scriverlo.
        </p>
      </header>

      <article className="grid gap-3 rounded-xl border border-border bg-card p-5 text-sm">
        {status ? (
          <>
            <p>
              Configurazione: <strong>{status.configured ? 'pronta' : 'incompleta'}</strong>
              {status.configured ? (
                <>
                  {' '}
                  · progetto <code>{status.projectId}</code> · database{' '}
                  <code>{status.database}</code>
                </>
              ) : null}
            </p>
            <ul className="grid gap-1" aria-label="Variabili d'ambiente viste dal server">
              {Object.entries(status.env).map(([name, present]) => (
                <li key={name} className="flex items-center gap-2">
                  {present ? (
                    <CheckCircle2 aria-hidden="true" className="size-4 text-primary" />
                  ) : (
                    <CircleAlert aria-hidden="true" className="size-4 text-destructive" />
                  )}
                  <code>{name}</code>
                  <span className="text-muted-foreground">
                    {present
                      ? 'presente'
                      : name === 'FIRESTORE_DATABASE'
                        ? 'assente (si usa «(default)»)'
                        : 'mancante'}
                  </span>
                </li>
              ))}
            </ul>
          </>
        ) : (
          <p className="text-muted-foreground">Caricamento dello stato…</p>
        )}
      </article>

      <article className="grid gap-3 rounded-xl border border-border bg-card p-5">
        <h2 className="font-semibold">Verifica del collegamento</h2>
        <p className="text-sm text-muted-foreground">
          Scrive e rilegge un documento di prova (<code>_solco/health</code>). Usa lo stesso accesso
          senza chiavi dello storage su Google Cloud.
        </p>
        <div>
          <Button disabled={busy || !status?.configured} onClick={() => void ping()}>
            {busy ? 'Verifica in corso…' : 'Verifica'}
          </Button>
        </div>
        {result ? (
          <p
            role={result.ok ? 'status' : 'alert'}
            className={result.ok ? 'text-sm' : 'text-sm text-destructive'}
          >
            {result.text}
          </p>
        ) : null}
      </article>
    </section>
  );
}
