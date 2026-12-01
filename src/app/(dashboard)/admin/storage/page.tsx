// @polsia:user-owned — pagina admin «Storage»: migrazione dei file da Vercel Blob a Google Cloud.
import type { Metadata } from 'next';
import { StorageMigrationPanel } from '@/components/custom/admin/storage-migration-panel';

export const metadata: Metadata = {
  title: 'Storage — Amministrazione Solco',
  description: 'Copia i file da Vercel Blob al bucket Google Cloud Storage di Solco.',
};

export default function AdminStoragePage() {
  return <StorageMigrationPanel />;
}
