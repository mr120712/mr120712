// @polsia:user-owned — contratto del segnale di visita (POST /api/visits): il beacon del browser
// (src/components/custom/visit-beacon.tsx) e la route importano lo stesso schema. Porta solo il
// percorso della pagina e, alla prima pagina, l'indirizzo di provenienza: niente cookie, niente
// identificativi, niente dati personali.
import { z } from 'zod';
import { CAMPAIGN_VALUE_PATTERN } from '@/lib/campaign';

export const VISIT_PATH_MAX_LENGTH = 200;
export const VISIT_REFERRER_MAX_LENGTH = 2048;

const campaignValue = z.string().regex(CAMPAIGN_VALUE_PATTERN);

/** Campagna del link di arrivo (utm_*): etichette scelte da Solco, non dati della persona. */
export const VisitCampaignSchema = z
  .object({
    source: campaignValue,
    medium: campaignValue.optional(),
    campaign: campaignValue.optional(),
    content: campaignValue.optional(),
  })
  .strict();
export type VisitCampaign = z.infer<typeof VisitCampaignSchema>;

export const SiteVisitBeaconSchema = z
  .object({
    /** Percorso della pagina (solo pathname, senza query né frammento). */
    path: z.string().min(1).max(VISIT_PATH_MAX_LENGTH),
    /** `document.referrer` della prima pagina della visita; il server ne tiene solo l'host. */
    referrer: z.string().max(VISIT_REFERRER_MAX_LENGTH).optional(),
    /** Campagna del link di arrivo, solo alla prima pagina e solo se il link la porta. */
    utm: VisitCampaignSchema.optional(),
  })
  .strict();

export type SiteVisitBeacon = z.infer<typeof SiteVisitBeaconSchema>;

/** Tipi di sorgente che il player può avviare (playbackMode). */
export const LISTEN_SOURCES = [
  'audius',
  'radio',
  'podcast',
  'jamendo',
  'upload',
  'youtube',
  'song',
  'local',
] as const;

/**
 * Segnale «ascolto avviato» (POST /api/visits/listen): parte una volta per pagina caricata, quando
 * un brano ha suonato davvero. Porta solo il tipo di sorgente e, se la scheda la ricorda, la
 * campagna di arrivo: nessun brano, nessun utente.
 */
export const ListenStartBeaconSchema = z
  .object({
    source: z.enum(LISTEN_SOURCES),
    utm: VisitCampaignSchema.optional(),
  })
  .strict();
export type ListenStartBeacon = z.infer<typeof ListenStartBeaconSchema>;
