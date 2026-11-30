// Modelli dell'app Solco. Rispecchiano le risposte JSON del backend
// (src/lib/contracts/* del sito). Solo i campi che servono all'app.

/// Messaggio per i brani di una fonte che Solco non offre più (stesso testo del sito).
const String kRemovedSourceMessage = 'Questo brano non è più disponibile su Solco.';

/// true per gli id `audius:<id>`: ascolti e brani salvati in passato da una fonte che Solco non
/// offre più. Il server li elenca ancora (cronologia, Preferiti, playlist) ma non sono riproducibili.
bool isRemovedSourceId(String qualifiedId) => qualifiedId.startsWith('audius:');

/// Un'unità riproducibile dal lettore, indipendente dalla fonte (brani in evidenza,
/// radio, podcast, file scaricati). Lo `streamPath` è relativo all'origine; il lettore
/// vi antepone il baseUrl e passa il cookie di sessione.
class PlayableItem {
  PlayableItem({
    required this.qualifiedId,
    required this.title,
    required this.subtitle,
    this.artworkUrl,
    required this.streamPath,
    this.durationSeconds,
    this.isLive = false,
    required this.sourceLabel,
    required this.playbackMode,
    this.localPath,
  });

  final String qualifiedId;
  final String title;
  final String subtitle;
  final String? artworkUrl;
  final String streamPath;
  final int? durationSeconds;
  final bool isLive;
  final String sourceLabel; // "In evidenza" | "Radio" | nome del podcast
  final String playbackMode; // featured | radio | podcast | download
  /// Percorso di un file scaricato: se presente, si riproduce OFFLINE da qui.
  final String? localPath;

  bool get isOffline => localPath != null;
}

String _sourceLabelForMode(String mode) => mode == 'radio' ? 'Radio' : 'Podcast';

/// Un «brano in evidenza» self-hosted (messo dall'amministratore), da /api/music/home-tracks.
/// `streamUrl`/`artworkUrl` possono essere un percorso del proxy same-origin (file privato, servito
/// dal server coi cookie di sessione) oppure un URL pubblico del CDN Blob (diretto, senza cookie).
class FeaturedTrack {
  FeaturedTrack({
    required this.id,
    required this.title,
    this.artist,
    required this.streamUrl,
    this.durationSeconds,
    this.artworkUrl,
    this.artistSlug,
    this.shareId,
    this.offline = false,
  });

  final String id;
  final String title;
  final String? artist;
  final String streamUrl;
  final int? durationSeconds;
  final String? artworkUrl;
  final String? artistSlug;
  final String? shareId;
  final bool offline;

  factory FeaturedTrack.fromJson(Map<String, dynamic> json) => FeaturedTrack(
        id: json['id'] as String,
        title: json['title'] as String,
        artist: json['artist'] as String?,
        streamUrl: json['streamUrl'] as String,
        durationSeconds: (json['durationSeconds'] as num?)?.toInt(),
        artworkUrl: json['artworkUrl'] as String?,
        artistSlug: json['artistSlug'] as String?,
        shareId: json['shareId'] as String?,
        offline: json['offline'] as bool? ?? false,
      );

  PlayableItem toPlayable() => PlayableItem(
        qualifiedId: 'featured:$id',
        title: title,
        subtitle: (artist == null || artist!.isEmpty) ? 'In evidenza' : artist!,
        artworkUrl: artworkUrl,
        streamPath: streamUrl,
        durationSeconds: (durationSeconds != null && durationSeconds! > 0) ? durationSeconds : null,
        sourceLabel: 'In evidenza',
        playbackMode: 'featured',
      );
}

/// Una sezione di brani in evidenza (una cartella dello store; la radice è «In evidenza»).
class FeaturedSection {
  FeaturedSection({required this.id, required this.title, required this.items});
  final String id;
  final String title;
  final List<FeaturedTrack> items;

  factory FeaturedSection.fromJson(Map<String, dynamic> json) => FeaturedSection(
        id: (json['id'] as String?) ?? '',
        title: (json['title'] as String?) ?? 'In evidenza',
        items: ((json['items'] as List?) ?? const [])
            .whereType<Map<String, dynamic>>()
            .map(FeaturedTrack.fromJson)
            .toList(),
      );
}

/// Riepilogo dei «Premi» dell'utente (GET /api/rewards): codice invito, amici, giorni di ascolto che
/// contano, fedeltà e data di scadenza del Premium regalato.
class RewardsSummary {
  RewardsSummary({
    required this.code,
    this.founderNumber,
    required this.friendsJoined,
    required this.friendsQualified,
    required this.qualifyingDays,
    required this.nextRewardIn,
    this.loyaltyMonths,
    this.premiumUntil,
  });

  final String code;
  final int? founderNumber;
  final int friendsJoined;
  final int friendsQualified;
  final int qualifyingDays;
  final int nextRewardIn;
  final int? loyaltyMonths;
  final DateTime? premiumUntil;

  factory RewardsSummary.fromJson(Map<String, dynamic> json) {
    final friends = (json['friends'] as Map<String, dynamic>?) ?? const {};
    final listening = (json['listening'] as Map<String, dynamic>?) ?? const {};
    final premium = json['premiumUntil'];
    return RewardsSummary(
      code: (json['code'] as String?) ?? '',
      founderNumber: (json['founderNumber'] as num?)?.toInt(),
      friendsJoined: (friends['joined'] as num?)?.toInt() ?? 0,
      friendsQualified: (friends['qualified'] as num?)?.toInt() ?? 0,
      qualifyingDays: (listening['qualifyingDays'] as num?)?.toInt() ?? 0,
      nextRewardIn: (listening['nextRewardIn'] as num?)?.toInt() ?? 0,
      loyaltyMonths: (json['loyaltyMonths'] as num?)?.toInt(),
      premiumUntil: premium is String ? DateTime.tryParse(premium) : null,
    );
  }
}

/// Una riga del testo. `timeMs` = inizio della riga in millisecondi (testo sincronizzato); null nel
/// testo semplice.
class LyricsLine {
  LyricsLine({this.timeMs, required this.text});
  final int? timeMs;
  final String text;

  factory LyricsLine.fromJson(Map<String, dynamic> json) => LyricsLine(
        timeMs: (json['timeMs'] as num?)?.toInt(),
        text: (json['text'] as String?) ?? '',
      );
}

/// Il testo di un brano (stile Spotify), SOLO per i brani in evidenza con diritti dichiarati.
class Lyrics {
  Lyrics({required this.synced, required this.lines, this.credit});
  final bool synced;
  final List<LyricsLine> lines;
  final String? credit;

  factory Lyrics.fromJson(Map<String, dynamic> json) => Lyrics(
        synced: (json['kind'] as String?) == 'synced',
        lines: ((json['lines'] as List?) ?? const [])
            .whereType<Map<String, dynamic>>()
            .map(LyricsLine.fromJson)
            .toList(),
        credit: json['credit'] as String?,
      );
}

class SessionUser {
  SessionUser({required this.id, required this.name, required this.email});
  final String id;
  final String name;
  final String email;

  factory SessionUser.fromJson(Map<String, dynamic> json) {
    final user = (json['user'] as Map<String, dynamic>?) ?? json;
    return SessionUser(
      id: (user['id'] as String?) ?? '',
      name: (user['name'] as String?) ?? '',
      email: (user['email'] as String?) ?? '',
    );
  }
}

/// Una voce della cronologia (GET /api/music/library → history). Radio e podcast sono
/// riproducibili; le altre fonti (jamendo/youtube) per ora no. Le voci `audius:<id>` vengono da
/// una fonte rimossa: restano elencate ma non si riproducono più ([isRemovedSource]).
class HistoryEntry {
  HistoryEntry({
    required this.qualifiedId,
    required this.title,
    required this.artistName,
    this.artworkUrl,
    this.durationSeconds,
    required this.playbackMode,
    required this.playCount,
    required this.lastPlayedAt,
  });

  final String qualifiedId;
  final String title;
  final String artistName;
  final String? artworkUrl;
  final int? durationSeconds;
  final String playbackMode;
  final int playCount;
  final String lastPlayedAt;

  /// Ascolto salvato in passato da una fonte che Solco non offre più.
  bool get isRemovedSource => isRemovedSourceId(qualifiedId);

  /// Ricostruisce l'unità riproducibile dall'identificativo qualificato.
  /// Null per jamendo/youtube (non riproducibili nell'app per ora) e per le fonti rimosse.
  PlayableItem? toPlayable() {
    final q = qualifiedId;
    String? path;
    String? mode;
    if (q.startsWith('radio:')) {
      path = '/api/music/radio/${q.substring(6)}/stream';
      mode = 'radio';
    } else if (q.startsWith('podcast:')) {
      final rest = q.substring(8);
      final tilde = rest.indexOf('~');
      if (tilde > 0) {
        path =
            '/api/music/podcasts/${rest.substring(0, tilde)}/episodes/${rest.substring(tilde + 1)}/stream';
        mode = 'podcast';
      }
    }
    if (path == null || mode == null) return null;
    return PlayableItem(
      qualifiedId: q,
      title: title,
      subtitle: artistName,
      artworkUrl: artworkUrl,
      streamPath: path,
      durationSeconds: durationSeconds,
      isLive: mode == 'radio',
      sourceLabel: _sourceLabelForMode(mode),
      playbackMode: mode,
    );
  }

  factory HistoryEntry.fromJson(Map<String, dynamic> json) {
    final qualifiedId = (json['qualifiedId'] as String?) ?? '';
    return HistoryEntry(
      qualifiedId: qualifiedId,
      title: (json['title'] as String?) ?? 'Senza titolo',
      artistName: (json['artistName'] as String?) ?? '',
      // Il server toglie già la copertina alle fonti rimosse; qui per sicurezza non la si legge.
      artworkUrl: isRemovedSourceId(qualifiedId) ? null : json['artworkUrl'] as String?,
      durationSeconds: (json['durationSeconds'] as num?)?.toInt(),
      playbackMode: (json['playbackMode'] as String?) ?? '',
      playCount: (json['playCount'] as num?)?.toInt() ?? 1,
      lastPlayedAt: (json['lastPlayedAt'] as String?) ?? '',
    );
  }
}

/// Una stazione radio salvata (GET /api/music/library → stations).
class SavedStation {
  SavedStation({
    required this.stationId,
    required this.name,
    this.artworkUrl,
    this.country,
    this.homepage,
  });

  final String stationId;
  final String name;
  final String? artworkUrl;
  final String? country;
  final String? homepage;

  PlayableItem toPlayable() => PlayableItem(
        qualifiedId: 'radio:$stationId',
        title: name,
        subtitle: country ?? 'Radio',
        artworkUrl: artworkUrl,
        streamPath: '/api/music/radio/$stationId/stream',
        isLive: true,
        sourceLabel: 'Radio',
        playbackMode: 'radio',
      );

  factory SavedStation.fromJson(Map<String, dynamic> json) {
    return SavedStation(
      stationId: (json['stationId'] as String?) ?? '',
      name: (json['name'] as String?) ?? 'Stazione',
      artworkUrl: json['artworkUrl'] as String?,
      country: json['country'] as String?,
      homepage: json['homepage'] as String?,
    );
  }
}

/// Un podcast seguito (GET /api/music/library → podcasts).
class FollowedPodcast {
  FollowedPodcast({
    required this.podcastId,
    required this.title,
    this.author,
    this.artworkUrl,
  });

  final String podcastId;
  final String title;
  final String? author;
  final String? artworkUrl;

  factory FollowedPodcast.fromJson(Map<String, dynamic> json) {
    return FollowedPodcast(
      podcastId: (json['podcastId'] as String?) ?? '',
      title: (json['title'] as String?) ?? 'Podcast',
      author: json['author'] as String?,
      artworkUrl: json['artworkUrl'] as String?,
    );
  }
}

/// La libreria dell'utente in un colpo solo (GET /api/music/library).
class LibraryData {
  LibraryData({
    required this.history,
    required this.stations,
    required this.podcasts,
  });

  final List<HistoryEntry> history;
  final List<SavedStation> stations;
  final List<FollowedPodcast> podcasts;

  bool get isEmpty => history.isEmpty && stations.isEmpty && podcasts.isEmpty;

  factory LibraryData.fromJson(Map<String, dynamic> json) {
    List<T> list<T>(String key, T Function(Map<String, dynamic>) from) =>
        ((json[key] as List?) ?? const [])
            .whereType<Map<String, dynamic>>()
            .map(from)
            .toList();
    return LibraryData(
      history: list('history', HistoryEntry.fromJson),
      stations: list('stations', SavedStation.fromJson),
      podcasts: list('podcasts', FollowedPodcast.fromJson),
    );
  }
}

/// Un brano dentro una playlist (GET /api/music/collections → items).
class PlaylistItem {
  PlaylistItem({
    required this.id,
    required this.source,
    required this.sourceId,
    this.title,
    this.creatorName,
    this.artworkUrl,
    this.durationSeconds,
  });

  final String id;
  final String source; // youtube | song | audius (fonte rimossa: solo voci salvate in passato)
  final String sourceId;
  final String? title;
  final String? creatorName;
  final String? artworkUrl;
  final int? durationSeconds;

  /// Voce salvata in passato da una fonte che Solco non offre più: elencata, mai riproducibile.
  bool get isRemovedSource => source == 'audius';

  factory PlaylistItem.fromJson(Map<String, dynamic> json) {
    final source = (json['source'] as String?) ?? 'song';
    return PlaylistItem(
      id: (json['id'] as String?) ?? '',
      source: source,
      sourceId: (json['sourceId'] as String?) ?? '',
      title: json['title'] as String?,
      creatorName: json['creatorName'] as String?,
      // Il server toglie già la copertina alle fonti rimosse; qui per sicurezza non la si legge.
      artworkUrl: source == 'audius' ? null : json['artworkUrl'] as String?,
      durationSeconds: (json['durationSeconds'] as num?)?.toInt(),
    );
  }
}

/// (source, sourceId) favoritabili ricavati da un qualifiedId del player, oppure null se il brano
/// non è favoritabile (brani in evidenza, radio, podcast e file locali non sono tra le sorgenti
/// dei Preferiti: il server accetta solo 'youtube').
({String source, String sourceId})? favoriteTargetFor(String qualifiedId) {
  final youtube = RegExp(r'^youtube:([A-Za-z0-9_-]{11})$').firstMatch(qualifiedId);
  if (youtube != null) return (source: 'youtube', sourceId: youtube.group(1)!);
  return null;
}

/// Una playlist dell'utente (GET /api/music/collections → collections).
class Playlist {
  Playlist({
    required this.id,
    required this.name,
    required this.kind,
    required this.items,
  });

  final String id;
  final String name;
  final String kind;
  final List<PlaylistItem> items;

  factory Playlist.fromJson(Map<String, dynamic> json) {
    final items = ((json['items'] as List?) ?? const [])
        .whereType<Map<String, dynamic>>()
        .map(PlaylistItem.fromJson)
        .toList();
    return Playlist(
      id: (json['id'] as String?) ?? '',
      name: (json['name'] as String?) ?? 'Playlist',
      kind: (json['kind'] as String?) ?? 'playlist',
      items: items,
    );
  }
}

/// Una stazione radio dalla scoperta (GET /api/music/radio → stations).
class RadioStation {
  RadioStation({
    required this.id,
    required this.name,
    this.artworkUrl,
    this.country,
    this.tags = const [],
    this.bitrate,
  });

  final String id;
  final String name;
  final String? artworkUrl;
  final String? country;
  final List<String> tags;
  final int? bitrate;

  PlayableItem toPlayable() => PlayableItem(
        qualifiedId: 'radio:$id',
        title: name,
        subtitle: country ?? 'Radio',
        artworkUrl: artworkUrl,
        streamPath: '/api/music/radio/$id/stream',
        isLive: true,
        sourceLabel: 'Radio',
        playbackMode: 'radio',
      );

  factory RadioStation.fromJson(Map<String, dynamic> json) {
    return RadioStation(
      id: (json['id'] as String?) ?? '',
      name: (json['name'] as String?) ?? 'Stazione',
      artworkUrl: json['artworkUrl'] as String?,
      country: json['country'] as String?,
      tags: ((json['tags'] as List?) ?? const []).whereType<String>().toList(),
      bitrate: (json['bitrate'] as num?)?.toInt(),
    );
  }
}

/// Un podcast dalla scoperta (GET /api/music/podcasts → podcasts).
class Podcast {
  Podcast({
    required this.id,
    required this.title,
    this.author,
    this.artworkUrl,
    this.genre,
  });

  final String id;
  final String title;
  final String? author;
  final String? artworkUrl;
  final String? genre;

  factory Podcast.fromJson(Map<String, dynamic> json) {
    return Podcast(
      id: (json['id'] as String?) ?? '',
      title: (json['title'] as String?) ?? 'Podcast',
      author: json['author'] as String?,
      artworkUrl: json['artworkUrl'] as String?,
      genre: json['genre'] as String?,
    );
  }
}

/// Un episodio di un podcast (GET /api/music/podcasts/<id> → episodes).
class PodcastEpisode {
  PodcastEpisode({
    required this.key,
    required this.title,
    this.publishedAt,
    this.durationSeconds,
    this.description,
    this.artworkUrl,
    this.hasTranscript = false,
  });

  final String key;
  final String title;
  final String? publishedAt;
  final int? durationSeconds;
  final String? description;
  final String? artworkUrl;

  /// L'episodio ha un trascritto (tag podcast:transcript nel feed).
  final bool hasTranscript;

  PlayableItem toPlayable({
    required String podcastId,
    required String podcastTitle,
    String? podcastArtwork,
  }) =>
      PlayableItem(
        qualifiedId: 'podcast:$podcastId~$key',
        title: title,
        subtitle: podcastTitle,
        artworkUrl: artworkUrl ?? podcastArtwork,
        streamPath: '/api/music/podcasts/$podcastId/episodes/$key/stream',
        durationSeconds: durationSeconds,
        sourceLabel: podcastTitle,
        playbackMode: 'podcast',
      );

  factory PodcastEpisode.fromJson(Map<String, dynamic> json) {
    return PodcastEpisode(
      key: (json['key'] as String?) ?? '',
      title: (json['title'] as String?) ?? 'Episodio',
      publishedAt: json['publishedAt'] as String?,
      durationSeconds: (json['durationSeconds'] as num?)?.toInt(),
      description: json['description'] as String?,
      artworkUrl: json['artworkUrl'] as String?,
      hasTranscript: json['hasTranscript'] == true,
    );
  }
}

/// Un segmento della trascrizione di un episodio.
class TranscriptCue {
  TranscriptCue({required this.startSeconds, required this.text});

  /// Secondi di inizio del segmento (null se il formato non è temporizzato).
  final double? startSeconds;
  final String text;

  factory TranscriptCue.fromJson(Map<String, dynamic> json) {
    return TranscriptCue(
      startSeconds: (json['startSeconds'] as num?)?.toDouble(),
      text: (json['text'] as String?) ?? '',
    );
  }
}

/// Trascrizione di un episodio (tag podcast:transcript del feed).
class PodcastTranscript {
  PodcastTranscript({required this.available, required this.timed, required this.cues});

  final bool available;

  /// true se almeno un cue ha un tempo: si può sincronizzare e saltare a un punto.
  final bool timed;
  final List<TranscriptCue> cues;

  factory PodcastTranscript.fromJson(Map<String, dynamic> json) {
    return PodcastTranscript(
      available: json['available'] == true,
      timed: json['timed'] == true,
      cues: ((json['cues'] as List?) ?? const [])
          .whereType<Map<String, dynamic>>()
          .map(TranscriptCue.fromJson)
          .toList(),
    );
  }
}

/// Dettaglio di un podcast con i suoi episodi (GET /api/music/podcasts/<id>).
class PodcastDetail {
  PodcastDetail({required this.podcast, required this.episodes});
  final Podcast? podcast;
  final List<PodcastEpisode> episodes;

  factory PodcastDetail.fromJson(Map<String, dynamic> json) {
    final podcastJson = json['podcast'] as Map<String, dynamic>?;
    return PodcastDetail(
      podcast: podcastJson != null ? Podcast.fromJson(podcastJson) : null,
      episodes: ((json['episodes'] as List?) ?? const [])
          .whereType<Map<String, dynamic>>()
          .map(PodcastEpisode.fromJson)
          .toList(),
    );
  }
}

/// Risultati della ricerca unificata (GET /api/music/search-all?featured=1 → sources): brani in
/// evidenza di Solco, radio e podcast. YouTube ha la sua schermata (ricerca solo all'invio).
class SearchResults {
  const SearchResults({
    this.featured = const [],
    this.stations = const [],
    this.podcasts = const [],
  });

  final List<FeaturedTrack> featured;
  final List<RadioStation> stations;
  final List<Podcast> podcasts;

  bool get isEmpty => featured.isEmpty && stations.isEmpty && podcasts.isEmpty;

  factory SearchResults.fromJson(Map<String, dynamic> json) {
    final sources = (json['sources'] as Map<String, dynamic>?) ?? const {};
    List<T> section<T>(String source, String key, T Function(Map<String, dynamic>) from) {
      final data = sources[source];
      if (data is! Map<String, dynamic>) return <T>[];
      return ((data[key] as List?) ?? const [])
          .whereType<Map<String, dynamic>>()
          .map(from)
          .toList();
    }

    return SearchResults(
      featured: section('featured', 'tracks', FeaturedTrack.fromJson),
      stations: section('radio', 'stations', RadioStation.fromJson),
      podcasts: section('podcasts', 'podcasts', Podcast.fromJson),
    );
  }
}

/// Un video YouTube dalla ricerca (GET /api/music/search-all → sources.youtube.videos).
/// Si riproduce solo col player ufficiale YouTube (IFrame API in un WebView).
class YouTubeVideo {
  YouTubeVideo({
    required this.videoId,
    required this.title,
    required this.channelTitle,
    this.thumbnailUrl,
    this.description,
    this.publishedAt,
  });

  final String videoId;
  final String title;
  final String channelTitle;
  final String? thumbnailUrl;
  final String? description;
  final String? publishedAt;

  factory YouTubeVideo.fromJson(Map<String, dynamic> json) {
    return YouTubeVideo(
      videoId: (json['videoId'] as String?) ?? '',
      title: (json['title'] as String?) ?? 'Senza titolo',
      channelTitle: (json['channelTitle'] as String?) ?? '',
      thumbnailUrl: json['thumbnailUrl'] as String?,
      description: json['description'] as String?,
      publishedAt: json['publishedAt'] as String?,
    );
  }
}

/// Un brano scaricato sul dispositivo ("scarica il permesso"). Metadati salvati
/// nell'indice locale; il file audio sta su disco in `filePath`.
class DownloadedTrack {
  DownloadedTrack({
    required this.downloadKey,
    required this.qualifiedId,
    required this.title,
    this.artist,
    this.album,
    this.artworkUrl,
    this.durationSeconds,
    required this.mimeType,
    required this.source,
    required this.filePath,
    this.creditLine,
    this.sourceName,
    this.licenseName,
    this.licenseUrl,
    this.sourceUrl,
  });

  final String downloadKey;
  final String qualifiedId;
  final String title;
  final String? artist;
  final String? album;
  final String? artworkUrl;
  final int? durationSeconds;
  final String mimeType;
  // podcast-download, oppure audius-download: copie scaricate in passato da una fonte rimossa
  // (il file resta sul dispositivo e si riascolta, ma non si può più riscaricare).
  final String source;
  final String filePath;
  final String? creditLine;
  final String? sourceName;
  final String? licenseName;
  final String? licenseUrl;
  final String? sourceUrl;

  bool get _isPodcast => source == 'podcast-download';

  /// Copia scaricata in passato da una fonte che Solco non offre più.
  bool get isRemovedSource => source == 'audius-download' || isRemovedSourceId(qualifiedId);

  String get playbackMode => _isPodcast ? 'podcast' : 'download';
  String get sourceLabel => _isPodcast ? (album ?? 'Podcast') : 'Scaricato';

  /// Copertina da mostrare: nessuna per le fonti rimosse, così l'app non le contatta più.
  String? get displayArtworkUrl => isRemovedSource ? null : artworkUrl;

  PlayableItem toPlayable() => PlayableItem(
        qualifiedId: qualifiedId,
        title: title,
        subtitle: artist ?? sourceLabel,
        artworkUrl: displayArtworkUrl,
        streamPath: '',
        durationSeconds: durationSeconds,
        sourceLabel: sourceLabel,
        playbackMode: playbackMode,
        localPath: filePath,
      );

  Map<String, dynamic> toJson() => {
        'downloadKey': downloadKey,
        'qualifiedId': qualifiedId,
        'title': title,
        'artist': artist,
        'album': album,
        'artworkUrl': artworkUrl,
        'durationSeconds': durationSeconds,
        'mimeType': mimeType,
        'source': source,
        'filePath': filePath,
        'creditLine': creditLine,
        'sourceName': sourceName,
        'licenseName': licenseName,
        'licenseUrl': licenseUrl,
        'sourceUrl': sourceUrl,
      };

  factory DownloadedTrack.fromJson(Map<String, dynamic> json) {
    return DownloadedTrack(
      downloadKey: (json['downloadKey'] as String?) ?? '',
      qualifiedId: (json['qualifiedId'] as String?) ?? '',
      title: (json['title'] as String?) ?? 'Senza titolo',
      artist: json['artist'] as String?,
      album: json['album'] as String?,
      artworkUrl: json['artworkUrl'] as String?,
      durationSeconds: (json['durationSeconds'] as num?)?.toInt(),
      mimeType: (json['mimeType'] as String?) ?? 'audio/mpeg',
      source: (json['source'] as String?) ?? '',
      filePath: (json['filePath'] as String?) ?? '',
      creditLine: json['creditLine'] as String?,
      sourceName: json['sourceName'] as String?,
      licenseName: json['licenseName'] as String?,
      licenseUrl: json['licenseUrl'] as String?,
      sourceUrl: json['sourceUrl'] as String?,
    );
  }
}

/// Stato dell'abbonamento in-app dell'utente (GET /api/solco-pro/iap/status).
class ProStatus {
  const ProStatus({required this.active, this.validUntil, this.planId});
  final bool active;
  final DateTime? validUntil;
  final String? planId;

  factory ProStatus.fromJson(Map<String, dynamic> json) => ProStatus(
        active: json['active'] == true,
        validUntil: json['validUntil'] is String
            ? DateTime.tryParse(json['validUntil'] as String)
            : null,
        planId: json['planId'] as String?,
      );

  static const none = ProStatus(active: false);
}

/// Un prodotto in-app offerto dal catalogo del backend.
class IapProduct {
  const IapProduct({
    required this.productId,
    required this.planId,
    required this.period,
    required this.label,
  });
  final String productId;
  final String planId;
  final String period; // month | year
  final String label;

  factory IapProduct.fromJson(Map<String, dynamic> json) => IapProduct(
        productId: json['productId'] as String,
        planId: (json['planId'] as String?) ?? '',
        period: (json['period'] as String?) ?? 'month',
        label: (json['label'] as String?) ?? '',
      );
}

/// Catalogo IAP: prodotti, disponibilità per piattaforma e token di account (UUID da passare
/// allo store per legare l'acquisto a questo utente). GET /api/solco-pro/iap/products.
class IapCatalog {
  const IapCatalog({
    required this.available,
    required this.appleAvailable,
    required this.googleAvailable,
    required this.products,
    required this.accountToken,
  });
  final bool available;
  final bool appleAvailable;
  final bool googleAvailable;
  final List<IapProduct> products;
  final String accountToken;

  factory IapCatalog.fromJson(Map<String, dynamic> json) {
    final platforms = json['platforms'] as Map<String, dynamic>? ?? const {};
    final list = (json['products'] as List?) ?? const [];
    return IapCatalog(
      available: json['available'] == true,
      appleAvailable: platforms['apple'] == true,
      googleAvailable: platforms['google'] == true,
      products:
          list.whereType<Map<String, dynamic>>().map(IapProduct.fromJson).toList(),
      accountToken: (json['accountToken'] as String?) ?? '',
    );
  }
}

/// Esito della verifica di un acquisto in-app (POST /api/solco-pro/iap/verify).
class IapVerifyResult {
  const IapVerifyResult({required this.ok, this.active = false, this.reason});
  final bool ok;
  final bool active;
  final String? reason;

  factory IapVerifyResult.fromJson(Map<String, dynamic> json) => IapVerifyResult(
        ok: json['ok'] == true,
        active: json['active'] == true,
        reason: json['reason'] as String?,
      );
}
