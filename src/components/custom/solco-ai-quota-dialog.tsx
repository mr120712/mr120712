'use client';

import { useEffect, useRef } from 'react';
import { SolcoProPurchase } from '@/components/custom/solco-pro-purchase';

export function SolcoAiQuotaDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = dialog.current;
    if (open && el && !el.open) el.showModal();
    if (!open && el?.open) el.close();
  }, [open]);
  return (
    <dialog ref={dialog} aria-labelledby="ai-quota-title" onClose={onClose}>
      <h2 id="ai-quota-title">Hai usato le due richieste AI gratuite di questo mese</h2>
      <p>La quota si rinnova il primo del mese. Puoi continuare con Solco Pro.</p>
      {open && <SolcoProPurchase />}
      <button type="button" onClick={() => dialog.current?.close()}>Chiudi</button>
    </dialog>
  );
}
