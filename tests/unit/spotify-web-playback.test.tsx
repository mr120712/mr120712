// @polsia:user-owned
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';

const { apiFetch } = vi.hoisted(() => ({ apiFetch: vi.fn() }));
vi.mock('@/lib/api-client', () => ({ apiFetch }));
vi.mock('@/components/custom/music/music-player', () => ({ useOptionalMusicPlayer: () => null }));

import { SpotifyWebPlayback } from '@/components/custom/music/spotify-web-playback';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

it('activates the SDK from submit before requesting playback on its connected device', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const steps: string[] = [];
  const disconnect = vi.fn();
  const listeners = new Map<string, (event: { device_id: string }) => void>();
  class MockPlayer {
    disconnect = disconnect;
    addListener(event: string, listener: (event: { device_id: string }) => void) {
      listeners.set(event, listener);
    }
    async connect() {
      listeners.get('ready')?.({ device_id: 'solco-test-device' });
      return true;
    }
    async activateElement() {
      steps.push('activate');
    }
  }
  vi.stubGlobal('Spotify', { Player: MockPlayer });
  apiFetch.mockImplementation(async () => {
    steps.push('token');
    return { accessToken: 'fake-token' };
  });
  const fetchMock = vi.fn(async () => {
    steps.push('play');
    return new Response(null, { status: 204 });
  });
  vi.stubGlobal('fetch', fetchMock);
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  try {
    await act(async () => root.render(<SpotifyWebPlayback />));
    await act(async () => container.querySelector('button')?.click());
    const track = '37i9dQZF1DXcBWIGoYBM5M';
    const input = container.querySelector('input');
    if (!input) throw new Error('Input Spotify mancante');
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(
        input,
        `https://open.spotify.com/intl-it/track/${track}?si=test`,
      );
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () =>
      container.querySelector<HTMLButtonElement>('button[type="submit"]')?.click(),
    );
    expect(steps).toEqual(['token', 'activate', 'token', 'play']);
    expect(fetchMock).toHaveBeenCalledWith(
      new URL('https://api.spotify.com/v1/me/player/play?device_id=solco-test-device'),
      expect.objectContaining({
        method: 'PUT',
        body: JSON.stringify({ uris: [`spotify:track:${track}`] }),
      }),
    );
  } finally {
    await act(async () => root.unmount());
    container.remove();
  }
  expect(disconnect).toHaveBeenCalledOnce();
});
