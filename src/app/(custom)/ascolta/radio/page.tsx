// @polsia:user-owned — vetrina PUBBLICA delle radio italiane in diretta (/ascolta/radio): si legge
// senza account (vedi RequireLogin) ed è la pagina di destinazione per ricerca organica e annunci.
//
// ECCEZIONE VOLUTA E LIMITATA alla regola «la pagina server è solo il guscio» (come i metadati di
// evidenza/[shareId] e playlist/[shareId]): l'elenco delle stazioni deve stare nell'HTML del server,
// altrimenti motori di ricerca e chi non ha JavaScript vedono una pagina vuota. La lettura passa
// dalla stessa libreria dell'API pubblica /api/music/radio (cache in memoria di 10 minuti), ha un
// tempo massimo e non fallisce mai: senza risposta la pagina esce comunque e il componente client
// carica l'elenco da /api/music/radio.
import type { Metadata } from 'next';
import { PublicRadioDirectory } from '@/components/custom/music/public-radio-directory';
import type { RadioStation } from '@/lib/contracts/library';
import {
  PUBLIC_RADIO_COUNTRY,
  PUBLIC_RADIO_LIMIT,
  PUBLIC_RADIO_PATH,
} from '@/lib/music/public-radio';
import { listStations } from '@/lib/music/radio-browser.server';

/** Oltre questo tempo la pagina esce senza elenco e lo carica il client. */
const LOOKUP_TIMEOUT_MS = 2500;

export const metadata: Metadata = {
  title: 'Radio italiane in diretta: ascolta online',
  description:
    'Le radio italiane in diretta streaming: scegli una stazione per nome o per genere e ascoltala su Solco, insieme a musica e podcast.',
  alternates: { canonical: PUBLIC_RADIO_PATH },
  openGraph: {
    title: 'Radio italiane in diretta: ascolta online',
    description: 'Scegli una stazione per nome o per genere e ascoltala in diretta su Solco.',
    url: PUBLIC_RADIO_PATH,
  },
};

async function initialStations(): Promise<RadioStation[]> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<RadioStation[]>((resolve) => {
    timer = setTimeout(() => resolve([]), LOOKUP_TIMEOUT_MS);
  });
  const lookup = listStations({ country: PUBLIC_RADIO_COUNTRY, limit: PUBLIC_RADIO_LIMIT })
    .then((result) => result.stations)
    .catch((): RadioStation[] => []);
  try {
    return await Promise.race([lookup, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

export default async function PublicRadioPage() {
  return <PublicRadioDirectory initialStations={await initialStations()} />;
}
