// @polsia:user-owned — concept editoriale di esempio, mai presentato come generazione live.
import { brandVisual } from '@/lib/brand';
import type { ContentStudioPlan } from '@/lib/contracts/content-studio';
import { LANDING_MESSAGES } from '@/lib/i18n/landing';

export const CONTENT_STUDIO_DEMO: ContentStudioPlan = {
  title: 'Il feed si avvolge',
  logline:
    'Un flusso di contenuti si ferma, prende forma e diventa un vinile. Dallo scorrere distratto al piacere di scegliere cosa ascoltare.',
  hook: 'Non tutto deve scorrere via.',
  tagline: brandVisual.og.tagline,
  cta: 'Apri Solcomusic',
  caption:
    'Non tutto deve scorrere via. Qualcosa resta. Musica, radio dal vivo e podcast: trova il tuo prossimo ascolto su Solcomusic.',
  aspectRatio: '9:16',
  durationSeconds: 24,
  scenes: [
    {
      start: 0,
      end: 3,
      visual:
        'Una striscia verticale di tessere tipografiche entra già in movimento. Si leggono Musica, Radio e Podcast. Una tessera rallenta mentre le altre continuano.',
      voiceover: '',
      onScreen: 'NON TUTTO',
      sound: 'Scatti tattili asciutti. Nessuna introduzione musicale lunga.',
      prompt:
        'Vertical premium motion design. Black background, warm-white owned brand typography. A continuous typographic feed scrolls upward. One tile resists the motion. Compose exact text as vector overlays, never synthesize lettering.',
    },
    {
      start: 3,
      end: 7,
      visual:
        'Il nastro si piega e si avvolge a spirale. Le tessere formano una superficie circolare nera con riflessi argento.',
      voiceover: '',
      onScreen: 'DEVE SCORRERE VIA.',
      sound: 'Gli scatti diventano ritmo. Una nota bassa accompagna la chiusura della spirale.',
      prompt:
        'Continue the same ribbon as it coils into a black vinyl record. Precise silver edge light, physical inertia, restrained camera movement, immaculate concentric geometry. No particles or borrowed album covers.',
    },
    {
      start: 7,
      end: 12,
      visual:
        'Macro del vinile. La luce scorre sui solchi: ciò che prima passava veloce ora ha una forma che resta.',
      voiceover: '',
      onScreen: 'QUALCOSA RESTA.',
      sound: 'Basso caldo e percussioni essenziali, composizione originale.',
      prompt:
        'Macro motion design of a vinyl surface. Warm silver grazing highlights trace clean grooves. Slow deliberate movement. Keep room for the exact Italian caption to be composited in editing.',
    },
    {
      start: 12,
      end: 17,
      visual:
        'Il disco si ricompone al centro. Un segno Play essenziale invita a scegliere un ascolto: una metafora visiva, senza simulare funzioni del sito.',
      voiceover: '',
      onScreen: 'SCEGLI IL TUO ASCOLTO.',
      sound: 'Tre note originali aprono lo spazio musicale.',
      prompt:
        'A centered vinyl record becomes a deliberate listening symbol. A minimal Play triangle appears on its center label. This is branded motion graphics, not a fictional product interface.',
    },
    {
      start: 17,
      end: 21,
      visual:
        'Musica, Radio e Podcast si dispongono con ordine intorno al vinile. Il marchio Solco entra con un movimento breve e netto.',
      voiceover: '',
      onScreen: 'MUSICA · RADIO · PODCAST',
      sound: 'Il ritmo si alleggerisce per far leggere il prodotto.',
      prompt:
        'Reveal the real brand name SOLCO and three simple product labels: music, live radio, podcasts. Black and near-white palette. Typography composited from exact owned copy. No numerical or price claims.',
    },
    {
      start: 21,
      end: 24,
      visual:
        'End card stabile: SOLCO, payoff e dominio. Un ultimo riflesso richiama il solco del vinile.',
      voiceover: '',
      onScreen: 'Ogni ascolto lascia un solco. / Apri Solcomusic',
      sound: 'Firma sonora di tre note e coda breve.',
      prompt:
        'Hold a clean brand end card for three full seconds. SOLCO, the exact brand tagline and the real website domain, composed as crisp vector typography. Subtle vinyl highlight, no distracting motion.',
    },
  ],
  claims: [
    {
      text: 'Il sito presenta musica, radio dal vivo e podcast.',
      sourceId: 'site-player',
      quote: LANDING_MESSAGES.it.kicker,
    },
    {
      text: 'Il payoff esistente del brand è “Ogni ascolto lascia un solco.”',
      sourceId: 'site-brand',
      quote: brandVisual.og.tagline,
    },
  ],
  productionNotes: [
    'Concept editoriale preparato per Solco; questo esempio non richiede una chiamata AI.',
    'La trasformazione del feed in vinile è una metafora pubblicitaria, non una funzionalità del sito.',
    'Usare soltanto materiali propri. Comporre testi e marchio in montaggio per mantenerli leggibili.',
    'Colonna sonora originale; questa versione funziona senza voce narrante.',
    'Lo studio produce copioni e prompt. Il rendering video è una fase di produzione separata.',
  ],
  originalityNote:
    'Concept originale sviluppato per questa proposta. Non è possibile certificare che nessuna campagna abbia mai usato un meccanismo simile.',
};
