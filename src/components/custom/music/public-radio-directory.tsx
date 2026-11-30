// @polsia:user-owned — vetrina pubblica delle radio italiane (/ascolta/radio). L'elenco iniziale
// arriva dal server (è nell'HTML: lo leggono motori di ricerca e chi non ha JavaScript); se manca,
// lo carica da /api/music/radio. Senza account «Ascolta» porta alla registrazione e, completata,
// alla stazione scelta; con l'account apre direttamente la stazione in /radio.
'use client';

import { ExternalLink, Play, Radio, Search } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { apiFetch } from '@/lib/api-client';
import { useSession } from '@/lib/auth-client';
import { RadioListResponseSchema, type RadioStation } from '@/lib/contracts/library';
import {
  filterStations,
  PUBLIC_RADIO_COUNTRY,
  PUBLIC_RADIO_LIMIT,
  stationListenPath,
  stationSignupHref,
  topStationTags,
} from '@/lib/music/public-radio';
import styles from './public-radio-directory.module.css';

type LoadState = 'ready' | 'loading' | 'unavailable';

export function StationLogo({ station }: { station: RadioStation }) {
  const [broken, setBroken] = useState(false);
  if (!station.artworkUrl || broken) {
    return (
      <span className={styles.logoFallback} aria-hidden="true">
        {Array.from(station.name.trim())[0]?.toUpperCase() ?? '♪'}
      </span>
    );
  }
  return (
    // biome-ignore lint/performance/noImgElement: logo remoto della stazione, host non noti a priori.
    <img
      className={styles.logo}
      src={station.artworkUrl}
      alt=""
      width={56}
      height={56}
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => setBroken(true)}
    />
  );
}

export function PublicRadioDirectory({ initialStations }: { initialStations: RadioStation[] }) {
  const { data: session } = useSession();
  const signedIn = Boolean(session?.user);
  const [stations, setStations] = useState<RadioStation[]>(initialStations);
  const [load, setLoad] = useState<LoadState>(initialStations.length > 0 ? 'ready' : 'loading');
  const [text, setText] = useState('');
  const [tag, setTag] = useState<string | null>(null);

  // Il server non ha fatto in tempo (o Radio Browser non rispondeva): si riprova dal browser.
  useEffect(() => {
    if (initialStations.length > 0) return;
    let cancelled = false;
    apiFetch(`/api/music/radio?country=${PUBLIC_RADIO_COUNTRY}&limit=${PUBLIC_RADIO_LIMIT}`, {
      schema: RadioListResponseSchema,
    })
      .then((result) => {
        if (cancelled) return;
        setStations(result.stations);
        setLoad(result.stations.length > 0 ? 'ready' : 'unavailable');
      })
      .catch(() => {
        if (!cancelled) setLoad('unavailable');
      });
    return () => {
      cancelled = true;
    };
  }, [initialStations]);

  const tags = useMemo(() => topStationTags(stations), [stations]);
  const visible = useMemo(() => filterStations(stations, text, tag), [stations, text, tag]);

  return (
    <main className={styles.page}>
      <header className={styles.hero}>
        <p className={styles.eyebrow}>
          <Radio aria-hidden="true" />
          Radio dal vivo
        </p>
        <h1 className={styles.title}>Radio italiane in diretta</h1>
        <p className={styles.lead}>
          Scegli una stazione per nome o per genere e ascoltala in diretta nel player di Solco, lo
          stesso che usi per musica e podcast.
        </p>
        {signedIn ? (
          <Link className={styles.primary} href="/radio">
            <Play aria-hidden="true" />
            Apri le radio
          </Link>
        ) : (
          <>
            <div className={styles.actions}>
              <Link
                className={styles.primary}
                href={`/signup?callbackURL=${encodeURIComponent('/radio')}`}
              >
                Crea un account gratuito
              </Link>
              <Link
                className={styles.secondary}
                href={`/login?callbackURL=${encodeURIComponent('/radio')}`}
              >
                Accedi
              </Link>
            </div>
            <p className={styles.note}>
              Per ascoltare serve un account Solco: il piano Free è gratuito. Dopo la registrazione
              torni alla stazione che hai scelto.
            </p>
          </>
        )}
      </header>

      <section aria-labelledby="public-radio-list-title">
        <div className={styles.listHead}>
          <h2 id="public-radio-list-title" className={styles.listTitle}>
            Stazioni italiane
          </h2>
          <label className={styles.search}>
            <Search aria-hidden="true" />
            <span className={styles.srOnly}>Cerca una stazione</span>
            <input
              className={styles.searchInput}
              type="search"
              value={text}
              onChange={(event) => setText(event.target.value)}
              placeholder="Cerca per nome o genere…"
              maxLength={80}
            />
          </label>
        </div>

        {tags.length > 0 ? (
          <fieldset className={styles.tags}>
            <legend className={styles.srOnly}>Filtra per genere</legend>
            <button
              type="button"
              className={tag === null ? `${styles.tag} ${styles.tagOn}` : styles.tag}
              aria-pressed={tag === null}
              onClick={() => setTag(null)}
            >
              Tutte
            </button>
            {tags.map((item) => (
              <button
                key={item}
                type="button"
                className={tag === item ? `${styles.tag} ${styles.tagOn}` : styles.tag}
                aria-pressed={tag === item}
                onClick={() => setTag(tag === item ? null : item)}
              >
                {item}
              </button>
            ))}
          </fieldset>
        ) : null}

        {load === 'loading' ? (
          <output className={styles.state}>Carico le stazioni…</output>
        ) : load === 'unavailable' ? (
          <p className={styles.state}>
            L’elenco delle stazioni non è disponibile in questo momento. Riprova tra poco.
          </p>
        ) : visible.length === 0 ? (
          <p className={styles.state}>Nessuna stazione corrisponde alla ricerca.</p>
        ) : (
          <ul className={styles.grid}>
            {visible.map((station) => (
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
                  <Link
                    className={styles.listen}
                    href={
                      signedIn ? stationListenPath(station.name) : stationSignupHref(station.name)
                    }
                    aria-label={`Ascolta ${station.name} in diretta`}
                  >
                    <Play aria-hidden="true" />
                    Ascolta
                  </Link>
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
            ))}
          </ul>
        )}
      </section>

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
          <Link href="/ascolta/sottofondo">Musica di sottofondo</Link> ·{' '}
          <Link href="/guida">Guida per iniziare</Link> · <Link href="/">Solco</Link>
        </p>
      </footer>
    </main>
  );
}
