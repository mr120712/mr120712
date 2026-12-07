// @polsia:user-owned — modelli delle funzioni del sito usate dall'app: brani in evidenza, limite Free,
// radio, podcast, Libreria, Premium e acquisti in-app. Le forme seguono i contratti del sito
// (src/lib/contracts/home-tracks.ts, library.ts, src/app/api/music/access, src/app/api/solco-pro/iap).
import Foundation

// MARK: - Brani in evidenza (GET /api/music/home-tracks)

struct HomeTrack: Decodable, Identifiable, Hashable {
    let id: String
    let title: String
    let artist: String?
    let streamUrl: String
    let durationSeconds: Int
    let artworkUrl: String?
    let artistSlug: String?
    let shareId: String?
}

struct HomeTrackSection: Decodable, Identifiable, Hashable {
    let id: String
    let title: String
    let items: [HomeTrack]
}

struct HomeTrackGenre: Decodable, Identifiable, Hashable {
    let id: String
    let name: String
    let count: Int
}

struct HomeTracksResponse: Decodable {
    let items: [HomeTrack]
    let sections: [HomeTrackSection]
    let genres: [HomeTrackGenre]?
    let version: String?
}

/// GET /api/music/home-tracks/chart: ascolti degli ultimi 30 giorni per id del brano.
struct HomeTracksChart: Decodable {
    let windowDays: Int
    let plays: [String: Int]
}

// MARK: - Accesso e limite Free (GET /api/music/access, POST /api/music/plays)

struct MusicAccess: Decodable {
    let premium: Bool
    let signedIn: Bool
    let playsUsed: Int?
    let playsLimit: Int?
    let featuredPlaysUsed: Int?
    let featuredPlaysLimit: Int?
}

/// Risposta del permesso del player e del 402 delle route di stream.
struct PlayPermit: Decodable {
    let allowed: Bool
    let reason: String?
    let used: Int?
    let limit: Int?
}

// MARK: - Radio (GET /api/music/radio)

struct RadioStation: Decodable, Identifiable, Hashable {
    let id: String
    let name: String
    let artworkUrl: String?
    let country: String?
    let countryCode: String?
    let tags: [String]
    let codec: String?
    let bitrate: Int?
    let homepage: String?
    let votes: Int
}

struct RadioListResponse: Decodable {
    let outcome: String
    let stations: [RadioStation]
}

// MARK: - Podcast (GET /api/music/podcasts, /api/music/podcasts/{id})

struct Podcast: Decodable, Identifiable, Hashable {
    let id: String
    let title: String
    let author: String?
    let artworkUrl: String?
    let genre: String?
}

struct PodcastListResponse: Decodable {
    let outcome: String
    let podcasts: [Podcast]
}

struct PodcastEpisode: Decodable, Identifiable, Hashable {
    let key: String
    let title: String
    let publishedAt: String?
    let durationSeconds: Int?
    let description: String?
    let artworkUrl: String?
    let hasTranscript: Bool

    var id: String { key }
}

struct PodcastDetailResponse: Decodable {
    let outcome: String
    let podcast: Podcast?
    let episodes: [PodcastEpisode]
}

// MARK: - Libreria (GET/POST /api/music/library)

struct HistoryEntry: Decodable, Identifiable, Hashable {
    let qualifiedId: String
    let title: String
    let artistName: String
    let artworkUrl: String?
    let sourceLabel: String
    let albumId: String?
    let durationSeconds: Int?
    let playbackMode: String
    let playCount: Int
    let lastPlayedAt: String

    var id: String { qualifiedId }
}

struct SavedStation: Decodable, Identifiable, Hashable {
    let stationId: String
    let name: String
    let artworkUrl: String?
    let country: String?
    let tags: String?
    let homepage: String?

    var id: String { stationId }
}

struct FollowedPodcast: Decodable, Identifiable, Hashable {
    let podcastId: String
    let title: String
    let author: String?
    let artworkUrl: String?

    var id: String { podcastId }
}

struct LibraryResponse: Decodable {
    let stations: [SavedStation]
    let podcasts: [FollowedPodcast]
    let history: [HistoryEntry]
}

struct OkResponse: Decodable {
    let ok: Bool?
}

// MARK: - Premium e acquisti in-app

struct PremiumStatus: Decodable {
    let premium: Bool
    let source: String?
}

struct IapProduct: Decodable, Hashable {
    let productId: String
    let planId: String
    let period: String
    let label: String
}

struct IapProductsResponse: Decodable {
    struct Platforms: Decodable {
        let apple: Bool
        let google: Bool
    }

    let available: Bool
    let platforms: Platforms
    let products: [IapProduct]
    let accountToken: String
}

struct IapVerifyResponse: Decodable {
    let ok: Bool
    let active: Bool?
    let validUntil: String?
    let planId: String?
    let reason: String?
}

// MARK: - Brano riproducibile da qualunque fonte del sito

/// Come suona un brano che non è un album Audius verificato: percorso di stream del sito (cookie di
/// sessione) e id per il permesso del limite Free.
struct TrackPlayback: Codable, Hashable {
    enum Kind: String, Codable {
        case audius, featured, radio, podcast, offline
    }

    let kind: Kind
    /// Percorso relativo del sito ("/api/…") o URL https assoluto.
    let stream: String
    /// Id del limite Free (`audius:…`, `upload:<pathname>`, `radio:…`, `podcast:<id>~<key>`).
    let qualifiedId: String
    let isLive: Bool
}

extension AudiusTrack {
    /// Brano costruito da una fonte del sito diversa dalla ricerca Audius.
    static func site(
        id: String,
        title: String,
        artist: String?,
        artworkUrl: String?,
        durationSeconds: Int?,
        playback: TrackPlayback
    ) -> AudiusTrack {
        var track = AudiusTrack(
            provider: playback.kind.rawValue,
            id: id,
            qualifiedId: playback.qualifiedId,
            title: title,
            artistName: artist,
            artistHandle: nil,
            artistId: nil,
            artistQualifiedId: nil,
            artistUrl: nil,
            trackUrl: "",
            artworkUrl: APIClient.shared.resolvedURLString(artworkUrl),
            durationSeconds: durationSeconds,
            genre: nil,
            mood: nil,
            tags: nil,
            releaseDate: nil,
            license: nil,
            licensorName: nil,
            copyrightNotice: nil,
            producerCopyrightNotice: nil,
            attributionRemovalRequested: false,
            attributionComplete: true,
            playbackEligible: true,
            playbackReason: "site"
        )
        track.playback = playback
        return track
    }

    static func featured(_ item: HomeTrack) -> AudiusTrack {
        site(
            id: item.id,
            title: item.title,
            artist: item.artist ?? "Solco",
            artworkUrl: item.artworkUrl,
            durationSeconds: item.durationSeconds > 0 ? item.durationSeconds : nil,
            playback: TrackPlayback(kind: .featured, stream: item.streamUrl, qualifiedId: "upload:\(item.id)", isLive: false)
        )
    }

    static func radio(_ station: RadioStation) -> AudiusTrack {
        site(
            id: station.id,
            title: station.name,
            artist: [station.country, station.tags.first].compactMap { $0 }.joined(separator: " · "),
            artworkUrl: station.artworkUrl,
            durationSeconds: nil,
            playback: TrackPlayback(
                kind: .radio,
                stream: "/api/music/radio/\(station.id)/stream",
                qualifiedId: "radio:\(station.id)",
                isLive: true
            )
        )
    }

    static func podcast(_ episode: PodcastEpisode, of podcast: Podcast) -> AudiusTrack {
        let key = episode.key.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? episode.key
        return site(
            id: "\(podcast.id)~\(episode.key)",
            title: episode.title,
            artist: podcast.title,
            artworkUrl: episode.artworkUrl ?? podcast.artworkUrl,
            durationSeconds: episode.durationSeconds,
            playback: TrackPlayback(
                kind: .podcast,
                stream: "/api/music/podcasts/\(podcast.id)/episodes/\(key)/stream",
                qualifiedId: "podcast:\(podcast.id)~\(episode.key)",
                isLive: false
            )
        )
    }

    /// Brano Audius senza album verificato: stream con il limite Free (10 al mese) del sito.
    var withQuotaStream: AudiusTrack {
        guard playback == nil, !canPlayFullTrack, provider == "audius", playbackEligible else { return self }
        var track = self
        track.playback = TrackPlayback(
            kind: .audius,
            stream: "/api/music/audius/tracks/\(id)/stream",
            qualifiedId: "audius:\(id)",
            isLive: false
        )
        return track
    }

    var isPlayable: Bool { playback != nil || canPlayFullTrack }
}
