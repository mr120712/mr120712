// @polsia:user-owned — musica di sottofondo (/ascolta/sottofondo): quattro sessioni di radio scelte
// per studiare, lavorare, leggere e rilassarsi. L'elenco iniziale arriva dal server (è nell'HTML);
// se manca, si riprova da /api/music/radio. Con l'account «Ascolta» avvia la stazione nel player
// globale di Solco, nello stesso tocco (come in /radio: useStationPlayback); senza account porta
// alla registrazione e, completata, di nuovo alla sessione scelta.
'use client';

import { ExternalLink, Headphones, Pause, Play, RotateCw } from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { StationLogo } from '@/components/custom/music/public-radio-directory';
import { useStationPlayback } from '@/components/custom/music/radio-station-tile';
import { apiFetch } from '@/lib/api-client';
import { useSession } from '@/lib/auth-client';
import { RadioListResponseSchema, type RadioStation } from '@/lib/contracts/library';
import {
  type BackgroundSessionId,
  backgroundAuthHref,
  backgroundRadioApiPaths,
  backgroundSession,
  backgroundSessionPath,
  backgroundSessions,
  mergeSessionStations,
} from '@/lib/music/background-sessions';
import { PUBLIC_RADIO_PATH } from '@/lib/music/public-radio';
import own from './background-listening.module.css';
import styles from './public-radio-directory.module.css';

type LoadState = 'ready' | 'loading' | 'unavailable';

/** L'elenco della sessione da /api/music/radio: una richiesta per tag, si tiene ciò che arriva. */
async function loadSessionStations(sessionId: BackgroundSessionId): Promise<RadioStation[]> {
  const results = await Promise.allSettled(
    backgroundRadioApiPaths(sessionId).map((path) =>
      apiFetch(path, { schema: RadioListResponseSchema }),
    ),
  );
  return mergeSessionStations(
    results.map((result) => (result.status === 'fulfilled' ? result.value.stations : [])),
  );
}

export function BackgroundListening({
  sessionId,
  initialStations,
}: {
  sessionId: BackgroundSessionId;
  initialStations: RadioStation[];
}) {
  const { data: authSession } = useSession();
  const signedIn = Boolean(authSession?.user);
  const playback = useStationPlayback();
  const session = backgroundSession(sessionId);
  const [stations, setStations] = useState<RadioStation[]>(initialStations);
  // Senza elenco dal server l'HTML mostra già lo stato vuoto (vale anche senza JavaScript); il
  // browser riprova subito dopo.
  const [load, setLoad] = useState<LoadState>(initialStations.length > 0 ? 'ready' : 'unavailable');
  const requestRef = useRef(0);

  const retry = useCallback(() => {
    requestRef.current += 1;
    const request = requestRef.current;
    setLoad('loading');
    loadSessionStations(sessionId)
      .then((result) => {
        if (request !== requestRef.current) return;
        setStations(result);
        setLoad(result.length > 0 ? 'ready' : 'unavailable');
      })
      .catch(() => {
        if (request === requestRef.current) setLoad('unavailable');
      });
  }, [sessionId]);

  // Il server non ha fatto in tempo (o Radio Browser non rispondeva): si riprova dal browser.
  useEffect(() => {
    if (initialStations.length > 0) return;
    retry();
    return () => {
      requestRef.current += 1;
    };
  }, [initialStations, retry]);

  return (
    <main className={styles.page}>
      <header className={styles.hero}>
        <p className={styles.eyebrow}>
          <Headphones aria-hidden="true" />
          Sottofondo
        </p>
        <h1 className={`${styles.title} ${own.title}`}>
          Musica di sottofondo per studiare, lavorare e leggere
        </h1>
        <p className={`${styles.lead} ${own.lead}`}>
          Radio scelte per fare da sottofondo. Arrivano come flusso audio, non come video: per
          questo su Solco la musica continua anche in un’altra scheda, in un’altra app o con lo
          schermo spento.
        </p>
        {signedIn ? (
          <p className={styles.note}>
            Scegli una stazione qui sotto: parte nel player di Solco, in fondo alla pagina.
          </p>
        ) : (
          <>
            <div className={styles.actions}>
              <Link className={styles.primary} href={backgroundAuthHref('signup', sessionId)}>
                Crea un account gratuito
              </Link>
              <Link className={styles.secondary} href={backgroundAuthHref('login', sessionId)}>
                Accedi
              </Link>
            </div>
            <p className={styles.note}>
              Per ascoltare serve un account gratuito. Le radio dal vivo non hanno limiti di ascolto
              nemmeno con il piano Free. Dopo la registrazione o l’accesso torni a questa sessione e
              scegli la stazione.
            </p>
          </>
        )}
      </header>

      <nav className={own.sessions} aria-label="Sessioni di ascolto">
        {backgroundSessions.map((item) => (
          <Link
            key={item.id}
            className={item.id === sessionId ? `${own.session} ${own.sessionOn}` : own.session}
            href={backgroundSessionPath(item.id)}
            aria-current={item.id === sessionId ? 'page' : undefined}
            scroll={false}
          >
            {item.label}
          </Link>
        ))}
      </nav>

      <section aria-labelledby="background-session-title">
        <div className={own.sessionHead}>
          <h2 id="background-session-title" className={styles.listTitle}>
            {session.title}
          </h2>
          <p className={own.sessionLead}>{session.description}</p>
        </div>

        {stations.length === 0 ? (
          <div className={own.empty}>
            {load === 'loading' ? (
              <output className={own.emptyText}>Carico le stazioni…</output>
            ) : (
              <p className={own.emptyText}>
                Le stazioni di questa sessione non sono disponibili in questo momento.
              </p>
            )}
            <div className={own.emptyActions}>
              <button
                type="button"
                className={own.retry}
                onClick={retry}
                disabled={load === 'loading'}
              >
                <RotateCw aria-hidden="true" />
                Riprova
              </button>
              <Link className={own.emptyLink} href={PUBLIC_RADIO_PATH}>
                Vai alle radio italiane in diretta
              </Link>
            </div>
          </div>
        ) : (
          <ul className={styles.grid}>
            {stations.map((station) => {
              const playing = signedIn && playback.isPlaying(station);
              return (
                <li key={station.id} className={styles.card}>
                  <StationLogo station={station} />
                  <div className={styles.cardBody}>
                    <h3 className={styles.cardTitle}>{station.name}</h3>
                    <p className={styles.cardMeta}>
                      <span className={styles.liveDot} aria-hidden="true" />
                      {station.tags.slice(0, 3).join(' · ') || 'In diretta'}
                    </p>
                  </div>
                  <div className={styles.cardActions}>
                    {signedIn ? (
                      <button
                        type="button"
                        className={`${styles.listen} ${own.listenButton}`}
                        onClick={() => playback.play(station, stations)}
                        aria-label={
                          playing
                            ? `Metti in pausa ${station.name}`
                            : `Ascolta ${station.name} in diretta`
                        }
                      >
                        {playing ? <Pause aria-hidden="true" /> : <Play aria-hidden="true" />}
                        {playing ? 'Pausa' : 'Ascolta'}
                      </button>
                    ) : (
                      <Link
                        className={styles.listen}
                        href={backgroundAuthHref('signup', sessionId)}
                        aria-label={`Ascolta ${station.name}: crea un account gratuito`}
                      >
                        <Play aria-hidden="true" />
                        Ascolta
                      </Link>
                    )}
                    {station.homepage ? (
                      <a
                        className={styles.homepage}
                        href={station.homepage}
                        target="_blank"
                        rel="noopener noreferrer nofollow"
                        aria-label={`Sito ufficiale di ${station.name}`}
                      >
                        <ExternalLink aria-hidden="true" />
                      </a>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <div className={own.notes}>
        <section aria-labelledby="background-how-title">
          <h2 id="background-how-title" className={own.notesTitle}>
            Come funziona in background
          </h2>
          <ul className={own.points}>
            <li>
              Avvia una stazione: la musica continua quando cambi scheda o app e quando blocchi lo
              schermo.
            </li>
            <li>
              Telefono e browser possono mettere in pausa l’audio (risparmio energetico, una
              chiamata, un’altra app che suona). In quel caso il player di Solco torna in pausa: un
              tocco su Play e la stazione riparte.
            </li>
            <li>
              Non possiamo garantirlo su ogni dispositivo: dipende dal sistema, dal browser e dalle
              impostazioni di risparmio energetico.
            </li>
          </ul>
        </section>
        <section aria-labelledby="background-source-title">
          <h2 id="background-source-title" className={own.notesTitle}>
            Arrivi da un video di YouTube?
          </h2>
          <p className={own.notesText}>
            Il video resta su YouTube. Qui non riparte lo stesso audio: Solco continua con una
            sorgente diversa e autorizzata, cioè radio in diretta dello stesso genere, trasmesse dal
            flusso ufficiale di ogni emittente.
          </p>
        </section>
      </div>

      <footer className={styles.footer}>
        <p>
          Elenco delle stazioni da{' '}
          <a href="https://www.radio-browser.info/" target="_blank" rel="noopener noreferrer">
            Radio Browser
          </a>
          , ordinato per voti della community. L’audio arriva dallo stream ufficiale di ogni
          emittente.
        </p>
        <p>
          <Link href={PUBLIC_RADIO_PATH}>Radio italiane in diretta</Link> ·{' '}
          <Link href="/guida">Guida per iniziare</Link> · <Link href="/">Solco</Link>
        </p>
      </footer>
    </main>
  );
}
