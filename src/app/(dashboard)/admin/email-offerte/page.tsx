// @polsia:user-owned — pagina /admin/email-offerte: planner delle e-mail di offerta agli utenti
// registrati. Il layout /admin verifica il ruolo; le route /api/admin/offer-emails ricontrollano.
import type { Metadata } from 'next';
import { OfferEmailPlanner } from '@/components/custom/admin/offer-email-planner';

export const metadata: Metadata = {
  title: 'E-mail di offerta — Amministrazione Solco',
  description: 'Programma le e-mail di offerta per gli utenti già registrati.',
};

export default function OfferEmailsAdminPage() {
  return <OfferEmailPlanner />;
}
