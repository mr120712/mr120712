// @polsia:user-owned — scheda della pagina /disiscrizione: legge u e t dal link dell'e-mail e, col
// bottone, smette (o ricomincia) di ricevere le e-mail di offerta. Le e-mail di servizio
// (accesso, password) continuano ad arrivare.
'use client';

import { MailCheck, MailX } from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { apiFetch } from '@/lib/api-client';
import { OfferUnsubscribeResultSchema } from '@/lib/contracts/offer-emails';

type State = 'idle' | 'saving' | 'unsubscribed' | 'subscribed' | 'error';

export function OfferUnsubscribe() {
  const params = useSearchParams();
  const u = params.get('u') ?? '';
  const t = params.get('t') ?? '';
  const [state, setState] = useState<State>('idle');
  const [message, setMessage] = useState('');

  const submit = async (subscribe: boolean) => {
    setState('saving');
    try {
      const result = await apiFetch('/api/offer-emails/unsubscribe', {
        method: 'POST',
        body: JSON.stringify({ u, t, subscribe }),
        schema: OfferUnsubscribeResultSchema,
      });
      setState(result.subscribed ? 'subscribed' : 'unsubscribed');
    } catch (error) {
      const cause =
        error instanceof Error && typeof error.cause === 'object' && error.cause !== null
          ? (error.cause as { message?: unknown })
          : null;
      setMessage(
        typeof cause?.message === 'string' ? cause.message : 'Non è andata. Riprova tra poco.',
      );
      setState('error');
    }
  };

  if (!u || !t) {
    return (
      <Card className="w-full">
        <CardHeader>
          <CardTitle>
            <h1>Link incompleto</h1>
          </CardTitle>
          <CardDescription>
            Apri il link «Disiscriviti» che trovi in fondo all’e-mail di offerta.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Button asChild variant="outline" className="h-11">
            <Link href="/">Torna a Solco</Link>
          </Button>
        </CardContent>
      </Card>
    );
  }

  const unsubscribed = state === 'unsubscribed';
  const Icon = unsubscribed ? MailX : MailCheck;

  return (
    <Card className="w-full">
      <CardHeader>
        <Icon aria-hidden="true" className="mb-2 size-8 text-muted-foreground" />
        <CardTitle>
          <h1>
            {unsubscribed
              ? 'Fatto: niente più offerte'
              : state === 'subscribed'
                ? 'Riceverai di nuovo le offerte'
                : 'Non vuoi più ricevere offerte?'}
          </h1>
        </CardTitle>
        <CardDescription aria-live="polite">
          {unsubscribed
            ? 'Non ti manderemo più e-mail di offerta. Riceverai solo quelle necessarie per il tuo account, come il recupero della password.'
            : state === 'subscribed'
              ? 'Grazie! Ti scriveremo solo quando c’è qualcosa di interessante.'
              : 'Con un clic smetti di ricevere le e-mail di offerta di Solco. Il tuo account resta attivo.'}
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-3">
        {state === 'error' && (
          <p className="text-destructive text-sm" role="alert">
            {message}
          </p>
        )}
        {unsubscribed ? (
          <Button variant="outline" className="h-11" onClick={() => void submit(true)}>
            Ho cambiato idea: voglio le offerte
          </Button>
        ) : state !== 'subscribed' ? (
          <Button className="h-11" disabled={state === 'saving'} onClick={() => void submit(false)}>
            {state === 'saving' ? 'Salvo…' : 'Disiscrivimi dalle offerte'}
          </Button>
        ) : null}
        <Button asChild variant="ghost" className="h-11">
          <Link href="/">Torna a Solco</Link>
        </Button>
      </CardContent>
    </Card>
  );
}
