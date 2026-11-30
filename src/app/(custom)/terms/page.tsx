// @polsia:user-owned
import type { Metadata } from 'next';
import Link from 'next/link';
import { legalContact } from '@/lib/brand';
import { FEATURED_FREE_MONTHLY_PLAYS, FREE_MONTHLY_PLAYS } from '@/lib/business/play-quota';
import { contactMailto, ownerStatement } from '@/lib/legal-contact';
import styles from '../legal.module.css';

export const metadata: Metadata = {
  // Titolo assoluto: il marchio è già nel nome («Termini di Solco · Solco» lo ripeterebbe su Google).
  title: { absolute: 'Termini di Solco' },
  description: 'Condizioni d’uso della ricerca e riproduzione musicale in Solco.',
  alternates: { canonical: '/terms' },
};

export default function TermsPage() {
  return (
    <main className={styles.page}>
      <article className={styles.content}>
        <p className={styles.eyebrow}>Solco · Termini</p>
        <h1 className={styles.title}>Termini di Solco</h1>
        <p className={styles.updated}>Aggiornati il 30 novembre 2026</p>

        <p className={styles.notice}>
          {ownerStatement(legalContact)} Usando Solco accetti queste condizioni, che descrivono il
          servizio così com’è oggi. Per domande scrivi a{' '}
          <Link href={contactMailto(legalContact, 'support')}>{legalContact.email}</Link> o leggi la
          pagina <Link href="/contatti">Contatti</Link>.
        </p>

        <div className={styles.body}>
          <section>
            <h2>Piani e limite di ascolti</h2>
            <p>
              Con un account Free puoi avviare fino a {FREE_MONTHLY_PLAYS} ascolti al mese di
              podcast; riprendere lo stesso episodio entro 30 minuti non conta come nuovo ascolto.
              Le radio dal vivo e i video YouTube richiedono l’accesso ma non contano nel limite. I
              brani in evidenza della Home hanno un conteggio a parte: con un account Free puoi
              avviarne fino a {FEATURED_FREE_MONTHLY_PLAYS} al mese. Con Premium gli ascolti di
              podcast sono illimitati. Prezzi e vantaggi di ogni piano sono nella pagina{' '}
              <Link href="/piani">Piani</Link>.
            </p>
          </section>

          <section>
            <h2>Ricerca e player YouTube</h2>
            <p>
              Dopo aver accettato l’invio a YouTube, un invio dalla barra di ricerca trasmette la
              stessa query alla YouTube Data API v3. YouTube fornisce titolo, canale, descrizione,
              data e attribuzione disponibili. Per risparmiare la quota, i risultati di una ricerca
              (testo cercato e metadati dei video, senza dati dell’account) sono condivisi tra gli
              utenti e salvati per 24 ore come risultati attuali; se YouTube non si può interrogare,
              Solco può mostrarli come «Risultati salvati il …», con la loro data, solo se ricevuti
              o ricontrollati con YouTube negli ultimi 7 giorni, e li cancella 28 giorni dopo la
              ricerca (entro 29). Se selezioni un risultato, Solco carica esclusivamente il player
              ufficiale YouTube visibile; i controlli, il branding e gli annunci restano gestiti da
              YouTube.
            </p>
            <p>
              Solco non estrae, scarica, archivia o rende disponibili offline audio o video YouTube.
              Per una raccolta autenticata, i metadati YouTube sono conservati per non più di 29
              giorni. Alla scadenza i metadati vengono rimossi, mentre l’identificativo resta nella
              raccolta così il video salvato può ancora aprire il player ufficiale; puoi rimuovere
              l’elemento in qualsiasi momento.
            </p>
            <p>
              L’uso dell’API e del player è soggetto ai{' '}
              <a href="https://www.youtube.com/t/terms" target="_blank" rel="noreferrer">
                Termini di servizio YouTube
              </a>
              , ai{' '}
              <a
                href="https://developers.google.com/youtube/terms/api-services-terms-of-service"
                target="_blank"
                rel="noreferrer"
              >
                Termini dei servizi API YouTube
              </a>{' '}
              e alle{' '}
              <a
                href="https://developers.google.com/youtube/terms/developer-policies"
                target="_blank"
                rel="noreferrer"
              >
                Norme per gli sviluppatori YouTube
              </a>
              .
            </p>
          </section>

          <section>
            <h2>Raccolte e servizi esterni</h2>
            <p>
              Preferiti e playlist sono privati e associati all’account autenticato. Puoi rimuovere
              singoli elementi o eliminare una playlist. Per i dettagli sui dati, sui servizi
              esterni e sulla conservazione consulta l’
              <Link href="/privacy">informativa privacy Solco</Link>.
            </p>
            <p>
              YouTube tratta query e dati tecnici quando usi ricerca o player secondo la propria{' '}
              <a href="https://policies.google.com/privacy" target="_blank" rel="noreferrer">
                Informativa sulla privacy Google
              </a>
              .
            </p>
          </section>
        </div>

        <div className={styles.actions}>
          <Link href="/search">Torna alla ricerca musicale</Link>
          <Link href="/">Torna a Solco</Link>
        </div>
      </article>
    </main>
  );
}
