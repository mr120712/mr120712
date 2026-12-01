// @polsia:user-owned
'use client';

import { useEffect, useRef, useState } from 'react';
import { useOptionalMusicPlayer } from '@/components/custom/music/music-player';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { apiFetch } from '@/lib/api-client';
import { SpotifyIdSchema, SpotifyPlaybackTokenSchema } from '@/lib/contracts/spotify';

type Track = { uri: string; name: string; artists: { name: string }[] };
type PlayerState = { paused: boolean; track_window: { current_track: Track } };
type Player = {
  connect(): Promise<boolean>;
  disconnect(): void;
  activateElement(): Promise<void>;
  togglePlay(): Promise<void>;
  pause(): Promise<void>;
  addListener(
    event: 'ready' | 'not_ready',
    callback: (event: { device_id: string }) => void,
  ): boolean;
  addListener(
    event: 'player_state_changed',
    callback: (state: PlayerState | null) => void,
  ): boolean;
  addListener(
    event:
      | 'account_error'
      | 'authentication_error'
      | 'initialization_error'
      | 'playback_error'
      | 'autoplay_failed',
    callback: () => void,
  ): boolean;
};
type SpotifySdk = {
  Player: new (options: {
    name: string;
    getOAuthToken: (callback: (token: string) => void) => void;
  }) => Player;
};
type SpotifyWindow = Window & {
  Spotify?: SpotifySdk;
  onSpotifyWebPlaybackSDKReady?: () => void;
};

let sdkLoad: Promise<SpotifySdk> | undefined;

function loadSdk(): Promise<SpotifySdk> {
  const sdkWindow: SpotifyWindow = window;
  if (sdkWindow.Spotify?.Player) return Promise.resolve(sdkWindow.Spotify);
  sdkLoad ??= new Promise<SpotifySdk>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://sdk.scdn.co/spotify-player.js';
    script.async = true;
    function fail() {
      clearTimeout(timeout);
      delete sdkWindow.onSpotifyWebPlaybackSDKReady;
      script.remove();
      reject(new Error('spotify_sdk_unavailable'));
    }
    const timeout = window.setTimeout(fail, 12000);
    sdkWindow.onSpotifyWebPlaybackSDKReady = () => {
      if (!sdkWindow.Spotify?.Player) return fail();
      clearTimeout(timeout);
      delete sdkWindow.onSpotifyWebPlaybackSDKReady;
      resolve(sdkWindow.Spotify);
    };
    script.onerror = fail;
    document.head.appendChild(script);
  }).catch((error: unknown) => {
    sdkLoad = undefined;
    throw error;
  });
  return sdkLoad;
}

function trackUri(value: string): string | null {
  const raw = value.trim();
  let id: string | undefined;
  if (raw.startsWith('spotify:track:')) id = raw.slice('spotify:track:'.length);
  else if (URL.canParse(raw)) {
    const url = new URL(raw);
    if (url.origin === 'https://open.spotify.com' && !url.username && !url.password) {
      id = /^\/(?:intl-[a-z]{2}\/)?track\/([^/]+)\/?$/.exec(url.pathname)?.[1];
    }
  }
  return SpotifyIdSchema.safeParse(id).success ? `spotify:track:${id}` : null;
}

async function playbackToken(signal: AbortSignal): Promise<string> {
  const data = await apiFetch('/api/spotify/playback/token', {
    method: 'POST',
    schema: SpotifyPlaybackTokenSchema,
    signal,
    cache: 'no-store',
  });
  return data.accessToken;
}

function needsConsent(error: unknown): boolean {
  const cause = error instanceof Error ? error.cause : null;
  return (
    !!cause &&
    typeof cause === 'object' &&
    'error' in cause &&
    ['spotify_reauth', 'spotify_scope_outdated', 'spotify_unauthorized'].includes(
      String(cause.error),
    )
  );
}

export function SpotifyWebPlayback() {
  const solco = useOptionalMusicPlayer();
  const playerRef = useRef<Player | null>(null);
  const attemptRef = useRef<AbortController | null>(null);
  const [deviceId, setDeviceId] = useState('');
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [session, setSession] = useState<PlayerState | null>(null);
  const [reconnect, setReconnect] = useState(false);
  const [message, setMessage] = useState('');

  useEffect(
    () => () => {
      attemptRef.current?.abort();
      playerRef.current?.disconnect();
    },
    [],
  );

  useEffect(() => {
    if (solco?.status === 'playing' && session?.paused === false) {
      void playerRef.current?.pause().catch(() => undefined);
    }
  }, [solco?.status, session?.paused]);

  function disconnect() {
    attemptRef.current?.abort();
    attemptRef.current = null;
    playerRef.current?.disconnect();
    playerRef.current = null;
    setDeviceId('');
    setSession(null);
    setBusy(false);
  }

  async function connect() {
    if (busy) return;
    disconnect();
    const controller = new AbortController();
    attemptRef.current = controller;
    const { signal } = controller;
    setBusy(true);
    setReconnect(false);
    setMessage('');
    try {
      let initialToken = await playbackToken(signal);
      const sdk = await loadSdk();
      if (signal.aborted) return;
      const player = new sdk.Player({
        name: 'SolcoMusic Web',
        getOAuthToken(callback) {
          if (signal.aborted) return;
          if (initialToken) {
            callback(initialToken);
            initialToken = '';
            return;
          }
          void playbackToken(signal)
            .then((token) => {
              if (!signal.aborted) callback(token);
            })
            .catch((error: unknown) => {
              if (signal.aborted) return;
              setReconnect(needsConsent(error));
              setMessage('La sessione Spotify è scaduta. Ricollega il player.');
              disconnect();
            });
        },
      });
      playerRef.current = player;
      player.addListener('ready', ({ device_id }) => {
        if (!signal.aborted) setDeviceId(device_id);
      });
      player.addListener('not_ready', () => {
        if (!signal.aborted) setDeviceId('');
      });
      player.addListener('player_state_changed', (state) => {
        if (!signal.aborted) setSession(state);
      });
      player.addListener('account_error', () => {
        if (signal.aborted) return;
        setMessage('Spotify richiede un account Premium per la riproduzione web.');
        disconnect();
      });
      player.addListener('authentication_error', () => {
        if (signal.aborted) return;
        setReconnect(true);
        setMessage('Ricollega il tuo account Spotify.');
        disconnect();
      });
      player.addListener('initialization_error', () => {
        if (signal.aborted) return;
        setMessage('Questo browser non riesce ad avviare il player Spotify.');
        disconnect();
      });
      player.addListener('playback_error', () => {
        if (!signal.aborted) setMessage('Spotify non riesce a riprodurre il brano.');
      });
      player.addListener('autoplay_failed', () => {
        if (!signal.aborted) setMessage('Tocca Riproduci per avviare l’audio.');
      });
      if (!(await player.connect())) throw new Error('spotify_connect_failed');
    } catch (error) {
      if (signal.aborted) return;
      setReconnect(needsConsent(error));
      setMessage(
        needsConsent(error)
          ? 'Collega Spotify e autorizza la riproduzione.'
          : 'Non riesco a collegare il player Spotify.',
      );
      disconnect();
    } finally {
      if (!signal.aborted) setBusy(false);
    }
  }

  async function play() {
    const player = playerRef.current;
    const signal = attemptRef.current?.signal;
    const uri = trackUri(input);
    if (!player || !signal || !deviceId || busy) return;
    if (!uri) {
      setMessage('Incolla il link Spotify di un brano.');
      return;
    }
    setBusy(true);
    setMessage('');
    try {
      // Safari requires activation within this click, before the access-token request.
      await player.activateElement();
      if (solco?.status === 'playing') await solco.togglePlayback();
      const token = await playbackToken(signal);
      const url = new URL('https://api.spotify.com/v1/me/player/play');
      url.searchParams.set('device_id', deviceId);
      const response = await fetch(url, {
        method: 'PUT',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ uris: [uri] }),
        redirect: 'error',
        signal,
      });
      if (!response.ok) {
        await response.body?.cancel();
        setMessage(
          response.status === 403
            ? 'Spotify non consente la riproduzione per questo account o brano.'
            : 'Spotify non ha avviato il brano. Riprova.',
        );
      }
    } catch (error) {
      if (signal.aborted) return;
      setReconnect(needsConsent(error));
      setMessage('Impossibile avviare la riproduzione Spotify.');
    } finally {
      if (!signal.aborted) setBusy(false);
    }
  }

  async function toggle() {
    const player = playerRef.current;
    if (!player) return;
    setMessage('');
    try {
      await player.activateElement();
      if (session?.paused && solco?.status === 'playing') await solco.togglePlayback();
      await player.togglePlay();
    } catch {
      setMessage('Spotify non ha modificato la riproduzione.');
    }
  }

  const track = session?.track_window.current_track;
  const trackId = track?.uri.startsWith('spotify:track:') ? track.uri.slice(14) : '';
  const spotifyLink = SpotifyIdSchema.safeParse(trackId).success
    ? `https://open.spotify.com/track/${trackId}`
    : null;

  return (
    <section aria-labelledby="spotify-web-heading" className="space-y-3 rounded-xl border p-4">
      <h2 id="spotify-web-heading" className="font-semibold">
        Spotify Premium
      </h2>
      {deviceId ? (
        <form
          className="space-y-2"
          onSubmit={(event) => {
            event.preventDefault();
            void play();
          }}
        >
          <label className="grid gap-1 text-sm" htmlFor="spotify-web-track">
            Link del brano Spotify
            <Input
              id="spotify-web-track"
              value={input}
              onChange={(event) => setInput(event.target.value)}
              maxLength={500}
            />
          </label>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={busy || !input.trim()}>
              Riproduci
            </Button>
            {session ? (
              <Button type="button" variant="outline" disabled={busy} onClick={() => void toggle()}>
                {session.paused ? 'Riprendi' : 'Pausa'}
              </Button>
            ) : null}
            <Button type="button" variant="ghost" onClick={disconnect}>
              Scollega il player
            </Button>
          </div>
        </form>
      ) : (
        <Button type="button" variant="outline" disabled={busy} onClick={() => void connect()}>
          {busy ? 'Collegamento…' : 'Collega il player Spotify'}
        </Button>
      )}
      {reconnect ? (
        <Button asChild variant="link">
          <a href="/api/spotify/login?playback=1">Autorizza la riproduzione su Spotify</a>
        </Button>
      ) : null}
      {track ? (
        <p className="text-sm">
          {track.name} · {track.artists.map((artist) => artist.name).join(', ')}
          {spotifyLink ? (
            <>
              {' '}
              ·{' '}
              <a href={spotifyLink} target="_blank" rel="noreferrer" className="underline">
                Apri in Spotify
              </a>
            </>
          ) : null}
        </p>
      ) : null}
      <output aria-live="polite" className="block text-sm">
        {message}
      </output>
    </section>
  );
}
