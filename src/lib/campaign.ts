// @polsia:user-owned — campagne dei link di Solco (parametri utm_* dei link nei video YouTube e
// simili): lettura dal link di arrivo, link per un video, e ricordo nella scheda del browser.
// Sono etichette scelte da Solco (sorgente, mezzo, campagna, id del video): non identificano la
// persona. Il ricordo sta in sessionStorage (solo questa scheda, sparisce chiudendola): serve ad
// attribuire il primo ascolto alla campagna anche dopo registrazione e accesso.

/** Lettere, cifre, punto, trattino e trattino basso: come gli id dei video YouTube e gli slug. */
export const CAMPAIGN_VALUE_PATTERN = /^[A-Za-z0-9._-]{1,64}$/;

export type Campaign = {
  source: string;
  medium?: string;
  campaign?: string;
  content?: string;
};

const STORAGE_KEY = 'solco.campaign';

function value(raw: string | null | undefined): string | undefined {
  const text = raw?.trim();
  return text && CAMPAIGN_VALUE_PATTERN.test(text) ? text : undefined;
}

/** La campagna di una query string (`?utm_source=…`), o null se manca o non è valida la sorgente. */
export function readCampaign(search: string | null | undefined): Campaign | null {
  if (!search) return null;
  const params = new URLSearchParams(search);
  const source = value(params.get('utm_source'))?.toLowerCase();
  if (!source) return null;
  const medium = value(params.get('utm_medium'))?.toLowerCase();
  const campaign = value(params.get('utm_campaign'))?.toLowerCase();
  // L'id del video resta com'è: negli id di YouTube maiuscole e minuscole sono diverse.
  const content = value(params.get('utm_content'));
  return {
    source,
    ...(medium ? { medium } : {}),
    ...(campaign ? { campaign } : {}),
    ...(content ? { content } : {}),
  };
}

/** Campagna dei video YouTube di musica di sottofondo. */
export const YOUTUBE_BACKGROUND_CAMPAIGN = {
  source: 'youtube',
  medium: 'organic_video',
  campaign: 'musica-sottofondo',
} as const;

/**
 * Il link da mettere nella descrizione di un video: pagina di Solco + campagna + id del video.
 * `extra` aggiunge parametri della pagina (es. la sessione scelta). Lancia se l'id non è valido.
 */
export function campaignUrl(
  origin: string,
  path: string,
  videoId: string,
  extra: Record<string, string> = {},
): string {
  if (!CAMPAIGN_VALUE_PATTERN.test(videoId)) throw new RangeError('Id del video non valido.');
  const url = new URL(path, origin);
  for (const [key, item] of Object.entries(extra)) url.searchParams.set(key, item);
  url.searchParams.set('utm_source', YOUTUBE_BACKGROUND_CAMPAIGN.source);
  url.searchParams.set('utm_medium', YOUTUBE_BACKGROUND_CAMPAIGN.medium);
  url.searchParams.set('utm_campaign', YOUTUBE_BACKGROUND_CAMPAIGN.campaign);
  url.searchParams.set('utm_content', videoId);
  return url.toString();
}

/** Ricorda la campagna per questa scheda (lo storage può mancare o rifiutare: allora niente). */
export function rememberCampaign(campaign: Campaign): void {
  try {
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(campaign));
  } catch {
    // Senza storage resta l'attribuzione lato server (stessa impronta del giorno).
  }
}

/** La campagna ricordata in questa scheda, riconvalidata; null se assente o alterata. */
export function recallCampaign(): Campaign | null {
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const stored = JSON.parse(raw) as Partial<Record<keyof Campaign, unknown>>;
    const params = new URLSearchParams();
    for (const key of ['source', 'medium', 'campaign', 'content'] as const) {
      const item = stored[key];
      if (typeof item === 'string') params.set(`utm_${key}`, item);
    }
    return readCampaign(params.toString());
  } catch {
    return null;
  }
}
