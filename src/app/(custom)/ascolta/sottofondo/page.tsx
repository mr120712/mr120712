// @polsia:user-owned — musica di sottofondo (/ascolta/sottofondo): pagina PUBBLICA di destinazione
// dei link sotto i video YouTube di musica per studiare, lavorare, leggere e rilassarsi. Una pagina
// sola per le quattro sessioni (?sessione=studio|lavoro|lettura|relax); l'indirizzo canonico è
// sempre /ascolta/sottofondo, senza parametri.
//
// ECCEZIONE VOLUTA E LIMITATA alla regola «la pagina server è solo il guscio», la stessa di
// /ascolta/radio: l'elenco delle stazioni deve stare nell'HTML del server (motori di ricerca, chi
// non ha JavaScript). La lettura passa dalla libreria dell'API pubblica /api/music/radio (cache in
// memoria di 10 minuti), ha un tempo massimo e non fallisce mai: senza risposta la pagina esce
// comunque e il componente client riprova da /api/music/radio.
import type { Metadata } from 'next';
import { BackgroundListening } from '@/components/custom/music/background-listening';
import type { RadioStation } from '@/lib/contracts/library';
import {
  BACKGROUND_PATH,
  BACKGROUND_STATIONS_PER_TAG,
  type BackgroundSessionId,
  backgroundSession,
  mergeSessionStations,
  parseBackgroundSession,
} from '@/lib/music/background-sessions';
import { listStations } from '@/lib/music/radio-browser.server';

/** Oltre questo tempo la pagina esce con le stazioni arrivate fin lì (anche nessuna). */
const LOOKUP_TIMEOUT_MS = 2500;

const TITLE = 'Musica di sottofondo per studiare, lavorare e leggere';
const DESCRIPTION =
  'Radio scelte per studio, lavoro, lettura e relax. Sono flussi audio: su Solco la musica continua anche in un’altra scheda o con lo schermo spento.';

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: BACKGROUND_PATH },
  openGraph: { title: TITLE, description: DESCRIPTION, url: BACKGROUND_PATH },
};

async function initialStations(id: BackgroundSessionId): Promise<RadioStation[]> {
  const tags = backgroundSession(id).radioTags;
  // Un elenco per tag, riempito man mano: allo scadere del tempo si usa ciò che è arrivato.
  const lists: RadioStation[][] = tags.map(() => []);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, LOOKUP_TIMEOUT_MS);
  });
  const lookups = Promise.all(
    tags.map((tag, index) =>
      listStations({ tag, limit: BACKGROUND_STATIONS_PER_TAG })
        .then((result) => {
          lists[index] = result.stations;
        })
        .catch(() => undefined),
    ),
  );
  try {
    await Promise.race([lookups, timeout]);
  } finally {
    clearTimeout(timer);
  }
  return mergeSessionStations(lists);
}

export default async function BackgroundListeningPage({
  searchParams,
}: {
  searchParams: Promise<{ sessione?: string | string[] }>;
}) {
  const sessionId = parseBackgroundSession((await searchParams).sessione);
  // key: cambiando sessione il componente riparte dall'elenco della nuova (niente stato vecchio).
  return (
    <BackgroundListening
      key={sessionId}
      sessionId={sessionId}
      initialStations={await initialStations(sessionId)}
    />
  );
}
