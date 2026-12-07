// @polsia:user-owned — pagina /disiscrizione: arriva dal link in fondo alle e-mail di offerta.
// Non è indicizzata. La scelta si salva solo col bottone (POST), mai aprendo il link.
import type { Metadata } from 'next';
import { Suspense } from 'react';
import { OfferUnsubscribe } from '@/components/custom/offer-unsubscribe';

export const metadata: Metadata = {
  title: 'Disiscrizione dalle offerte',
  description: 'Scegli se ricevere le e-mail di offerta di Solco.',
  robots: { index: false, follow: false },
};

export default function UnsubscribePage() {
  return (
    <main className="mx-auto flex min-h-[60vh] w-full max-w-md items-center px-4 py-12">
      <Suspense fallback={null}>
        <OfferUnsubscribe />
      </Suspense>
    </main>
  );
}
