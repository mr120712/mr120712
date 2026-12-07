// @polsia:user-owned — indicatore di connessione: backoff, ping, errori di rete e avvisi a schermo.
// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ConnectionStatus } from '@/components/custom/connection-status';
import {
  isNetworkFailure,
  PING_ENDPOINT,
  pingServer,
  RECONNECTED_EVENT,
  REQUEST_FAILED_EVENT,
  reconnectDelay,
  reportRequestFailure,
} from '@/lib/connection/connection';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('logica della connessione', () => {
  it('backoff 2 s, 4 s, 8 s… fino a 30 s con ±20%', () => {
    const mid = () => 0.5;
    expect(reconnectDelay(0, mid)).toBe(2_000);
    expect(reconnectDelay(1, mid)).toBe(4_000);
    expect(reconnectDelay(2, mid)).toBe(8_000);
    expect(reconnectDelay(10, mid)).toBe(30_000);
    expect(reconnectDelay(0, () => 0)).toBe(1_600);
    expect(reconnectDelay(0, () => 1)).toBe(2_400);
    expect(reconnectDelay(50, () => 1)).toBe(30_000);
  });

  it('ping: true solo con una risposta 2xx, false per errore o rete', async () => {
    const ok = vi.fn(async () => new Response('{}', { status: 200 }));
    expect(await pingServer(ok as unknown as typeof fetch)).toBe(true);
    expect(ok).toHaveBeenCalledWith(PING_ENDPOINT, expect.objectContaining({ cache: 'no-store' }));
    const down = vi.fn(async () => new Response('', { status: 503 }));
    expect(await pingServer(down as unknown as typeof fetch)).toBe(false);
    const broken = vi.fn(async () => {
      throw new TypeError('Failed to fetch');
    });
    expect(await pingServer(broken as unknown as typeof fetch)).toBe(false);
  });

  it('ping: tempo scaduto = server non raggiungibile', async () => {
    const hang = vi.fn(
      (_url: string, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () =>
            reject(new DOMException('aborted', 'AbortError')),
          );
        }),
    );
    expect(await pingServer(hang as unknown as typeof fetch, 10)).toBe(false);
  });

  it('solo gli errori di rete e i tempi scaduti contano, non gli errori HTTP', () => {
    expect(isNetworkFailure(new TypeError('Failed to fetch'))).toBe(true);
    expect(isNetworkFailure(new DOMException('x', 'AbortError'))).toBe(true);
    expect(isNetworkFailure(new DOMException('x', 'TimeoutError'))).toBe(true);
    expect(isNetworkFailure(new Error('apiFetch /x failed (500)'))).toBe(false);
    expect(isNetworkFailure(null)).toBe(false);

    const target = new EventTarget();
    const seen = vi.fn();
    target.addEventListener(REQUEST_FAILED_EVENT, seen);
    reportRequestFailure(new Error('apiFetch /x failed (404)'), target);
    expect(seen).not.toHaveBeenCalled();
    reportRequestFailure(new TypeError('Failed to fetch'), target);
    expect(seen).toHaveBeenCalledTimes(1);
  });
});

describe('ConnectionStatus', () => {
  let host: HTMLDivElement;
  let root: Root;
  let online = true;
  const fetchMock = vi.fn();

  beforeEach(() => {
    vi.useFakeTimers();
    online = true;
    Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => online });
    vi.stubGlobal('fetch', fetchMock);
    fetchMock.mockReset();
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  const text = () => host.textContent ?? '';
  const flush = async () => {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
  };

  it('nascosto finché tutto funziona, senza richieste', async () => {
    act(() => root.render(<ConnectionStatus />));
    await flush();
    expect(text()).toBe('');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('offline → avviso; di nuovo online → ping, «Di nuovo online» e evento di riconnessione', async () => {
    const reconnected = vi.fn();
    window.addEventListener(RECONNECTED_EVENT, reconnected);
    act(() => root.render(<ConnectionStatus />));
    online = false;
    act(() => {
      window.dispatchEvent(new Event('offline'));
    });
    expect(text()).toContain('Sei offline');

    fetchMock.mockResolvedValue(new Response('{}', { status: 200 }));
    online = true;
    act(() => {
      window.dispatchEvent(new Event('online'));
    });
    await flush();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(text()).toContain('Di nuovo online');
    expect(reconnected).toHaveBeenCalledTimes(1);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(3_000);
    });
    expect(text()).toBe('');
    window.removeEventListener(RECONNECTED_EVENT, reconnected);
  });

  it('richiesta fallita per rete e server muto → «non risponde», nuovi tentativi finché torna', async () => {
    const reconnected = vi.fn();
    window.addEventListener(RECONNECTED_EVENT, reconnected);
    act(() => root.render(<ConnectionStatus />));
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    act(() => {
      window.dispatchEvent(new Event(REQUEST_FAILED_EVENT));
    });
    await flush();
    expect(text()).toContain('Il server non risponde');
    expect(host.querySelector('button')?.textContent).toBe('Riprova');

    fetchMock.mockResolvedValueOnce(new Response('{}', { status: 200 }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2_500);
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(text()).toContain('Di nuovo online');
    expect(reconnected).toHaveBeenCalledTimes(1);
    window.removeEventListener(RECONNECTED_EVENT, reconnected);
  });

  it('una richiesta fallita con il server che risponde non mostra nulla', async () => {
    act(() => root.render(<ConnectionStatus />));
    fetchMock.mockResolvedValue(new Response('{}', { status: 200 }));
    act(() => {
      window.dispatchEvent(new Event(REQUEST_FAILED_EVENT));
    });
    await flush();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(text()).toBe('');
  });
});
