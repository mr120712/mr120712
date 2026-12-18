// @polsia:user-owned — pagina admin «Firestore»: collegamento al database Firebase accanto a Postgres.
import type { Metadata } from 'next';
import { FirestorePanel } from '@/components/custom/admin/firestore-panel';

export const metadata: Metadata = {
  title: 'Firestore — Amministrazione Solco',
  description: 'Stato e verifica del collegamento al database Firestore di Solco.',
};

export default function AdminFirestorePage() {
  return <FirestorePanel />;
}
