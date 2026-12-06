// @polsia:user-owned — testi della landing pubblica in più lingue (menu "Lingua" in alto).
// Solo la landing: il resto dell'app resta in italiano. La lingua si sceglie dal menu (ricordata
// su questo dispositivo), oppure con ?lang=xx nel link, altrimenti quella del browser se è tra
// quelle disponibili; l'italiano è la lingua di partenza. Modulo puro: niente I/O, testabile.

export const LANDING_LOCALES = [
  { code: 'it', label: 'Italiano' },
  { code: 'en', label: 'English' },
  { code: 'es', label: 'Español' },
  { code: 'fr', label: 'Français' },
  { code: 'de', label: 'Deutsch' },
  { code: 'pt', label: 'Português' },
] as const;

export type LandingLocale = (typeof LANDING_LOCALES)[number]['code'];
export const DEFAULT_LANDING_LOCALE: LandingLocale = 'it';
/** Chiave di localStorage della lingua scelta (per dispositivo). */
export const LANDING_LOCALE_STORAGE_KEY = 'solco:lang';

/** Piani mostrati sulla landing (gli id di solco-pro-pricing). */
export type LandingPlanId = 'free' | 'premium' | 'premium-plus' | 'family';

/** Regione usata per i numeri e i prezzi di ogni lingua (separatori delle migliaia, valuta). */
const LANDING_NUMBER_LOCALES: Record<LandingLocale, string> = {
  it: 'it-IT',
  en: 'en-IE',
  es: 'es-ES',
  fr: 'fr-FR',
  de: 'de-DE',
  pt: 'pt-BR',
};

/** Forma singolare ("one") e plurale ("other") di un testo, scelta con Intl.PluralRules. */
export type LandingPlural = { one: string; other: string };

export type LandingJourneyChapter = {
  id: 'groove' | 'interface' | 'player' | 'solco';
  number: string;
  range: string;
  name: string;
  headline: string;
  body: string;
};

export type LandingJourneyMessages = {
  regionLabel: string;
  controlsLabel: string;
  hintMouse: string;
  hintTouch: string;
  hintReduced: string;
  zoomLabel: string;
  brandMark: string;
  uiSearchPlaceholder: string;
  uiNav: [string, string, string, string, string];
  uiRoutes: [string, string, string];
  playerNowPlaying: string;
  playerLive: string;
  playerModes: Record<'music' | 'radio' | 'podcasts', { title: string; detail: string }>;
  chapters: [
    LandingJourneyChapter,
    LandingJourneyChapter,
    LandingJourneyChapter,
    LandingJourneyChapter,
  ];
};

export type LandingMessages = {
  languageLabel: string;
  vinylEffectLabel: string;
  kicker: string;
  titleLine1: string;
  titleLine2: string;
  lead: string;
  ctaStart: string;
  ctaLogin: string;
  listening: Record<'music' | 'radio' | 'podcasts', string>;
  legal: { before: string; terms: string; middle: string; privacy: string; after: string };
  plansEyebrow: string;
  plansTitle: string;
  plansLead: string;
  free: string;
  perMonth: string;
  perYear: (price: string) => string;
  recommended: string;
  planCtaFree: string;
  planCtaPaid: string;
  note: { before: string; strong: string; after: string };
  /** Avviso che l'app (dopo l'accesso) è in italiano; vuoto per l'italiano. */
  appLanguageNote: string;
  /** Link «Come funziona?» alla guida per chi inizia (/guida, solo in italiano: le altre lingue lo dicono). */
  guideLink: string;
  /**
   * Contatore pubblico degli iscritti sotto i pulsanti. `label` segue il numero grande ("12.345
   * iscritti a Solco"); `recent` sono i nuovi negli ultimi 7 giorni, `{n}` è il numero formattato.
   */
  signups: { label: LandingPlural; recent: LandingPlural };
  plans: Record<LandingPlanId, { tagline: string; perks: string[] }>;
  /** Sequenza cinematografica interattiva in quattro capitoli dal vinile a Solcomusic. */
  journey: LandingJourneyMessages;
};

const it: LandingMessages = {
  languageLabel: 'Lingua',
  vinylEffectLabel: 'Esplora i quattro capitoli del vinile Solcomusic',
  kicker: 'Musica · Radio dal vivo · Podcast',
  titleLine1: 'Tutta la musica.',
  titleLine2: 'Un solo player.',
  lead: 'Brani, radio dal vivo e podcast in un unico posto. Gratis. Accedi e parti.',
  ctaStart: 'Inizia gratis',
  ctaLogin: 'Accedi / Registrati',
  listening: { music: 'Musica', radio: 'Radio dal vivo', podcasts: 'Podcast' },
  legal: {
    before: 'Accedendo accetti i ',
    terms: 'Termini',
    middle: ' e la ',
    privacy: 'Privacy',
    after: '.',
  },
  plansEyebrow: 'PIANI',
  plansTitle: 'Scegli il tuo piano',
  plansLead: 'Passa a Premium quando vuoi. Prezzi in euro, al mese.',
  free: 'Gratis',
  perMonth: '/mese',
  perYear: (price) => `o ${price}/anno`,
  recommended: 'Consigliato',
  planCtaFree: 'Accedi',
  planCtaPaid: 'Accedi e abbonati',
  note: {
    before: 'Al primo abbonamento hai ',
    strong: '10 giorni di Premium gratis',
    after: '. Puoi disdire quando vuoi.',
  },
  appLanguageNote: '',
  guideLink: 'Come funziona? Leggi la guida',
  signups: {
    label: { one: 'iscritto a Solco', other: 'iscritti a Solco' },
    recent: { one: '+{n} nuovo negli ultimi 7 giorni', other: '+{n} nuovi negli ultimi 7 giorni' },
  },
  plans: {
    free: {
      tagline: 'Per iniziare',
      perks: ['10 ascolti al mese', 'Radio e YouTube senza limiti', 'Libreria e playlist'],
    },
    premium: {
      tagline: 'Il più scelto',
      perks: ['Ascolti illimitati', 'Cerca con l’AI', 'Ascolto in background illimitato'],
    },
    'premium-plus': {
      tagline: 'Per chi vuole di più',
      perks: ['Tutto Premium', 'Statistiche avanzate e temi extra', 'Creazione di brani'],
    },
    family: {
      tagline: 'Per tutta la famiglia',
      perks: ['Tutti i vantaggi Premium', 'Fino a 6 account', 'Un unico abbonamento'],
    },
  },
  journey: {
    regionLabel: 'Sequenza interattiva del vinile Solcomusic',
    controlsLabel: 'Capitoli della sequenza',
    hintMouse: 'Muovi il mouse da sinistra a destra nella scena',
    hintTouch: 'Scorri per attraversare i quattro capitoli',
    hintReduced: 'Sequenza in quattro passaggi (Riduci movimento attivo)',
    zoomLabel: 'Scala',
    brandMark: 'SOLCOMUSIC',
    uiSearchPlaceholder: 'Cerca brani, radio, podcast…',
    uiNav: ['Home', 'Cerca', 'Radio', 'Podcast', 'Libreria'],
    uiRoutes: ['Generi', 'Classifiche', 'Playlist'],
    playerNowPlaying: 'Ora in ascolto',
    playerLive: 'LIVE',
    playerModes: {
      music: { title: 'Musica', detail: 'Classifiche · Playlist · Coda' },
      radio: { title: 'Radio', detail: 'Radio dal vivo · LIVE' },
      podcasts: { title: 'Podcast', detail: 'Episodi · 1× · 1.25× · 1.5×' },
    },
    chapters: [
      {
        id: 'groove',
        number: '01',
        range: '0–25%',
        name: 'Il solco',
        headline: 'Da un solco nasce un’identità.',
        body: 'Nero profondo, riflessi radenti d’argento e anelli concentrici: il vinile ha dato forma al linguaggio visivo di Solco.',
      },
      {
        id: 'interface',
        number: '02',
        range: '25–50%',
        name: 'L’interfaccia',
        headline: 'Dal ritmo nasce l’interfaccia.',
        body: 'Le linee concentriche si allineano nella struttura reale di Solco: ricerca, generi, libreria e navigazione essenziale.',
      },
      {
        id: 'player',
        number: '03',
        range: '50–75%',
        name: 'Il player',
        headline: 'Tre modi di ascoltare. Un solo player.',
        body: 'Tre tracce convergono nel player di Solco: Musica, Radio dal vivo e Podcast condividono coda, velocità e dirette.',
      },
      {
        id: 'solco',
        number: '04',
        range: '75–100%',
        name: 'Solco',
        headline: 'Così prende forma Solcomusic.',
        body: 'Brani, radio dal vivo e podcast in un unico posto. Gratis. Accedi e parti.',
      },
    ],
  },
};

const en: LandingMessages = {
  languageLabel: 'Language',
  vinylEffectLabel: 'Dissolve the record into particles',
  kicker: 'Music · Live radio · Podcasts',
  titleLine1: 'All the music.',
  titleLine2: 'One player.',
  lead: 'Songs, live radio and podcasts in one place. Free. Log in and press play.',
  ctaStart: 'Start for free',
  ctaLogin: 'Log in / Sign up',
  listening: { music: 'Music', radio: 'Live radio', podcasts: 'Podcasts' },
  legal: {
    before: 'By logging in you accept the ',
    terms: 'Terms',
    middle: ' and the ',
    privacy: 'Privacy Policy',
    after: '.',
  },
  plansEyebrow: 'PLANS',
  plansTitle: 'Choose your plan',
  plansLead: 'Upgrade to Premium whenever you like. Prices in euros, per month.',
  free: 'Free',
  perMonth: '/month',
  perYear: (price) => `or ${price}/year`,
  recommended: 'Recommended',
  planCtaFree: 'Log in',
  planCtaPaid: 'Log in and subscribe',
  note: {
    before: 'Your first subscription comes with ',
    strong: '10 days of Premium for free',
    after: '. Cancel anytime.',
  },
  appLanguageNote: 'The app itself is in Italian for now.',
  guideLink: 'How it works (guide in Italian)',
  signups: {
    label: { one: 'person on Solco', other: 'people on Solco' },
    recent: { one: '+{n} new in the last 7 days', other: '+{n} new in the last 7 days' },
  },
  plans: {
    free: {
      tagline: 'To get started',
      perks: ['10 plays a month', 'Unlimited radio and YouTube', 'Library and playlists'],
    },
    premium: {
      tagline: 'Most popular',
      perks: ['Unlimited plays', 'Search with AI', 'Unlimited background listening'],
    },
    'premium-plus': {
      tagline: 'For those who want more',
      perks: ['Everything in Premium', 'Advanced stats and extra themes', 'Song creation'],
    },
    family: {
      tagline: 'For the whole family',
      perks: ['All Premium benefits', 'Up to 6 accounts', 'One single subscription'],
    },
  },
  journey: {
    regionLabel: 'Solcomusic interactive vinyl sequence',
    controlsLabel: 'Sequence chapters',
    hintMouse: 'Move your cursor left to right across the scene',
    hintTouch: 'Scroll naturally to move through the four chapters',
    hintReduced: 'Four-step sequence (Reduced motion active)',
    zoomLabel: 'Scale',
    brandMark: 'SOLCOMUSIC',
    uiSearchPlaceholder: 'Search songs, radio, podcasts…',
    uiNav: ['Home', 'Search', 'Radio', 'Podcasts', 'Library'],
    uiRoutes: ['Genres', 'Charts', 'Playlists'],
    playerNowPlaying: 'Now playing',
    playerLive: 'LIVE',
    playerModes: {
      music: { title: 'Music', detail: 'Charts · Playlists · Queue' },
      radio: { title: 'Radio', detail: 'Live radio · LIVE' },
      podcasts: { title: 'Podcasts', detail: 'Episodes · 1× · 1.25× · 1.5×' },
    },
    chapters: [
      {
        id: 'groove',
        number: '01',
        range: '0–25%',
        name: 'The groove',
        headline: 'From a groove comes an identity.',
        body: 'Deep black, grazing silver highlights and concentric rings: the vinyl shaped Solco’s visual language.',
      },
      {
        id: 'interface',
        number: '02',
        range: '25–50%',
        name: 'The interface',
        headline: 'From rhythm comes the interface.',
        body: 'Concentric lines align into Solco’s real structure: search, genres, library and focused navigation.',
      },
      {
        id: 'player',
        number: '03',
        range: '50–75%',
        name: 'The player',
        headline: 'Three ways to listen. One player.',
        body: 'Three tracks converge inside Solco’s player: Music, Live Radio and Podcasts share queue, speed and live streams.',
      },
      {
        id: 'solco',
        number: '04',
        range: '75–100%',
        name: 'Solco',
        headline: 'This is how Solcomusic takes shape.',
        body: 'Songs, live radio and podcasts in one place. Free. Log in and press play.',
      },
    ],
  },
};

const es: LandingMessages = {
  languageLabel: 'Idioma',
  vinylEffectLabel: 'Disolver el vinilo en partículas',
  kicker: 'Música · Radio en directo · Pódcasts',
  titleLine1: 'Toda la música.',
  titleLine2: 'Un solo reproductor.',
  lead: 'Canciones, radio en directo y pódcasts en un solo lugar. Gratis. Inicia sesión y dale al play.',
  ctaStart: 'Empieza gratis',
  ctaLogin: 'Iniciar sesión / Registrarse',
  listening: { music: 'Música', radio: 'Radio en directo', podcasts: 'Pódcasts' },
  legal: {
    before: 'Al iniciar sesión aceptas los ',
    terms: 'Términos',
    middle: ' y la ',
    privacy: 'Privacidad',
    after: '.',
  },
  plansEyebrow: 'PLANES',
  plansTitle: 'Elige tu plan',
  plansLead: 'Pásate a Premium cuando quieras. Precios en euros, al mes.',
  free: 'Gratis',
  perMonth: '/mes',
  perYear: (price) => `o ${price}/año`,
  recommended: 'Recomendado',
  planCtaFree: 'Iniciar sesión',
  planCtaPaid: 'Inicia sesión y suscríbete',
  note: {
    before: 'Con tu primera suscripción tienes ',
    strong: '10 días de Premium gratis',
    after: '. Puedes cancelar cuando quieras.',
  },
  appLanguageNote: 'Por ahora, la app está en italiano.',
  guideLink: 'Cómo funciona (guía en italiano)',
  signups: {
    label: { one: 'persona en Solco', other: 'personas en Solco' },
    recent: { one: '+{n} en los últimos 7 días', other: '+{n} en los últimos 7 días' },
  },
  plans: {
    free: {
      tagline: 'Para empezar',
      perks: ['40 reproducciones al mes', 'Radio y YouTube sin límites', 'Biblioteca y playlists'],
    },
    premium: {
      tagline: 'El más elegido',
      perks: ['Reproducciones ilimitadas', 'Busca con IA', 'Escucha en segundo plano ilimitada'],
    },
    'premium-plus': {
      tagline: 'Para quien quiere más',
      perks: ['Todo Premium', 'Estadísticas avanzadas y temas extra', 'Creación de canciones'],
    },
    family: {
      tagline: 'Para toda la familia',
      perks: ['Todas las ventajas Premium', 'Hasta 6 cuentas', 'Una sola suscripción'],
    },
  },
  journey: {
    regionLabel: 'Secuencia interactiva del vinilo Solcomusic',
    controlsLabel: 'Capítulos de la secuencia',
    hintMouse: 'Mueve el ratón de izquierda a derecha en la escena',
    hintTouch: 'Desplázate para recorrer los cuatro capítulos',
    hintReduced: 'Secuencia en cuatro pasos (Movimiento reducido activo)',
    zoomLabel: 'Escala',
    brandMark: 'SOLCOMUSIC',
    uiSearchPlaceholder: 'Buscar canciones, radio, pódcasts…',
    uiNav: ['Inicio', 'Buscar', 'Radio', 'Pódcasts', 'Biblioteca'],
    uiRoutes: ['Géneros', 'Listas', 'Playlists'],
    playerNowPlaying: 'Reproduciendo ahora',
    playerLive: 'EN VIVO',
    playerModes: {
      music: { title: 'Música', detail: 'Listas · Playlists · Cola' },
      radio: { title: 'Radio', detail: 'Radio en directo · EN VIVO' },
      podcasts: { title: 'Pódcasts', detail: 'Episodios · 1× · 1.25× · 1.5×' },
    },
    chapters: [
      {
        id: 'groove',
        number: '01',
        range: '0–25%',
        name: 'El surco',
        headline: 'De un surco nace una identidad.',
        body: 'Negro profundo, reflejos rasantes de plata y anillos concéntricos: el vinilo dio forma al lenguaje visual de Solco.',
      },
      {
        id: 'interface',
        number: '02',
        range: '25–50%',
        name: 'La interfaz',
        headline: 'Del ritmo nace la interfaz.',
        body: 'Las líneas concéntricas se alinean en la estructura real de Solco: búsqueda, géneros, biblioteca y navegación esencial.',
      },
      {
        id: 'player',
        number: '03',
        range: '50–75%',
        name: 'El reproductor',
        headline: 'Tres formas de escuchar. Un solo reproductor.',
        body: 'Tres pistas convergen en el reproductor de Solco: Música, Radio en directo y Pódcasts comparten cola y velocidad.',
      },
      {
        id: 'solco',
        number: '04',
        range: '75–100%',
        name: 'Solco',
        headline: 'Así toma forma Solcomusic.',
        body: 'Canciones, radio en directo y pódcasts en un solo lugar. Gratis. Inicia sesión y dale al play.',
      },
    ],
  },
};

const fr: LandingMessages = {
  languageLabel: 'Langue',
  vinylEffectLabel: 'Explorer les quatre chapitres du vinyle Solcomusic',
  kicker: 'Musique · Radio en direct · Podcasts',
  titleLine1: 'Toute la musique.',
  titleLine2: 'Un seul lecteur.',
  lead: 'Titres, radio en direct et podcasts au même endroit. Gratuit. Connectez-vous et c’est parti.',
  ctaStart: 'Commencer gratuitement',
  ctaLogin: 'Se connecter / S’inscrire',
  listening: { music: 'Musique', radio: 'Radio en direct', podcasts: 'Podcasts' },
  legal: {
    before: 'En vous connectant, vous acceptez les ',
    terms: 'Conditions d’utilisation',
    middle: ' et la ',
    privacy: 'Politique de confidentialité',
    after: '.',
  },
  plansEyebrow: 'FORMULES',
  plansTitle: 'Choisissez votre formule',
  plansLead: 'Passez à Premium quand vous voulez. Prix en euros, par mois.',
  free: 'Gratuit',
  perMonth: '/mois',
  perYear: (price) => `ou ${price}/an`,
  recommended: 'Recommandé',
  planCtaFree: 'Se connecter',
  planCtaPaid: 'Se connecter et s’abonner',
  note: {
    before: 'Avec votre premier abonnement, vous avez ',
    strong: '10 jours de Premium offerts',
    after: '. Résiliable à tout moment.',
  },
  appLanguageNote: 'Pour l’instant, l’application est en italien.',
  guideLink: 'Comment ça marche (guide en italien)',
  signups: {
    label: { one: 'inscrit sur Solco', other: 'inscrits sur Solco' },
    recent: {
      one: '+{n} nouveau ces 7 derniers jours',
      other: '+{n} nouveaux ces 7 derniers jours',
    },
  },
  plans: {
    free: {
      tagline: 'Pour commencer',
      perks: ['40 écoutes par mois', 'Radio et YouTube sans limite', 'Bibliothèque et playlists'],
    },
    premium: {
      tagline: 'Le plus choisi',
      perks: ['Écoutes illimitées', 'Recherche avec l’IA', 'Écoute en arrière-plan illimitée'],
    },
    'premium-plus': {
      tagline: 'Pour aller plus loin',
      perks: ['Tout Premium', 'Statistiques avancées et thèmes en plus', 'Création de titres'],
    },
    family: {
      tagline: 'Pour toute la famille',
      perks: ['Tous les avantages Premium', 'Jusqu’à 6 comptes', 'Un seul abonnement'],
    },
  },
  journey: {
    regionLabel: 'Séquence interactive du vinyle Solcomusic',
    controlsLabel: 'Chapitres de la séquence',
    hintMouse: 'Déplacez la souris de gauche à droite dans la scène',
    hintTouch: 'Faites défiler pour traverser les quatre chapitres',
    hintReduced: 'Séquence en quatre étapes (Mouvement réduit actif)',
    zoomLabel: 'Échelle',
    brandMark: 'SOLCOMUSIC',
    uiSearchPlaceholder: 'Rechercher titres, radio, podcasts…',
    uiNav: ['Accueil', 'Rechercher', 'Radio', 'Podcasts', 'Bibliothèque'],
    uiRoutes: ['Genres', 'Classements', 'Playlists'],
    playerNowPlaying: 'À l’écoute',
    playerLive: 'DIRECT',
    playerModes: {
      music: { title: 'Musique', detail: 'Classements · Playlists · File' },
      radio: { title: 'Radio', detail: 'Radio en direct · DIRECT' },
      podcasts: { title: 'Podcasts', detail: 'Épisodes · 1× · 1.25× · 1.5×' },
    },
    chapters: [
      {
        id: 'groove',
        number: '01',
        range: '0–25%',
        name: 'Le sillon',
        headline: 'D’un sillon naît une identité.',
        body: 'Noir profond, reflets rasants d’argent et anneaux concentriques : le vinyle a façonné le langage visuel de Solco.',
      },
      {
        id: 'interface',
        number: '02',
        range: '25–50%',
        name: 'L’interface',
        headline: 'Du rythme naît l’interface.',
        body: 'Les lignes concentriques s’alignent sur la vraie structure de Solco : recherche, genres, bibliothèque et navigation claire.',
      },
      {
        id: 'player',
        number: '03',
        range: '50–75%',
        name: 'Le lecteur',
        headline: 'Trois façons d’écouter. Un seul lecteur.',
        body: 'Trois pistes convergent dans le lecteur Solco : Musique, Radio en direct et Podcasts partagent file, vitesse et direct.',
      },
      {
        id: 'solco',
        number: '04',
        range: '75–100%',
        name: 'Solco',
        headline: 'Ainsi prend forme Solcomusic.',
        body: 'Titres, radio en direct et podcasts au même endroit. Gratuit. Connectez-vous et c’est parti.',
      },
    ],
  },
};

const de: LandingMessages = {
  languageLabel: 'Sprache',
  vinylEffectLabel: 'Die vier Kapitel des Solcomusic-Vinyls erkunden',
  kicker: 'Musik · Live-Radio · Podcasts',
  titleLine1: 'Die ganze Musik.',
  titleLine2: 'Ein einziger Player.',
  lead: 'Songs, Live-Radio und Podcasts an einem Ort. Kostenlos. Anmelden und loslegen.',
  ctaStart: 'Kostenlos starten',
  ctaLogin: 'Anmelden / Registrieren',
  listening: { music: 'Musik', radio: 'Live-Radio', podcasts: 'Podcasts' },
  legal: {
    before: 'Mit der Anmeldung akzeptierst du die ',
    terms: 'Nutzungsbedingungen',
    middle: ' und die ',
    privacy: 'Datenschutzerklärung',
    after: '.',
  },
  plansEyebrow: 'TARIFE',
  plansTitle: 'Wähle deinen Tarif',
  plansLead: 'Wechsle zu Premium, wann du willst. Preise in Euro, pro Monat.',
  free: 'Kostenlos',
  perMonth: '/Monat',
  perYear: (price) => `oder ${price}/Jahr`,
  recommended: 'Empfohlen',
  planCtaFree: 'Anmelden',
  planCtaPaid: 'Anmelden und abonnieren',
  note: {
    before: 'Beim ersten Abo bekommst du ',
    strong: '10 Tage Premium gratis',
    after: '. Jederzeit kündbar.',
  },
  appLanguageNote: 'Die App selbst ist vorerst auf Italienisch.',
  guideLink: 'So funktioniert’s (Anleitung auf Italienisch)',
  signups: {
    label: { one: 'Mitglied bei Solco', other: 'Mitglieder bei Solco' },
    recent: { one: '+{n} neues in den letzten 7 Tagen', other: '+{n} neue in den letzten 7 Tagen' },
  },
  plans: {
    free: {
      tagline: 'Zum Einstieg',
      perks: [
        '40 Wiedergaben pro Monat',
        'Radio und YouTube ohne Limit',
        'Bibliothek und Playlists',
      ],
    },
    premium: {
      tagline: 'Am beliebtesten',
      perks: ['Unbegrenzte Wiedergaben', 'Suche mit KI', 'Unbegrenztes Hören im Hintergrund'],
    },
    'premium-plus': {
      tagline: 'Für alle, die mehr wollen',
      perks: ['Alles aus Premium', 'Erweiterte Statistiken und Extra-Designs', 'Songs erstellen'],
    },
    family: {
      tagline: 'Für die ganze Familie',
      perks: ['Alle Premium-Vorteile', 'Bis zu 6 Konten', 'Ein einziges Abo'],
    },
  },
  journey: {
    regionLabel: 'Interaktive Vinyl-Sequenz von Solcomusic',
    controlsLabel: 'Kapitel der Sequenz',
    hintMouse: 'Maus von links nach rechts über die Szene bewegen',
    hintTouch: 'Scrolle durch alle vier Kapitel',
    hintReduced: 'Vier Schritte in Folge (Bewegung reduzieren aktiv)',
    zoomLabel: 'Zoom',
    brandMark: 'SOLCOMUSIC',
    uiSearchPlaceholder: 'Songs, Radio, Podcasts suchen…',
    uiNav: ['Start', 'Suche', 'Radio', 'Podcasts', 'Bibliothek'],
    uiRoutes: ['Genres', 'Charts', 'Playlists'],
    playerNowPlaying: 'Läuft gerade',
    playerLive: 'LIVE',
    playerModes: {
      music: { title: 'Musik', detail: 'Charts · Playlists · Warteschlange' },
      radio: { title: 'Radio', detail: 'Live-Radio · LIVE' },
      podcasts: { title: 'Podcasts', detail: 'Folgen · 1× · 1.25× · 1.5×' },
    },
    chapters: [
      {
        id: 'groove',
        number: '01',
        range: '0–25%',
        name: 'Die Rille',
        headline: 'Aus einer Rille entsteht eine Identität.',
        body: 'Tiefes Schwarz, streifendes Silberlicht und konzentrische Ringe: Das Vinyl prägt die Bildsprache von Solco.',
      },
      {
        id: 'interface',
        number: '02',
        range: '25–50%',
        name: 'Die Oberfläche',
        headline: 'Aus dem Rhythmus entsteht die Oberfläche.',
        body: 'Konzentrische Linien ordnen sich zur echten Solco-Struktur: Suche, Genres, Bibliothek und klare Navigation.',
      },
      {
        id: 'player',
        number: '03',
        range: '50–75%',
        name: 'Der Player',
        headline: 'Drei Arten zu hören. Ein einziger Player.',
        body: 'Drei Spuren treffen im Solco-Player zusammen: Musik, Live-Radio und Podcasts teilen Warteschlange und Tempo.',
      },
      {
        id: 'solco',
        number: '04',
        range: '75–100%',
        name: 'Solco',
        headline: 'So nimmt Solcomusic Gestalt an.',
        body: 'Songs, Live-Radio und Podcasts an einem Ort. Kostenlos. Anmelden und loslegen.',
      },
    ],
  },
};

const pt: LandingMessages = {
  languageLabel: 'Idioma',
  vinylEffectLabel: 'Explorar os quatro capítulos do vinil Solcomusic',
  kicker: 'Música · Rádio ao vivo · Podcasts',
  titleLine1: 'Toda a música.',
  titleLine2: 'Um só player.',
  lead: 'Músicas, rádio ao vivo e podcasts em um só lugar. Grátis. Entre e comece a ouvir.',
  ctaStart: 'Comece grátis',
  ctaLogin: 'Entrar / Cadastrar-se',
  listening: { music: 'Música', radio: 'Rádio ao vivo', podcasts: 'Podcasts' },
  legal: {
    before: 'Ao entrar, você aceita os ',
    terms: 'Termos de uso',
    middle: ' e a ',
    privacy: 'Política de privacidade',
    after: '.',
  },
  plansEyebrow: 'PLANOS',
  plansTitle: 'Escolha o seu plano',
  plansLead: 'Mude para o Premium quando quiser. Preços em euros, por mês.',
  free: 'Grátis',
  perMonth: '/mês',
  perYear: (price) => `ou ${price}/ano`,
  recommended: 'Recomendado',
  planCtaFree: 'Entrar',
  planCtaPaid: 'Entre e assine',
  note: {
    before: 'Na primeira assinatura você ganha ',
    strong: '10 dias de Premium grátis',
    after: '. Cancele quando quiser.',
  },
  appLanguageNote: 'Por enquanto, o app está em italiano.',
  guideLink: 'Como funciona (guia em italiano)',
  signups: {
    label: { one: 'pessoa no Solco', other: 'pessoas no Solco' },
    recent: { one: '+{n} nos últimos 7 dias', other: '+{n} nos últimos 7 dias' },
  },
  plans: {
    free: {
      tagline: 'Para começar',
      perks: ['40 reproduções por mês', 'Rádio e YouTube sem limites', 'Biblioteca e playlists'],
    },
    premium: {
      tagline: 'O mais escolhido',
      perks: ['Reproduções ilimitadas', 'Pesquise com IA', 'Ouça em segundo plano sem limites'],
    },
    'premium-plus': {
      tagline: 'Para quem quer mais',
      perks: ['Tudo do Premium', 'Estatísticas avançadas e temas extras', 'Criação de músicas'],
    },
    family: {
      tagline: 'Para toda a família',
      perks: ['Todas as vantagens do Premium', 'Até 6 contas', 'Uma única assinatura'],
    },
  },
  journey: {
    regionLabel: 'Sequência interativa do vinil Solcomusic',
    controlsLabel: 'Capítulos da sequência',
    hintMouse: 'Mova o mouse da esquerda para a direita na cena',
    hintTouch: 'Role naturalmente pelos quatro capítulos',
    hintReduced: 'Sequência em quatro passos (Movimento reduzido ativo)',
    zoomLabel: 'Escala',
    brandMark: 'SOLCOMUSIC',
    uiSearchPlaceholder: 'Buscar músicas, rádio, podcasts…',
    uiNav: ['Início', 'Buscar', 'Rádio', 'Podcasts', 'Biblioteca'],
    uiRoutes: ['Gêneros', 'Paradas', 'Playlists'],
    playerNowPlaying: 'Ouvindo agora',
    playerLive: 'AO VIVO',
    playerModes: {
      music: { title: 'Música', detail: 'Paradas · Playlists · Fila' },
      radio: { title: 'Rádio', detail: 'Rádio ao vivo · AO VIVO' },
      podcasts: { title: 'Podcasts', detail: 'Episódios · 1× · 1.25× · 1.5×' },
    },
    chapters: [
      {
        id: 'groove',
        number: '01',
        range: '0–25%',
        name: 'O sulco',
        headline: 'De um sulco nasce uma identidade.',
        body: 'Preto profundo, reflexos rasantes de prata e anéis concêntricos: o vinil moldou a linguagem visual do Solco.',
      },
      {
        id: 'interface',
        number: '02',
        range: '25–50%',
        name: 'A interface',
        headline: 'Do ritmo nasce a interface.',
        body: 'As linhas concêntricas se alinham na estrutura real do Solco: busca, gêneros, biblioteca e navegação essencial.',
      },
      {
        id: 'player',
        number: '03',
        range: '50–75%',
        name: 'O player',
        headline: 'Três jeitos de ouvir. Um só player.',
        body: 'Três trilhas convergem no player do Solco: Música, Rádio ao vivo e Podcasts compartilham fila e velocidade.',
      },
      {
        id: 'solco',
        number: '04',
        range: '75–100%',
        name: 'Solco',
        headline: 'Assim nasce o Solcomusic.',
        body: 'Músicas, rádio ao vivo e podcasts em um só lugar. Grátis. Entre e comece a ouvir.',
      },
    ],
  },
};

export const LANDING_MESSAGES: Record<LandingLocale, LandingMessages> = { it, en, es, fr, de, pt };

/** true se `value` è un codice lingua disponibile sulla landing. */
export function isLandingLocale(value: unknown): value is LandingLocale {
  return typeof value === 'string' && LANDING_LOCALES.some((locale) => locale.code === value);
}

/** La lingua da un tag BCP 47 ("pt-BR" → "pt"), se disponibile. */
export function landingLocaleFromTag(tag: string | null | undefined): LandingLocale | null {
  const primary = (tag ?? '').trim().toLowerCase().split(/[-_]/)[0] ?? '';
  return isLandingLocale(primary) ? primary : null;
}

/**
 * Lingua della landing: ?lang= nel link, poi la scelta salvata su questo dispositivo, poi la prima
 * lingua del browser disponibile, infine l'italiano.
 */
export function resolveLandingLocale(input: {
  param?: string | null;
  stored?: string | null;
  browser?: readonly string[];
}): LandingLocale {
  return (
    landingLocaleFromTag(input.param) ??
    (isLandingLocale(input.stored) ? input.stored : null) ??
    (input.browser ?? []).map(landingLocaleFromTag).find((code) => code !== null) ??
    DEFAULT_LANDING_LOCALE
  );
}

/** Prezzo in euro nel formato della lingua (es. "4,99 €", "€4.99"); 0 = "Gratis"/"Free"… */
export function formatLandingPrice(cents: number, locale: LandingLocale): string {
  if (cents === 0) return LANDING_MESSAGES[locale].free;
  return new Intl.NumberFormat(LANDING_NUMBER_LOCALES[locale], {
    style: 'currency',
    currency: 'EUR',
  }).format(cents / 100);
}

/** Numero intero nel formato della lingua (es. "12.345", "12,345", "12 345"). */
export function formatLandingNumber(value: number, locale: LandingLocale): string {
  return new Intl.NumberFormat(LANDING_NUMBER_LOCALES[locale], { maximumFractionDigits: 0 }).format(
    value,
  );
}

/** Singolare o plurale secondo le regole della lingua (categoria "one" → singolare). */
export function pickLandingPlural(forms: LandingPlural, count: number, locale: LandingLocale) {
  return new Intl.PluralRules(LANDING_NUMBER_LOCALES[locale]).select(count) === 'one'
    ? forms.one
    : forms.other;
}
