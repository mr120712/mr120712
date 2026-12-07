// @polsia:user-owned — Home di Solco in stile app di streaming (schede, caroselli, player).

import {
  ArrowDownRight,
  ArrowUpRight,
  BarChart3,
  Crown,
  Disc3,
  Download,
  Globe2,
  GraduationCap,
  Laugh,
  Library,
  Mic,
  Radio,
  Smartphone,
  TrendingUp,
} from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { Suspense } from 'react';
import { GuideHomeCard } from '@/components/custom/guide/guide-home-card';
import { InstallAppBanner } from '@/components/custom/install-app-banner';
import { AiNeuralField } from '@/components/custom/landing/ai-neural-field';
import { AiTypewriter } from '@/components/custom/landing/ai-typewriter';
import { ExploreMegaMenu } from '@/components/custom/landing/explore-mega-menu';
import { TiltNav } from '@/components/custom/landing/tilt-nav';
import { HeroVinyl3d } from '@/components/custom/landing/vinyl-3d-host';
import { AiSearchShortcut } from '@/components/custom/music/ai-search-shortcut';
import { AudioComFeaturedSections } from '@/components/custom/music/audiocom-featured-sections';
import { AudiusSection } from '@/components/custom/music/audius-section';
import { FunPlaylistsRow } from '@/components/custom/music/fun-playlist-tile';
import { HomeTracksSection } from '@/components/custom/music/home-tracks-section';
import { JamendoSection } from '@/components/custom/music/jamendo-section';
import { LiveMusicSearch } from '@/components/custom/music/live-music-search';
import { LocalMusicHomeCard } from '@/components/custom/music/local-music-home-card';
import { FeedSectionLink, MoodChipGroup, MoodChips } from '@/components/custom/music/mood-chips';
import { HomeMoodSwitch } from '@/components/custom/music/mood-feed';
import { PodcastHomeRow } from '@/components/custom/music/podcast-home-row';
import { PublicUploadsHomeSection } from '@/components/custom/music/public-uploads-home-section';
import { RadioHomeRow } from '@/components/custom/music/radio-home-row';
import { RecentlyPlayedRow } from '@/components/custom/music/recently-played-row';
import { RecommendationsRow } from '@/components/custom/music/recommendations-row';
import { TikTokClips } from '@/components/custom/music/tiktok-clips';
import { YouTubeCharts } from '@/components/custom/music/youtube-charts';
import { AppTopBar } from '@/components/custom/site-nav';
import { TelegramButton } from '@/components/custom/telegram-button';
import { publicUploadsEnabled } from '@/lib/features';
import { genreCatalog } from '@/lib/music/genre-catalog';
import styles from './home.module.css';

// Titolo e descrizione della Home nei risultati di Google: cosa offre Solco, con le parole che le
// persone cercano (musica gratis, radio dal vivo, podcast, app). Solo fatti veri del prodotto.
const HOME_TITLE = 'Solco – Musica gratis, radio dal vivo e podcast in un unico player';
const HOME_DESCRIPTION =
  'Ascolta musica gratis su Solco: classifiche, generi, playlist, radio dal vivo da tutto il mondo e podcast in un unico player, sul web e come app su Android e iPhone.';

export const metadata: Metadata = {
  title: { absolute: HOME_TITLE },
  description: HOME_DESCRIPTION,
  alternates: { canonical: '/' },
  openGraph: { title: HOME_TITLE, description: HOME_DESCRIPTION, url: '/' },
  twitter: { title: HOME_TITLE, description: HOME_DESCRIPTION },
};

const allShortcuts = [
  { href: '#tendenze', label: 'Classifiche', icon: TrendingUp },
  // Le playlist divertenti «di casa» (sezione del feed «Tutto»; con un mood attivo torna prima a Tutto).
  { href: '#playlist-divertenti', label: 'Playlist divertenti', icon: Laugh },
  { href: '/library', label: 'Libreria', icon: Library },
  { href: '/statistiche', label: 'Statistiche', icon: BarChart3 },
  { href: '#la-tua-musica', label: 'Musica offline', icon: Download },
  { href: '/pubblica', label: 'Pubblica', icon: Globe2 },
  { href: '/piani', label: 'Premium', icon: Crown },
  { href: '/flashcards', label: 'Flashcard', icon: GraduationCap },
  { href: '/app', label: 'Installa l’app', icon: Smartphone },
];

/** Scorciatoie mostrate: /pubblica solo con la libreria pubblica attiva (src/lib/features.ts). */
function visibleShortcuts() {
  const publicLibrary = publicUploadsEnabled();
  return allShortcuts.filter((item) => publicLibrary || item.href !== '/pubblica');
}

const listeningRoutes = [
  { href: '/generi', title: 'Generi', description: 'Trova il tuo prossimo suono', icon: Disc3 },
  { href: '/radio', title: 'Radio dal vivo', description: 'Sintonizzati sul mondo', icon: Radio },
  { href: '/podcasts', title: 'Podcast', description: 'Storie da ascoltare', icon: Mic },
] as const;

export default function HomePage() {
  const showPublicUploads = publicUploadsEnabled();
  const shortcuts = visibleShortcuts();
  // Everything under the intro as always ("Tutto"). A mood chip (?mood=…) shows that mood's feed
  // in its place, right under the chips.
  const defaultFeed = (
    <>
      <InstallAppBanner />

      {/* "In evidenza": file audio messi dall'amministratore nello store Vercel Blob. Si nasconde
          da sola se non ce ne sono. */}
      <HomeTracksSection />

      {/* «In evidenza da audio.com»: le collection scelte in /admin/audiocom (brani con licenza CC
          nel player di Solco, gli altri nel player ufficiale di audio.com). Si nasconde da sola. */}
      <AudioComFeaturedSections />

      <RecentlyPlayedRow />
      <RecommendationsRow />

      {/* "La tua musica" offline, versione compatta: ascolto rapido; gestione completa in Libreria. */}
      <div className={styles.feed}>
        <LocalMusicHomeCard />
      </div>

      {/* Anteprima della libreria pubblica dei brani caricati dagli utenti (solo se è attiva,
          src/lib/features.ts). */}
      {showPublicUploads ? <PublicUploadsHomeSection /> : null}

      <div className={styles.feed}>
        {/* Playlist divertenti «di casa»: definite nel server (genre-catalog.ts), con la copertina
            disegnata; stesse fonti lecite dei generi. In testa al feed, così si vedono subito. */}
        <FunPlaylistsRow />
        <YouTubeCharts />
        <AudiusSection />
        <TikTokClips />
        <JamendoSection />
        <RadioHomeRow />
        <PodcastHomeRow />
        <section className={styles.genres} aria-labelledby="genres-heading">
          <h2 id="genres-heading">Generi e playlist</h2>
          <nav aria-label="Generi">
            {genreCatalog
              .filter((entry) => entry.family === 'playlist')
              .map((entry) => (
                <Link key={entry.slug} href={`/generi/${entry.slug}`}>
                  {entry.name}
                </Link>
              ))}
            <Link href="/generi">Tutti i generi →</Link>
          </nav>
        </section>
        <TelegramButton variant="card" />
      </div>
    </>
  );

  return (
    <>
      <AppTopBar />
      <main className={styles.home}>
        <section className={styles.hero} aria-labelledby="home-title">
          {/* Effetti solo decorativi: vinile 3D in WebGL (al posto della foto quando il dispositivo
              lo regge), rete «neurale» animata, onde sonore e forma d'onda in basso. Nascosti ai
              lettori di schermo, fermi con «riduci movimento» (resta la foto). */}
          <div className={styles.heroFx} aria-hidden="true">
            <HeroVinyl3d className={styles.vinyl3d} />
            <AiNeuralField className={styles.neural} />
            <div className={styles.halo}>
              <span />
              <span />
              <span />
            </div>
            <svg
              className={styles.wave}
              viewBox="0 0 1200 120"
              preserveAspectRatio="none"
              aria-hidden="true"
            >
              <path d="M0 60 Q 75 10 150 60 T 300 60 T 450 60 T 600 60 T 750 60 T 900 60 T 1050 60 T 1200 60 T 1350 60 T 1500 60 T 1650 60 T 1800 60 T 1950 60 T 2100 60 T 2250 60 T 2400 60" />
              <path d="M0 60 Q 75 95 150 60 T 300 60 T 450 60 T 600 60 T 750 60 T 900 60 T 1050 60 T 1200 60 T 1350 60 T 1500 60 T 1650 60 T 1800 60 T 1950 60 T 2100 60 T 2250 60 T 2400 60" />
            </svg>
          </div>
          <div className={styles.heroContent}>
            <p className={styles.heroLabel}>
              <span className={styles.liveDot} aria-hidden="true" />
              Musica, radio e podcast
              <span className={styles.eq} aria-hidden="true">
                <i />
                <i />
                <i />
                <i />
                <i />
              </span>
            </p>
            <h1 id="home-title">
              Segui il <em>suono.</em>
            </h1>
            <p className={styles.heroDescription}>
              Dai brani che ami a quelli che scoprirai oggi. Tutto in un unico player.
            </p>
            <LiveMusicSearch />
            <div className={styles.heroActions}>
              <ExploreMegaMenu />
              <AiTypewriter className={styles.typewriter} />
            </div>
          </div>
        </section>

        <section id="esplora" className={styles.intro} aria-labelledby="explore-title">
          <div className={styles.sectionHeading}>
            <h2 id="explore-title">Esplora Solco</h2>
            <ArrowDownRight aria-hidden="true" />
          </div>
          <TiltNav className={styles.listeningRoutes} label="Scegli cosa ascoltare">
            {listeningRoutes.map(({ href, title, description, icon: Icon }) => (
              <Link key={href} href={href}>
                <span className={styles.routeIcon}>
                  <Icon aria-hidden="true" />
                </span>
                <span>
                  <strong>{title}</strong>
                  <small>{description}</small>
                </span>
                <ArrowUpRight className={styles.routeArrow} aria-hidden="true" />
              </Link>
            ))}
          </TiltNav>
          {/* Until the URL is read the chips show "Tutto" and do nothing. */}
          <Suspense fallback={<MoodChipGroup selectedId={null} />}>
            <MoodChips />
          </Suspense>
          <nav className={styles.shortcuts} aria-label="Scorciatoie">
            <AiSearchShortcut />
            {shortcuts.map((item) => {
              const content = (
                <>
                  <item.icon aria-hidden="true" />
                  {item.label}
                </>
              );
              // A section of the "Tutto" feed (#tendenze): with a mood on, it goes back first.
              return item.href.startsWith('#') ? (
                <Suspense key={item.href} fallback={<Link href={item.href}>{content}</Link>}>
                  <FeedSectionLink targetId={item.href.slice(1)}>{content}</FeedSectionLink>
                </Suspense>
              ) : (
                <Link key={item.href} href={item.href}>
                  {content}
                </Link>
              );
            })}
          </nav>
        </section>

        {/* «Nuovo su Solco?»: invito alla guida /guida, chiudibile (resta chiuso su questo dispositivo). */}
        <GuideHomeCard />

        <Suspense fallback={defaultFeed}>
          <HomeMoodSwitch className={styles.feed}>{defaultFeed}</HomeMoodSwitch>
        </Suspense>

        <footer className={styles.footer}>
          <p>Solco · Ogni ascolto lascia un solco.</p>
          <nav aria-label="Navigazione a piè di pagina">
            <Link href="/guida">Guida</Link>
            <Link href="/app">Installa l’app</Link>
            <Link href="/community">Community</Link>
            <Link href="/privacy">Privacy</Link>
            <Link href="/terms">Termini</Link>
            <TelegramButton variant="link" className={styles.footerTelegram} />
          </nav>
        </footer>
      </main>
    </>
  );
}
