# Solco — app mobile nativa (Flutter)

Primo scheletro di un'app nativa (iOS + Android da un solo codice) che **riusa il
backend di Solco** (`https://www.solcomusic.online`). Il sito web resta invariato:
questa è una cartella separata, accanto a `android/` (la TWA attuale) e `ios/`
(l'app SwiftUI).

> ⚠️ **Non compilata né provata in questa sessione.** L'SDK Flutter non è
> installato nell'ambiente di sviluppo di Solco, quindi il codice è scritto con
> cura ma **va compilato e provato su una macchina con Flutter**. Aspettati
> qualche piccolo aggiustamento di versione dei pacchetti al primo `flutter pub get`.

## Cosa fa già (versione 0.7)

- **Accesso** con email e password, contro le API di Solco (`better-auth`): login,
  registrazione, sessione che sopravvive al riavvio (cookie salvato sul dispositivo).
- **Home**: i brani in evidenza di Solco divisi per sezione (`GET /api/music/home-tracks`)
  + riquadri "Sfoglia" con Radio, Podcast, YouTube e Preferiti.
- **Cerca**: ricerca unificata (`GET /api/music/search-all?featured=1`) fra brani in
  evidenza, radio e podcast, divisa per fonte. YouTube ha la sua schermata.
- **Libreria** (`GET /api/music/library` + `GET /api/music/collections`): cronologia
  (riascolto di radio/podcast, "svuota"), Preferiti e playlist (elenco dei brani: quelli
  YouTube o importati si ascoltano dal sito), radio salvate (riproducibili) e podcast
  seguiti (aprono gli episodi), con rimozione.
- **Brani non più disponibili**: i brani salvati in passato da una fonte che Solco non
  offre più restano elencati in cronologia, Preferiti e playlist, spenti e con il
  messaggio «Questo brano non è più disponibile su Solco.». Le copie già scaricate sul
  dispositivo restano ascoltabili dal file locale.
- **Radio**: scoperta (cerca o stazioni più votate) e riproduzione in diretta
  (badge "IN DIRETTA", niente seek) — `GET /api/music/radio` + stream proxy.
- **Podcast**: scoperta (cerca o classifica), dettaglio con gli episodi e riproduzione
  — `GET /api/music/podcasts(/<id>)` + stream proxy.
- **YouTube**: ricerca (`search-all` con consenso esplicito) e riproduzione con il
  **player UFFICIALE** (IFrame Player API in un `WebView`, `youtube_player_iframe`):
  niente download né estrazione, conforme ai termini. All'avvio mette in pausa il
  lettore audio; lista "Successivi" per passare al prossimo video.
- **Offline ("scarica il permesso")**: dal lettore a schermo intero scarichi sul
  dispositivo ciò che le licenze permettono (gli episodi dei podcast), riusando le
  rotte `POST .../download`. I file stanno su disco, i metadati
  in un indice locale; la sezione **"Scaricati"** in Libreria li elenca e li riproduce
  **senza rete** (è mostrata sempre, anche se la libreria online non risponde).
- **Lettore audio**: stream di brani in evidenza/radio/podcast con **just_audio**, in **background** e
  con i comandi sulla **schermata di blocco** (just_audio_background). **Mini-player**
  (toccalo per il **lettore a schermo intero**) con copertina grande, seek,
  precedente/play/successivo, **shuffle**, **ripetizione** (coda/uno), **coda** e
  avanzamento automatico. Unità unificata `PlayableItem` per tutte le fonti. Gli
  ascolti vengono registrati nella cronologia (`POST /api/music/library` → `record_play`).
  Con l'**autoplay continuo** (Impostazioni), a coda finita proseguono gli altri brani
  in evidenza.
- **Timer di spegnimento** (15/30/45/60 min o "alla fine del brano": mette in pausa da solo) e
  **velocità di riproduzione** (0,75×–2×, utile per i podcast; la velocità resta anche al
  brano successivo). Entrambi dal lettore a schermo intero, tutto lato client.
- **Mutazioni abilitate da nativo**: le rotte che modificano dati controllano
  `same-origin`; il client imposta l'header `Origin = baseUrl` sulle richieste non-GET,
  così le POST passano il controllo CSRF — come fa l'SDK. Perché funzioni,
  `kSolcoBaseUrl` deve combaciare con `NEXT_PUBLIC_APP_URL` del deploy.
- **Premium (acquisti in-app)**: dal Profilo apri la paywall e attivi Premium con un
  **abbonamento auto-rinnovabile** (Apple App Store / Google Play) usando il plugin ufficiale
  `in_app_purchase`. L'acquisto è legato all'account e **verificato lato server** (App Store Server
  API / Google Play Developer API): sblocca lo stesso Pro di Stripe/PayPal. "Ripristina acquisti"
  per chi cambia dispositivo. La configurazione degli store è in
  [docs/in-app-purchases.md](docs/in-app-purchases.md).
- Tema **vinile e rame**, allineato al sito. La palette è in `lib/theme.dart` e
  l’immagine della Home è inclusa nell’app.

## Cosa manca (prossimi passi)

- Riproduzione dei brani di playlist importati da YouTube / liste testuali.
- Accesso con Google (OAuth: va aperto in un browser di sistema con un deep link).
- Cartelle delle playlist, preferiti come sezione dedicata, "non mi interessa".

> **YouTube/WebView:** `youtube_player_iframe` tira dentro `webview_flutter`. Su
> Android serve `minSdkVersion` ≥ 19 e il permesso `INTERNET` (già richiesto da
> `just_audio_background`); su iOS nessuna configurazione extra. Li sistema
> `flutter create .` + `flutter pub get`.

## Come avviarla

Questa cartella contiene solo `pubspec.yaml` e `lib/`. Le cartelle di piattaforma
(`android/`, `ios/`, …) si generano con Flutter:

```bash
cd flutter
flutter create .          # genera android/ ios/ ecc. attorno a questo lib/
flutter pub get
flutter run               # con un dispositivo o emulatore collegato
```

Per Android, abilita in `android/app/src/main/AndroidManifest.xml` i permessi che
`just_audio_background` richiede (INTERNET, FOREGROUND_SERVICE, FOREGROUND_SERVICE_MEDIA_PLAYBACK,
WAKE_LOCK) e la MediaButtonReceiver — vedi la documentazione di `just_audio_background`.
Per iOS, in `ios/Runner/Info.plist` aggiungi `UIBackgroundModes` con `audio`.

Per puntare a un backend locale durante lo sviluppo, cambia `kSolcoBaseUrl` in
`lib/api/solco_api.dart`.

## Struttura

```
lib/
  main.dart                 avvio, auth-gate, navigazione (Home/Cerca/Libreria/Profilo)
  theme.dart                colori del marchio
  api/
    models.dart             PlayableItem (unità riproducibile, con localPath offline),
                            FeaturedTrack, FeaturedSection, SessionUser, HistoryEntry,
                            SavedStation, FollowedPodcast, LibraryData, Playlist,
                            RadioStation, Podcast, PodcastEpisode, PodcastDetail,
                            SearchResults, YouTubeVideo, DownloadedTrack
    solco_api.dart          client (dio + cookie + Origin sulle mutazioni) verso /api;
                            download offline (byte + metadati nell'header)
  offline/offline_store.dart  file audio su disco + indice JSON dei download
  state/app_state.dart      provider Riverpod (api, sessione, brani in evidenza, ricerca,
                            libreria, playlist, radio, podcast, youtube, player)
  player/player_controller.dart  lettore just_audio: coda di PlayableItem, shuffle,
                            ripetizione, seek, avanzamento automatico, registrazione ascolti
  billing/iap_controller.dart  acquisti in-app (in_app_purchase): query prodotti, acquisto
                            legato all'account, verifica lato server, ripristino
  screens/                  login, home, cerca, libreria, playlist, player_screen
                            (lettore a schermo intero), radio, podcast, podcast_detail,
                            youtube, youtube_player (WebView), premium (paywall), profilo
  widgets/                  featured_sections (Home), track_tile, mini_player (apre il
                            lettore a schermo intero)
```
