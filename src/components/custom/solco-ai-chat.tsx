// @polsia:user-owned — chat di «Solco AI» (/ai). Solo Premium: gli ospiti vedono «Accedi», gli
// account Free l'invito a Premium; nessuna richiesta parte per loro. Le risposte arrivano da
// Claude tramite il Claude bridge (POST /api/claude-bridge).
'use client';

import Link from 'next/link';
import { type FormEvent, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Textarea } from '@/components/ui/textarea';
import { apiFetch } from '@/lib/api-client';
import {
  BRIDGE_HISTORY_MAX,
  BRIDGE_MESSAGE_MAX,
  BridgeChatResponseSchema,
  type BridgeMessage,
  type BridgeStatus,
  BridgeStatusSchema,
} from '@/lib/contracts/claude-bridge';

function errorMessage(err: unknown): string {
  const cause = err instanceof Error ? err.cause : null;
  if (cause && typeof cause === 'object') {
    const c = cause as { message?: unknown; errors?: { message?: unknown } };
    if (typeof c.errors?.message === 'string') return c.errors.message;
    if (typeof c.message === 'string') return c.message;
  }
  return 'Solco AI non ha risposto. Riprova.';
}

function Gate({ status }: { status: BridgeStatus }) {
  if (!status.signedIn) {
    return (
      <div className="space-y-3">
        <p className="text-muted-foreground">
          Accedi con il tuo account Premium per usare Solco AI.
        </p>
        <Button asChild>
          <Link href="/login?callbackURL=%2Fai">Accedi</Link>
        </Button>
      </div>
    );
  }
  if (!status.premium) {
    return (
      <div className="space-y-3">
        <p className="text-muted-foreground">
          Solco AI è incluso negli abbonamenti Premium. Passa a Premium per chiedere a Claude di
          musica, artisti e playlist.
        </p>
        <Button asChild>
          <Link href="/piani">Scopri Premium</Link>
        </Button>
      </div>
    );
  }
  return <p className="text-muted-foreground">Solco AI non è ancora attivo. Riprova più tardi.</p>;
}

export function SolcoAiChat() {
  const [status, setStatus] = useState<BridgeStatus | null>(null);
  const [messages, setMessages] = useState<BridgeMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    apiFetch('/api/claude-bridge', { schema: BridgeStatusSchema })
      .then(setStatus)
      .catch(() => setStatus({ enabled: false, signedIn: false, premium: false }));
  }, []);

  useEffect(() => {
    if (messages.length > 0) endRef.current?.scrollIntoView({ block: 'end' });
  }, [messages]);

  async function send(event: FormEvent) {
    event.preventDefault();
    const text = draft.trim();
    if (!text || sending) return;
    const next: BridgeMessage[] = [...messages, { role: 'user', content: text }];
    setMessages(next);
    setDraft('');
    setSending(true);
    try {
      const { reply } = await apiFetch('/api/claude-bridge', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ messages: next.slice(-BRIDGE_HISTORY_MAX) }),
        schema: BridgeChatResponseSchema,
      });
      setMessages([...next, { role: 'assistant', content: reply }]);
    } catch (err) {
      // Give the message back so it can be resent.
      setMessages(messages);
      setDraft(text);
      toast.error(errorMessage(err));
    } finally {
      setSending(false);
    }
  }

  const ready = status?.enabled && status.signedIn && status.premium;

  return (
    <main className="mx-auto w-full max-w-3xl px-4 py-10">
      <Card>
        <CardHeader>
          <CardTitle>Solco AI</CardTitle>
          <CardDescription>
            Chiedi a Claude di musica, artisti, generi e playlist. Incluso in Premium.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {status === null ? (
            <p className="text-muted-foreground">Caricamento…</p>
          ) : !ready ? (
            <Gate status={status} />
          ) : (
            <>
              {messages.length > 0 && (
                <ol className="space-y-3" aria-live="polite">
                  {messages.map((m, i) => (
                    <li
                      // biome-ignore lint/suspicious/noArrayIndexKey: append-only transcript.
                      key={i}
                      className={
                        m.role === 'user'
                          ? 'ml-8 rounded-lg bg-primary px-3 py-2 text-primary-foreground'
                          : 'mr-8 rounded-lg bg-muted px-3 py-2'
                      }
                    >
                      <span className="sr-only">{m.role === 'user' ? 'Tu: ' : 'Solco AI: '}</span>
                      <p className="whitespace-pre-wrap break-words">{m.content}</p>
                    </li>
                  ))}
                  {sending && (
                    <li className="mr-8 rounded-lg bg-muted px-3 py-2 text-muted-foreground">
                      Solco AI sta scrivendo…
                    </li>
                  )}
                </ol>
              )}
              <div ref={endRef} />
              <form onSubmit={send} className="space-y-3">
                <label htmlFor="solco-ai-message" className="sr-only">
                  Messaggio per Solco AI
                </label>
                <Textarea
                  id="solco-ai-message"
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      e.currentTarget.form?.requestSubmit();
                    }
                  }}
                  maxLength={BRIDGE_MESSAGE_MAX}
                  rows={3}
                  placeholder="Es. Consigliami album jazz per iniziare"
                  disabled={sending}
                />
                <div className="flex gap-2">
                  <Button type="submit" disabled={sending || !draft.trim()}>
                    {sending ? 'Invio…' : 'Invia'}
                  </Button>
                  {messages.length > 0 && (
                    <Button
                      type="button"
                      variant="outline"
                      disabled={sending}
                      onClick={() => setMessages([])}
                    >
                      Nuova conversazione
                    </Button>
                  )}
                </div>
              </form>
            </>
          )}
        </CardContent>
      </Card>
    </main>
  );
}
