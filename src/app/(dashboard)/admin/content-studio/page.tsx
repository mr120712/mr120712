// @polsia:user-owned
import type { Metadata } from 'next';
import { AdminContentStudio } from '@/components/custom/admin/admin-content-studio';

export const metadata: Metadata = {
  title: 'Content Studio — Amministrazione Solco',
  description: 'Dai contenuti di Solco a concept, copioni e storyboard con fonti tracciabili.',
};

export default function ContentStudioPage() {
  return <AdminContentStudio />;
}
