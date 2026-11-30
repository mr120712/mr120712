// @polsia:user-owned — attribuzione di un brano SCARICATO ("Scarica il permesso") nella riga di «La
// tua musica» in Libreria: è l'UNICO posto in cui titolare e licenza si vedono (il player mostra la
// fonte del brano, non i suoi crediti). Per un episodio podcast mostra lo show e il credito; per la
// copia offline di un brano in evidenza il titolare e, per le Creative Commons, la licenza con il
// link al suo testo. Per una copia scaricata in passato da una fonte che Solco non offre più
// ('audius-download') mostra l'attribuzione salvata con il file (copyright, licenza, link alla
// pagina del brano), come chiede la sua licenza: nessuna richiesta di rete, solo link da toccare.
// Per i file locali non compare nulla (nessuna attribuzione). I link si aprono in una nuova scheda,
// in modo sicuro.
import type { LocalTrackAttribution, LocalTrackSource } from '@/lib/local-music';
import styles from './downloaded-track-credit.module.css';

/**
 * La fonte di un brano della Libreria per i crediti: quelle della libreria sul dispositivo, fra cui
 * 'featured-download' per la copia offline di un "brano in evidenza" (riconosciuta dal record sul
 * dispositivo o dal registro delle copie: vedi localTrackKind in local-tracks.ts).
 */
export type CreditSource = LocalTrackSource;

/** Testo accanto al link al brano/episodio, in base alla fonte. */
function sourceLinkLabel(source: CreditSource): string {
  switch (source) {
    case 'featured-download':
      return 'Brano su Solco';
    case 'audius-download':
      return 'Pagina originale del brano';
    case 'podcast-download':
      return 'Episodio originale';
    default:
      return 'Fonte originale';
  }
}

export function DownloadedTrackCredit({
  source,
  attribution,
  title,
}: {
  source: CreditSource;
  attribution: LocalTrackAttribution | null;
  /** Titolo del brano, solo per l'etichetta accessibile del link. */
  title?: string;
}) {
  // I file locali non portano crediti.
  if (source === 'local' || !attribution) return null;
  const { sourceName, sourceUrl, licenseName, licenseUrl, creditLine } = attribution;
  const hasLicense = Boolean(licenseName);
  const hasSourceLink = Boolean(sourceUrl);
  // Senza niente da mostrare non si rende una riga vuota.
  if (!creditLine && !sourceName && !hasLicense && !hasSourceLink) return null;

  return (
    <small className={styles.credit}>
      {creditLine ? (
        <span>{creditLine}</span>
      ) : sourceName ? (
        <span>Fonte: {sourceName}</span>
      ) : null}
      {hasLicense ? (
        <>
          <span aria-hidden="true"> · </span>
          <span>
            Licenza:{' '}
            {licenseUrl ? (
              <a href={licenseUrl} target="_blank" rel="noopener noreferrer">
                {licenseName}
                <span className="sr-only"> (si apre in una nuova scheda)</span>
              </a>
            ) : (
              licenseName
            )}
          </span>
        </>
      ) : null}
      {hasSourceLink && sourceUrl ? (
        <>
          <span aria-hidden="true"> · </span>
          <a href={sourceUrl} target="_blank" rel="noopener noreferrer">
            {sourceLinkLabel(source)}
            <span className="sr-only">
              {title ? `: ${title} ` : ' '}(si apre in una nuova scheda)
            </span>
          </a>
        </>
      ) : null}
    </small>
  );
}
