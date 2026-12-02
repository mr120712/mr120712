// @polsia:user-owned — modelli della seconda tranche: testi, consigli, premi, ricerca AI, Crea playlist,
// generi e mood, Record Pool, Classici, statistiche, download offline. Le forme seguono i contratti del
// sito (src/lib/contracts/lyrics.ts, recommendations.ts, rewards.ts, ai-music-search.ts,
// playlist-engine.ts, offline.ts; src/app/api/music/pool, classics, stats, moods, genres).
import Foundation

// MARK: - Brano Audius con campi facoltativi (mood, consigli: forme ridotte)

struct LooseAudiusTrack: Decodable, Hashable {
    let id: String
    let title: String
    let artistName: String?
    let artistUrl: String?
    let trackUrl: String?
    let artworkUrl: String?
    let durationSeconds: Int?
    let genre: String?
    let license: String?
    let licensorName: String?
    let copyrightNotice: String?
    let playbackEligible: Bool?
    let playbackReason: String?

    var track: AudiusTrack {
        AudiusTrack(
            provider: "audius",
            id: id,
            qualifiedId: "audius:\(id)",
            title: title,
            artistName: artistName,
            artistHandle: nil,
            artistId: nil,
            artistQualifiedId: nil,
            artistUrl: artistUrl,
            trackUrl: trackUrl ?? "",
            artworkUrl: artworkUrl,
            durationSeconds: durationSeconds,
            genre: genre,
            mood: nil,
            tags: nil,
            releaseDate: nil,
            license: license,
            licensorName: licensorName,
            copyrightNotice: copyrightNotice,
            producerCopyrightNotice: nil,
            attributionRemovalRequested: false,
            attributionComplete: true,
            playbackEligible: playbackEligible ?? true,
            playbackReason: playbackReason ?? "ready"
        )
    }
}

// MARK: - Testi (GET /api/music/lyrics)

struct LyricsLine: Decodable, Hashable {
    let timeMs: Int?
    let text: String
}

struct Lyrics: Decodable {
    let kind: String
    let lines: [LyricsLine]
    let credit: String?
}

struct LyricsResponse: Decodable {
    let lyrics: Lyrics?
}

// MARK: - Consigli (GET /api/music/recommendations)

struct RecommendationReason: Decodable, Hashable {
    let kind: String
    let text: String
}

struct RecommendationItem: Decodable, Identifiable, Hashable {
    let kind: String
    let qualifiedId: String
    let id: String?
    let title: String
    let artistName: String
    let artistUrl: String?
    let trackUrl: String?
    let artworkUrl: String?
    let durationSeconds: Int?
    let genre: String?
    let reason: RecommendationReason

    var key: String { qualifiedId }

    /// Solo i brani Audius si suonano qui; i "song" il sito li cerca su YouTube al loro turno.
    var track: AudiusTrack? {
        guard kind == "audius", let id else { return nil }
        return LooseAudiusTrack(
            id: id, title: title, artistName: artistName, artistUrl: artistUrl, trackUrl: trackUrl,
            artworkUrl: artworkUrl, durationSeconds: durationSeconds, genre: genre, license: nil,
            licensorName: nil, copyrightNotice: nil, playbackEligible: true, playbackReason: "ready"
        ).track
    }
}

struct RecommendationsResponse: Decodable {
    let mode: String
    let items: [RecommendationItem]
    let nextPage: Int?
}

// MARK: - Premi e inviti (GET /api/rewards)

struct RewardGrant: Decodable, Hashable {
    let reason: String
    let days: Int
    let startsAt: String
    let endsAt: String
}

struct RewardsSummary: Decodable {
    struct Friends: Decodable { let joined: Int; let qualified: Int }
    struct Listening: Decodable { let qualifyingDays: Int; let nextRewardIn: Int }

    let code: String
    let founderNumber: Int?
    let birthday: String?
    let friends: Friends
    let listening: Listening
    let loyaltyMonths: Int?
    let premiumUntil: String?
    let grants: [RewardGrant]
}

// MARK: - Ricerca AI (POST /api/music/ai-search)

struct AiSearchStatus: Decodable {
    let enabled: Bool
    let signedIn: Bool
    let premium: Bool
}

struct AiSearchPlan: Decodable {
    let intro: String
    let youtubeQueries: [String]
    let audioQueries: [String]
    let radioTags: [String]
    let podcastQuery: String?
    let genres: [String]
}

struct AiSearchResponse: Decodable {
    let plan: AiSearchPlan
}

struct ApiErrorBody: Decodable {
    let error: String?
    let message: String?
}

// MARK: - Crea playlist (playlist-engine)

struct PlaylistEngineStatus: Decodable {
    let signedIn: Bool
    let premium: Bool
    let ai: Bool
    let audius: Bool
}

/// Brano della bozza: si rimanda al salvataggio così com'è (il token firmato lo verifica il server).
struct DraftTrack: Codable, Hashable, Identifiable {
    let source: String
    let sourceId: String
    let title: String
    let creatorName: String?
    let artworkUrl: String?
    let sourceUrl: String?
    let artistUrl: String?
    let durationSeconds: Int?
    let token: String?

    var id: String { "\(source):\(sourceId)" }

    var json: [String: Any] {
        func orNull(_ value: Any?) -> Any { value ?? NSNull() }
        var out: [String: Any] = [
            "source": source,
            "sourceId": sourceId,
            "title": title,
            "creatorName": orNull(creatorName),
            "artworkUrl": orNull(artworkUrl),
            "sourceUrl": orNull(sourceUrl),
            "artistUrl": orNull(artistUrl),
            "durationSeconds": orNull(durationSeconds),
        ]
        if let token { out["token"] = token }
        return out
    }

    var track: AudiusTrack? {
        guard source == "audius" else { return nil }
        return LooseAudiusTrack(
            id: sourceId, title: title, artistName: creatorName, artistUrl: artistUrl, trackUrl: sourceUrl,
            artworkUrl: artworkUrl, durationSeconds: durationSeconds, genre: nil, license: nil,
            licensorName: nil, copyrightNotice: nil, playbackEligible: true, playbackReason: "ready"
        ).track
    }
}

struct PlaylistSuggestion: Decodable {
    struct AiInfo: Decodable { let status: String; let message: String? }

    let name: String
    let description: String?
    let tracks: [DraftTrack]
    let ai: AiInfo
    let notice: String?
}

struct PlaylistSaveResponse: Decodable {
    let collectionId: String
    let name: String
    let saved: Int
    let skipped: Int
}

// MARK: - Mood (GET /api/music/moods/{mood})

struct MoodResponse: Decodable {
    struct Mood: Decodable { let id: String; let label: String; let description: String }
    struct Section<Item: Decodable>: Decodable { let status: String; let items: [Item] }

    let mood: Mood
    let tracks: Section<LooseAudiusTrack>
    let stations: Section<RadioStation>
    let podcasts: Section<Podcast>
}

enum SolcoMood: String, CaseIterable, Identifiable {
    case relax, energia, allenamento, concentrazione, festa, malinconia, romantico, notte
    var id: String { rawValue }
    var label: String { rawValue == "concentrazione" ? "Concentrazione" : rawValue.capitalized }
    var symbol: String {
        switch self {
        case .relax: "leaf"
        case .energia: "bolt"
        case .allenamento: "figure.run"
        case .concentrazione: "brain.head.profile"
        case .festa: "party.popper"
        case .malinconia: "cloud.rain"
        case .romantico: "heart"
        case .notte: "moon.stars"
        }
    }
}

// MARK: - Generi (catalogo di src/lib/music/genre-catalog.ts; GET /api/music/genres/{slug})

struct SolcoGenre: Identifiable, Hashable {
    let slug: String
    let name: String
    let family: String
    let radioTag: String?
    let audiusQuery: String

    var id: String { slug }

    static let families: [(id: String, label: String)] = [
        ("divertenti", "Playlist divertenti"),
        ("playlist", "Playlist Solco"),
        ("hiphop", "Hip-hop e rap"),
        ("elettronica", "Elettronica e club"),
        ("rock", "Rock, punk e alternativo"),
        ("metal", "Metal e heavy"),
        ("mondo", "Ritmi dal mondo"),
        ("atmosfere", "Atmosfere e sperimentale"),
    ]

    static let all: [SolcoGenre] = [
        SolcoGenre(slug: "piede-comodino", name: "Piede comodino", family: "divertenti", radioTag: "metal", audiusQuery: "screamo"),
        SolcoGenre(slug: "lunedi-mattina", name: "Lunedì mattina", family: "divertenti", radioTag: "lofi", audiusQuery: "lofi"),
        SolcoGenre(slug: "concerto-sotto-la-doccia", name: "Concerto sotto la doccia", family: "divertenti", radioTag: "pop", audiusQuery: "pop"),
        SolcoGenre(slug: "tangenziale-alle-18", name: "Tangenziale alle 18", family: "divertenti", radioTag: "synthwave", audiusQuery: "synthwave"),
        SolcoGenre(slug: "pulizie-di-casa", name: "Pulizie di casa", family: "divertenti", radioTag: "disco", audiusQuery: "disco funk"),
        SolcoGenre(slug: "pennichella", name: "Pennichella", family: "divertenti", radioTag: "sleep", audiusQuery: "sleep"),
        SolcoGenre(slug: "pizza-del-venerdi", name: "Pizza del venerdì", family: "divertenti", radioTag: "italo disco", audiusQuery: "italo disco"),
        SolcoGenre(slug: "zanzara-alle-3", name: "Zanzara alle 3", family: "divertenti", radioTag: "hardcore", audiusQuery: "breakcore"),
        SolcoGenre(slug: "palestra-a-gennaio", name: "Palestra a gennaio", family: "divertenti", radioTag: "workout", audiusQuery: "workout"),
        SolcoGenre(slug: "bolletta-della-luce", name: "Bolletta della luce", family: "divertenti", radioTag: "blues", audiusQuery: "blues"),
        SolcoGenre(slug: "fila-alle-poste", name: "Fila alle poste", family: "divertenti", radioTag: "bossa nova", audiusQuery: "bossa nova"),
        SolcoGenre(slug: "nonna-in-cucina", name: "Nonna in cucina", family: "divertenti", radioTag: "italian", audiusQuery: "swing"),
        SolcoGenre(slug: "riunione-che-poteva-essere-una-mail", name: "Riunione che poteva essere una mail", family: "divertenti", radioTag: "chillout", audiusQuery: "chillout"),
        SolcoGenre(slug: "esame-domani", name: "Esame domani", family: "divertenti", radioTag: "study", audiusQuery: "focus"),
        SolcoGenre(slug: "natale", name: "Natale", family: "playlist", radioTag: "christmas", audiusQuery: "canzoni di natale"),
        SolcoGenre(slug: "natale-lofi", name: "Natale Lo-fi", family: "playlist", radioTag: "christmas", audiusQuery: "christmas lofi"),
        SolcoGenre(slug: "underground-rap-italia", name: "Underground Rap Italia", family: "playlist", radioTag: "hip hop", audiusQuery: "rap underground italiano"),
        SolcoGenre(slug: "drill-italia", name: "Drill Italia", family: "playlist", radioTag: "drill", audiusQuery: "drill italiana"),
        SolcoGenre(slug: "notte-techno", name: "Notte Techno", family: "playlist", radioTag: "techno", audiusQuery: "underground techno set"),
        SolcoGenre(slug: "lofi-studio", name: "Lo-fi per studiare", family: "playlist", radioTag: "lofi", audiusQuery: "lofi hip hop beats to study"),
        SolcoGenre(slug: "phonk-drift", name: "Phonk Drift", family: "playlist", radioTag: "phonk", audiusQuery: "phonk drift"),
        SolcoGenre(slug: "post-punk-revival", name: "Post-punk Revival", family: "playlist", radioTag: "post-punk", audiusQuery: "post punk new bands"),
        SolcoGenre(slug: "bedroom-pop", name: "Bedroom Pop", family: "playlist", radioTag: "indie pop", audiusQuery: "bedroom pop"),
        SolcoGenre(slug: "dark-ambient-notte", name: "Dark Ambient di notte", family: "playlist", radioTag: "dark ambient", audiusQuery: "dark ambient"),
        SolcoGenre(slug: "club-latino", name: "Club Latino Underground", family: "playlist", radioTag: "reggaeton", audiusQuery: "neoperreo underground"),
        SolcoGenre(slug: "afro-night", name: "Afro Night", family: "playlist", radioTag: "afrobeat", audiusQuery: "amapiano afrobeats mix"),
        SolcoGenre(slug: "rap-underground", name: "Rap underground", family: "hiphop", radioTag: "hip hop", audiusQuery: "underground rap"),
        SolcoGenre(slug: "boom-bap", name: "Boom bap", family: "hiphop", radioTag: "boom bap", audiusQuery: "boom bap"),
        SolcoGenre(slug: "drill", name: "Drill", family: "hiphop", radioTag: "drill", audiusQuery: "uk drill"),
        SolcoGenre(slug: "trap", name: "Trap", family: "hiphop", radioTag: "trap", audiusQuery: "trap underground"),
        SolcoGenre(slug: "cloud-rap", name: "Cloud rap", family: "hiphop", radioTag: "cloud rap", audiusQuery: "cloud rap"),
        SolcoGenre(slug: "phonk", name: "Phonk", family: "hiphop", radioTag: "phonk", audiusQuery: "phonk"),
        SolcoGenre(slug: "lofi-hip-hop", name: "Lo-fi hip hop", family: "hiphop", radioTag: "lofi", audiusQuery: "lofi hip hop"),
        SolcoGenre(slug: "grime", name: "Grime", family: "hiphop", radioTag: "grime", audiusQuery: "grime"),
        SolcoGenre(slug: "abstract-hip-hop", name: "Abstract hip hop", family: "hiphop", radioTag: "hip hop", audiusQuery: "abstract hip hop"),
        SolcoGenre(slug: "techno", name: "Techno underground", family: "elettronica", radioTag: "techno", audiusQuery: "underground techno"),
        SolcoGenre(slug: "dark-techno", name: "Dark techno", family: "elettronica", radioTag: "techno", audiusQuery: "dark techno"),
        SolcoGenre(slug: "minimal", name: "Minimal", family: "elettronica", radioTag: "minimal", audiusQuery: "minimal techno"),
        SolcoGenre(slug: "acid", name: "Acid house", family: "elettronica", radioTag: "acid", audiusQuery: "acid house"),
        SolcoGenre(slug: "deep-house", name: "Deep house", family: "elettronica", radioTag: "deep house", audiusQuery: "deep house underground"),
        SolcoGenre(slug: "drum-and-bass", name: "Drum and bass", family: "elettronica", radioTag: "drum and bass", audiusQuery: "drum and bass"),
        SolcoGenre(slug: "jungle", name: "Jungle", family: "elettronica", radioTag: "jungle", audiusQuery: "jungle music"),
        SolcoGenre(slug: "dubstep", name: "Dubstep", family: "elettronica", radioTag: "dubstep", audiusQuery: "deep dubstep"),
        SolcoGenre(slug: "uk-garage", name: "UK garage", family: "elettronica", radioTag: "uk garage", audiusQuery: "uk garage"),
        SolcoGenre(slug: "breakbeat", name: "Breakbeat", family: "elettronica", radioTag: "breakbeat", audiusQuery: "breakbeat"),
        SolcoGenre(slug: "hardcore-gabber", name: "Hardcore e gabber", family: "elettronica", radioTag: "gabber", audiusQuery: "gabber hardcore"),
        SolcoGenre(slug: "hyperpop", name: "Hyperpop", family: "elettronica", radioTag: "hyperpop", audiusQuery: "hyperpop"),
        SolcoGenre(slug: "synthwave", name: "Synthwave", family: "elettronica", radioTag: "synthwave", audiusQuery: "synthwave"),
        SolcoGenre(slug: "vaporwave", name: "Vaporwave", family: "elettronica", radioTag: "vaporwave", audiusQuery: "vaporwave"),
        SolcoGenre(slug: "idm", name: "IDM", family: "elettronica", radioTag: "idm", audiusQuery: "idm electronic"),
        SolcoGenre(slug: "witch-house", name: "Witch house", family: "elettronica", radioTag: "witch house", audiusQuery: "witch house"),
        SolcoGenre(slug: "post-punk", name: "Post-punk", family: "rock", radioTag: "post-punk", audiusQuery: "post punk"),
        SolcoGenre(slug: "darkwave", name: "Darkwave", family: "rock", radioTag: "darkwave", audiusQuery: "darkwave"),
        SolcoGenre(slug: "shoegaze", name: "Shoegaze", family: "rock", radioTag: "shoegaze", audiusQuery: "shoegaze"),
        SolcoGenre(slug: "dream-pop", name: "Dream pop", family: "rock", radioTag: "dream pop", audiusQuery: "dream pop"),
        SolcoGenre(slug: "punk", name: "Punk", family: "rock", radioTag: "punk", audiusQuery: "punk rock underground"),
        SolcoGenre(slug: "hardcore-punk", name: "Hardcore punk", family: "rock", radioTag: "hardcore punk", audiusQuery: "hardcore punk"),
        SolcoGenre(slug: "emo", name: "Emo e midwest emo", family: "rock", radioTag: "emo", audiusQuery: "midwest emo"),
        SolcoGenre(slug: "math-rock", name: "Math rock", family: "rock", radioTag: "math rock", audiusQuery: "math rock"),
        SolcoGenre(slug: "post-rock", name: "Post-rock", family: "rock", radioTag: "post-rock", audiusQuery: "post rock"),
        SolcoGenre(slug: "garage-rock", name: "Garage rock", family: "rock", radioTag: "garage rock", audiusQuery: "garage rock"),
        SolcoGenre(slug: "grunge", name: "Grunge", family: "rock", radioTag: "grunge", audiusQuery: "grunge"),
        SolcoGenre(slug: "noise", name: "Noise rock", family: "rock", radioTag: "noise", audiusQuery: "noise rock"),
        SolcoGenre(slug: "industrial", name: "Industrial ed EBM", family: "rock", radioTag: "industrial", audiusQuery: "industrial ebm"),
        SolcoGenre(slug: "indie-italiano", name: "Indie italiano", family: "rock", radioTag: "indie", audiusQuery: "indie italiano emergenti"),
        SolcoGenre(slug: "stoner", name: "Stoner e doom", family: "metal", radioTag: "stoner rock", audiusQuery: "stoner doom"),
        SolcoGenre(slug: "black-metal", name: "Black metal", family: "metal", radioTag: "black metal", audiusQuery: "atmospheric black metal"),
        SolcoGenre(slug: "death-metal", name: "Death metal", family: "metal", radioTag: "death metal", audiusQuery: "death metal"),
        SolcoGenre(slug: "metalcore", name: "Metalcore", family: "metal", radioTag: "metalcore", audiusQuery: "metalcore"),
        SolcoGenre(slug: "sludge", name: "Sludge", family: "metal", radioTag: "sludge", audiusQuery: "sludge metal"),
        SolcoGenre(slug: "amapiano", name: "Amapiano", family: "mondo", radioTag: "amapiano", audiusQuery: "amapiano"),
        SolcoGenre(slug: "afrobeat", name: "Afrobeat", family: "mondo", radioTag: "afrobeat", audiusQuery: "afrobeat"),
        SolcoGenre(slug: "baile-funk", name: "Baile funk", family: "mondo", radioTag: "baile funk", audiusQuery: "baile funk"),
        SolcoGenre(slug: "cumbia-digitale", name: "Cumbia digitale", family: "mondo", radioTag: "cumbia", audiusQuery: "digital cumbia"),
        SolcoGenre(slug: "dancehall", name: "Dancehall", family: "mondo", radioTag: "dancehall", audiusQuery: "dancehall underground"),
        SolcoGenre(slug: "dub", name: "Dub", family: "mondo", radioTag: "dub", audiusQuery: "dub reggae"),
        SolcoGenre(slug: "k-indie", name: "K-indie", family: "mondo", radioTag: "k-pop", audiusQuery: "korean indie"),
        SolcoGenre(slug: "ambient", name: "Ambient", family: "atmosfere", radioTag: "ambient", audiusQuery: "ambient music"),
        SolcoGenre(slug: "dark-ambient", name: "Dark ambient", family: "atmosfere", radioTag: "dark ambient", audiusQuery: "dark ambient"),
        SolcoGenre(slug: "sperimentale", name: "Sperimentale", family: "atmosfere", radioTag: "experimental", audiusQuery: "experimental music"),
        SolcoGenre(slug: "jazz-fusion", name: "Jazz fusion", family: "atmosfere", radioTag: "jazz", audiusQuery: "jazz fusion"),
        SolcoGenre(slug: "nu-jazz", name: "Nu jazz", family: "atmosfere", radioTag: "nu jazz", audiusQuery: "nu jazz"),
        SolcoGenre(slug: "neo-soul", name: "Neo soul", family: "atmosfere", radioTag: "soul", audiusQuery: "neo soul"),
        SolcoGenre(slug: "downtempo", name: "Downtempo e trip hop", family: "atmosfere", radioTag: "trip hop", audiusQuery: "trip hop"),
    ]
}

struct GenreVideosResponse: Decodable {
    let outcome: String
    let videos: [YouTubeVideo]
}

// MARK: - Record Pool e Classici

struct PoolResponse: Decodable {
    let outcome: String
    let genre: String?
    let tracks: [AudiusTrack]
}

struct ClassicsResponse: Decodable {
    struct Playlist: Decodable, Identifiable {
        let id: String
        let title: String
        let description: String
        let tracks: [AudiusTrack]
    }

    let outcome: String
    let decade: String
    let label: String
    let tagline: String
    let playlists: [Playlist]
}

// MARK: - Statistiche (GET /api/music/stats)

struct ListeningStats: Decodable {
    struct Count: Decodable, Hashable { let name: String?; let label: String?; let plays: Int }
    struct Recent: Decodable, Hashable { let title: String; let artistName: String; let lastPlayedAt: String }

    let totalListens: Int
    let uniqueTracks: Int
    let uniqueArtists: Int
    let estimatedMinutes: Int
    let topArtists: [Count]
    let bySource: [Count]
    let recent: [Recent]
}

struct ListeningStatsResponse: Decodable {
    let stats: ListeningStats
}

// MARK: - Download offline (x-solco-download)

struct OfflineDownloadMeta: Codable, Hashable {
    let source: String
    let downloadKey: String
    let title: String
    let artist: String?
    let album: String?
    let durationSeconds: Int?
    let mimeType: String
}
