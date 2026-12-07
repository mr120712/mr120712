// @polsia:user-owned — indicatore di connessione fra il dispositivo e il server di Solco.
// Niente a schermo finché va tutto bene. Senza rete: «Sei offline» (i brani scaricati restano
// ascoltabili). Rete presente ma server muto: «Il server non risponde», con nuovi tentativi
// automatici (2 s, 4 s, 8 s… fino a 30 s) e un pulsante «Riprova». Quando torna: un breve
// «Di nuovo online» e l'evento RECONNECTED_EVENT, così Home e classifica si aggiornano subito.
// Il server si controlla solo in quei momenti (evento 'online', una richiesta fallita per rete,
// ritorno sulla scheda dopo un errore): nessun controllo periodico mentre tutto funziona.
'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  announceReconnected,
  type ConnectionState,
  pingServer,
  REQUEST_FAILED_EVENT,
  reconnectDelay,
} from '@/lib/connection/connection';
import styles from './connection-status.module.css';

/** Quanto resta a schermo «Di nuovo online». */
const BACK_ONLINE_MS = 2_500;

export function ConnectionStatus() {
  const [state, setState] = useState<ConnectionState>('online');
  const [backOnline, setBackOnline] = useState(false);
  const [checking, setChecking] = useState(false);
  const stateRef = useRef<ConnectionState>('online');
  const attemptRef = useRef(0);
  const retryTimerRef = useRef<number | undefined>(undefined);
  const backTimerRef = useRef<number | undefined>(undefined);
  const busyRef = useRef(false);

  const update = useCallback((next: ConnectionState) => {
    const previous = stateRef.current;
    stateRef.current = next;
    setState(next);
    if (next === 'online' && previous !== 'online') {
      attemptRef.current = 0;
      announceReconnected();
      setBackOnline(true);
      window.clearTimeout(backTimerRef.current);
      backTimerRef.current = window.setTimeout(() => setBackOnline(false), BACK_ONLINE_MS);
    } else if (next !== 'online') {
      setBackOnline(false);
    }
  }, []);

  const verify = useCallback(async () => {
    window.clearTimeout(retryTimerRef.current);
    if (busyRef.current) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      update('offline');
      return;
    }
    busyRef.current = true;
    setChecking(true);
    try {
      const ok = await pingServer();
      if (ok) {
        update('online');
        return;
      }
      update(navigator.onLine === false ? 'offline' : 'unreachable');
      if (stateRef.current === 'unreachable') {
        const delay = reconnectDelay(attemptRef.current);
        attemptRef.current += 1;
        retryTimerRef.current = window.setTimeout(() => void verify(), delay);
      }
    } finally {
      busyRef.current = false;
      setChecking(false);
    }
  }, [update]);

  useEffect(() => {
    if (navigator.onLine === false) update('offline');
    const onOffline = () => {
      window.clearTimeout(retryTimerRef.current);
      update('offline');
    };
    const onOnline = () => void verify();
    // Una richiesta della pagina fallita per rete: si controlla il server (una volta, se non
    // c'è già un controllo o un nuovo tentativo in programma).
    const onRequestFailed = () => {
      if (stateRef.current === 'online') void verify();
    };
    // Ritorno sulla scheda dopo un'interruzione: si ricontrolla subito, senza aspettare il timer
    // (i browser rallentano i timer delle schede in background).
    const onVisible = () => {
      if (document.visibilityState === 'visible' && stateRef.current !== 'online') void verify();
    };
    window.addEventListener('offline', onOffline);
    window.addEventListener('online', onOnline);
    window.addEventListener(REQUEST_FAILED_EVENT, onRequestFailed);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('online', onOnline);
      window.removeEventListener(REQUEST_FAILED_EVENT, onRequestFailed);
      document.removeEventListener('visibilitychange', onVisible);
      window.clearTimeout(retryTimerRef.current);
      window.clearTimeout(backTimerRef.current);
    };
  }, [update, verify]);

  const visible = state !== 'online' || backOnline;
  return (
    <output className={styles.host} aria-live="polite">
      {visible ? (
        <div className={styles.pill} data-state={backOnline && state === 'online' ? 'back' : state}>
          <span className={styles.dot} aria-hidden="true" />
          <span className={styles.text}>
            {state === 'offline'
              ? 'Sei offline: i brani scaricati restano ascoltabili.'
              : state === 'unreachable'
                ? checking
                  ? 'Riconnessione a Solco…'
                  : 'Il server non risponde, riprovo da solo.'
                : 'Di nuovo online.'}
          </span>
          {state === 'unreachable' ? (
            <button
              type="button"
              className={styles.retry}
              onClick={() => {
                attemptRef.current = 0;
                void verify();
              }}
              disabled={checking}
            >
              Riprova
            </button>
          ) : null}
        </div>
      ) : null}
    </output>
  );
}
