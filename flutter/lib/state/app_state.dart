import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../api/models.dart';
import '../api/solco_api.dart';
import '../billing/iap_controller.dart';
import '../offline/offline_store.dart';
import '../player/player_controller.dart';
import 'settings.dart';

/// Il client API (creato una volta, con il cookie-jar persistente).
final apiProvider = FutureProvider<SolcoApi>((ref) => SolcoApi.create());

/// Il lettore audio, legato al client API.
final playerProvider = Provider<PlayerController?>((ref) {
  final api = ref.watch(apiProvider).valueOrNull;
  if (api == null) return null;
  // L'autoplay continuo legge l'impostazione corrente a coda finita (pigramente,
  // così un cambio dell'interruttore vale subito, senza ricreare il player).
  final controller = PlayerController(
    api,
    autoplayEnabled: () => ref.read(settingsProvider).autoplay,
  );
  ref.onDispose(controller.dispose);
  return controller;
});

/// L'utente connesso (null = non autenticato). Si ricarica dopo login/logout.
final sessionProvider = FutureProvider<SessionUser?>((ref) async {
  final api = await ref.watch(apiProvider.future);
  return api.getSession();
});

/// Brani in evidenza (self-hosted) per la Home, divisi in sezioni.
final featuredSectionsProvider = FutureProvider<List<FeaturedSection>>((ref) async {
  final api = await ref.watch(apiProvider.future);
  return api.featuredSections();
});

/// I cookie di sessione da passare alle copertine PRIVATE dei brani in evidenza (proxy same-origin).
final featuredCookieProvider = FutureProvider<Map<String, String>>((ref) async {
  final api = await ref.watch(apiProvider.future);
  return api.streamHeaders();
});

/// I Premi dell'utente: codice invito, amici, giorni di ascolto, Premium regalato.
final rewardsProvider = FutureProvider<RewardsSummary>((ref) async {
  final api = await ref.watch(apiProvider.future);
  return api.rewards();
});

/// Testo di ricerca corrente.
final searchQueryProvider = StateProvider<String>((ref) => '');

/// Risultati della ricerca (brani in evidenza, radio, podcast) per il testo corrente.
final searchResultsProvider = FutureProvider<SearchResults>((ref) async {
  final query = ref.watch(searchQueryProvider).trim();
  if (query.length < 2) return const SearchResults();
  final api = await ref.watch(apiProvider.future);
  return api.search(query);
});

/// La libreria dell'utente: cronologia, radio salvate, podcast seguiti.
/// Si ricarica con `ref.invalidate(libraryProvider)` dopo una modifica.
final libraryProvider = FutureProvider<LibraryData>((ref) async {
  final api = await ref.watch(apiProvider.future);
  return api.getLibrary();
});

/// Le playlist dell'utente.
final collectionsProvider = FutureProvider<List<Playlist>>((ref) async {
  final api = await ref.watch(apiProvider.future);
  return api.getCollections();
});

/// La collezione speciale "Preferiti" (kind 'favorites'), o null se non c'è ancora.
final favoritesProvider = Provider<Playlist?>((ref) {
  final collections = ref.watch(collectionsProvider).valueOrNull;
  if (collections == null) return null;
  for (final collection in collections) {
    if (collection.kind == 'favorites') return collection;
  }
  return null;
});

/// Scoperta radio: testo corrente + stazioni (vuoto = più votate).
final radioQueryProvider = StateProvider<String>((ref) => '');
final radioStationsProvider = FutureProvider<List<RadioStation>>((ref) async {
  final q = ref.watch(radioQueryProvider).trim();
  final api = await ref.watch(apiProvider.future);
  return api.radioStations(query: q.isEmpty ? null : q);
});

/// Scoperta podcast: testo corrente + podcast (vuoto = classifica).
final podcastQueryProvider = StateProvider<String>((ref) => '');
final podcastsProvider = FutureProvider<List<Podcast>>((ref) async {
  final q = ref.watch(podcastQueryProvider).trim();
  final api = await ref.watch(apiProvider.future);
  return api.podcasts(query: q.isEmpty ? null : q);
});

/// Dettaglio di un podcast (episodi), per id.
final podcastDetailProvider = FutureProvider.family<PodcastDetail, String>((ref, id) async {
  final api = await ref.watch(apiProvider.future);
  return api.podcastDetail(id);
});

/// Trascrizione di un episodio. Chiave: (podcastId, episodeKey).
final transcriptProvider =
    FutureProvider.family<PodcastTranscript, (String, String)>((ref, key) async {
  final api = await ref.watch(apiProvider.future);
  return api.podcastTranscript(key.$1, key.$2);
});

/// Ricerca YouTube: testo corrente + risultati (solo all'invio, consenso esplicito).
final youtubeQueryProvider = StateProvider<String>((ref) => '');
final youtubeResultsProvider = FutureProvider<List<YouTubeVideo>>((ref) async {
  final q = ref.watch(youtubeQueryProvider).trim();
  if (q.isEmpty) return const [];
  final api = await ref.watch(apiProvider.future);
  return api.youtubeSearch(q);
});

/// Store dei download offline (file + indice su disco).
final offlineStoreProvider = FutureProvider<OfflineStore>((ref) async {
  final api = await ref.watch(apiProvider.future);
  return OfflineStore.create(api);
});

/// I brani scaricati sul dispositivo. Si ricarica con `ref.invalidate(downloadsProvider)`.
final downloadsProvider = FutureProvider<List<DownloadedTrack>>((ref) async {
  final store = await ref.watch(offlineStoreProvider.future);
  return store.list();
});

/// Gli id dei brani scaricati, come insieme: «è scaricato?» costa O(1) invece di scorrere la lista.
/// Con `.select((ids) => ids.contains(id))` ogni pulsante si ricostruisce solo se cambia il SUO stato.
final downloadedIdsProvider = Provider<Set<String>>((ref) {
  final downloads = ref.watch(downloadsProvider).valueOrNull ?? const <DownloadedTrack>[];
  return {for (final d in downloads) d.qualifiedId};
});

/// Stato dell'abbonamento Premium (acquisto in-app). Si ricarica dopo una verifica riuscita.
final proStatusProvider = FutureProvider<ProStatus>((ref) async {
  final api = await ref.watch(apiProvider.future);
  return api.getProStatus();
});

/// Controller degli acquisti in-app, legato al client API. Dopo una verifica riuscita
/// invalida `proStatusProvider` così la UI si aggiorna.
final iapControllerProvider = Provider<IapController?>((ref) {
  final api = ref.watch(apiProvider).valueOrNull;
  if (api == null) return null;
  final controller = IapController(
    api,
    onEntitlementChanged: () => ref.invalidate(proStatusProvider),
  );
  ref.onDispose(controller.dispose);
  return controller;
});
