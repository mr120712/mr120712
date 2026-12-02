// @polsia:user-owned — Esplora come nel sito: mood (/api/music/moods), generi (/generi, catalogo del
// sito + /api/music/genres/{slug}), Record Pool (/api/music/pool) e Classici (/api/music/classics).
import SwiftUI

/// Griglia «Esplora» della Home: porta a tutte le sezioni di scoperta del sito.
struct ExploreGrid: View {
    private let columns = [GridItem(.adaptive(minimum: 150), spacing: 12)]

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            SolcoSectionHeader(title: "Esplora")
            LazyVGrid(columns: columns, spacing: 12) {
                tile("Generi", "square.grid.2x2") { GenresView() }
                tile("Record Pool", "opticaldisc") { PoolView() }
                tile("Classici", "clock.arrow.circlepath") { ClassicsView() }
                tile("Crea playlist", "wand.and.stars") { CreatePlaylistView() }
                tile("Cerca con l’AI", "sparkles") { AiSearchView() }
                tile("Statistiche", "chart.bar") { StatsView() }
            }
        }
    }

    private func tile<Destination: View>(
        _ title: String,
        _ symbol: String,
        @ViewBuilder destination: @escaping () -> Destination
    ) -> some View {
        NavigationLink {
            destination()
        } label: {
            HStack(spacing: 10) {
                Image(systemName: symbol)
                    .font(.system(size: 16, weight: .semibold))
                    .foregroundStyle(SolcoPalette.lime)
                    .frame(width: 34, height: 34)
                    .background(SolcoPalette.accent, in: RoundedRectangle(cornerRadius: SolcoRadius.small))
                Text(title)
                    .font(.solcoBody(.subheadline, weight: .semibold))
                    .foregroundStyle(SolcoPalette.foreground)
                    .lineLimit(1)
                    .minimumScaleFactor(0.85)
                Spacer(minLength: 0)
            }
            .padding(12)
            .solcoCard()
        }
        .buttonStyle(.plain)
    }
}

/// Riga dei mood della Home (come i MoodChips del sito).
struct MoodChipsRow: View {
    var body: some View {
        ScrollView(.horizontal) {
            HStack(spacing: 8) {
                ForEach(SolcoMood.allCases) { mood in
                    NavigationLink {
                        MoodView(mood: mood)
                    } label: {
                        Label(mood.label, systemImage: mood.symbol)
                            .font(.solcoBody(.footnote, weight: .semibold))
                            .padding(.horizontal, 12)
                            .frame(minHeight: 36)
                    }
                    .buttonStyle(SolcoSecondaryButtonStyle())
                }
            }
        }
        .scrollIndicators(.hidden)
    }
}

/// Elenco di brani Audius con riproduzione (limite Free come il sito).
struct AudiusTrackList: View {
    @EnvironmentObject private var audio: AudiusMusicPlayer
    let tracks: [AudiusTrack]

    var body: some View {
        LazyVStack(spacing: 10) {
            ForEach(tracks) { track in
                Button {
                    Task { await audio.play(track: track, queue: tracks) }
                } label: {
                    SolcoListRow(
                        title: track.title,
                        subtitle: [track.displayArtist, track.genre].compactMap { $0 }.joined(separator: " · "),
                        artworkUrl: track.artworkUrl,
                        isCurrent: audio.currentTrack?.id == track.id
                    )
                }
                .buttonStyle(.plain)
                .disabled(!track.withQuotaStream.isPlayable)
            }
        }
    }
}

struct StationList: View {
    @EnvironmentObject private var audio: AudiusMusicPlayer
    let stations: [RadioStation]

    var body: some View {
        LazyVStack(spacing: 10) {
            ForEach(stations) { station in
                Button {
                    Task { await audio.play(track: .radio(station), queue: stations.map(AudiusTrack.radio)) }
                } label: {
                    SolcoListRow(
                        title: station.name,
                        subtitle: station.country,
                        artworkUrl: station.artworkUrl,
                        symbol: "dot.radiowaves.left.and.right",
                        isCurrent: audio.currentTrack?.id == station.id
                    )
                }
                .buttonStyle(.plain)
            }
        }
    }
}

/// Contenitore comune delle pagine di scoperta: titolo, stato di caricamento, contenuto.
struct SolcoPage<Content: View>: View {
    let kicker: String
    let title: String
    var subtitle: String?
    @ViewBuilder let content: () -> Content

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 18) {
                VStack(alignment: .leading, spacing: 6) {
                    SolcoKicker(LocalizedStringKey(kicker))
                    Text(title)
                        .font(.solcoDisplay(.largeTitle, weight: .bold))
                        .foregroundStyle(SolcoPalette.foreground)
                    if let subtitle {
                        Text(subtitle)
                            .font(.solcoBody(.subheadline))
                            .foregroundStyle(SolcoPalette.muted)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                }
                content()
            }
            .frame(maxWidth: 820, alignment: .leading)
            .padding(.horizontal, 20)
            .padding(.vertical, 16)
            .frame(maxWidth: .infinity, alignment: .top)
        }
        .scrollIndicators(.hidden)
        .solcoScreenBackground()
        .navigationTitle(title)
        .navigationBarTitleDisplayMode(.inline)
    }
}

struct SolcoLoading: View {
    var body: some View {
        ProgressView().tint(SolcoPalette.lime).frame(maxWidth: .infinity, minHeight: 100)
    }
}

// MARK: - Mood

struct MoodView: View {
    let mood: SolcoMood
    @State private var response: MoodResponse?
    @State private var loading = true

    var body: some View {
        SolcoPage(kicker: "Mood", title: mood.label, subtitle: response?.mood.description) {
            if loading && response == nil {
                SolcoLoading()
            } else if let response {
                if !response.tracks.items.isEmpty {
                    SolcoSectionHeader(title: "Brani")
                    AudiusTrackList(tracks: response.tracks.items.map(\.track))
                }
                if !response.stations.items.isEmpty {
                    SolcoSectionHeader(title: "Radio")
                    StationList(stations: response.stations.items)
                }
                if !response.podcasts.items.isEmpty {
                    SolcoSectionHeader(title: "Podcast")
                    PodcastStrip(podcasts: response.podcasts.items)
                }
            } else {
                SolcoEmptyState(title: "Mood non disponibile", message: "Riprova tra poco.")
            }
        }
        .task {
            response = try? await APIClient.shared.get(MoodResponse.self, path: "/api/music/moods/\(mood.rawValue)")
            loading = false
        }
    }
}

struct PodcastStrip: View {
    let podcasts: [Podcast]

    var body: some View {
        ScrollView(.horizontal) {
            LazyHStack(alignment: .top, spacing: 14) {
                ForEach(podcasts) { podcast in
                    NavigationLink {
                        PodcastDetailView(podcast: podcast)
                    } label: {
                        SolcoCoverTile(
                            title: podcast.title,
                            subtitle: podcast.author ?? "Podcast",
                            artworkUrl: podcast.artworkUrl,
                            symbol: "mic",
                            size: 128
                        )
                    }
                    .buttonStyle(.plain)
                }
            }
        }
        .scrollIndicators(.hidden)
    }
}

// MARK: - Generi

struct GenresView: View {
    var body: some View {
        SolcoPage(kicker: "Scopri", title: "Generi", subtitle: "Playlist, scene e atmosfere: video musicali, radio e brani per ogni genere.") {
            ForEach(SolcoGenre.families, id: \.id) { family in
                let genres = SolcoGenre.all.filter { $0.family == family.id }
                if !genres.isEmpty {
                    SolcoSectionHeader(title: family.label)
                    LazyVGrid(columns: [GridItem(.adaptive(minimum: 150), spacing: 10)], spacing: 10) {
                        ForEach(genres) { genre in
                            NavigationLink {
                                GenreDetailView(genre: genre)
                            } label: {
                                Text(genre.name)
                                    .font(.solcoBody(.subheadline, weight: .semibold))
                                    .foregroundStyle(SolcoPalette.foreground)
                                    .multilineTextAlignment(.leading)
                                    .frame(maxWidth: .infinity, minHeight: 52, alignment: .leading)
                                    .padding(.horizontal, 12)
                                    .solcoCard()
                            }
                            .buttonStyle(.plain)
                        }
                    }
                }
            }
        }
    }
}

struct GenreDetailView: View {
    let genre: SolcoGenre
    @State private var videos: [YouTubeVideo] = []
    @State private var stations: [RadioStation] = []
    @State private var tracks: [AudiusTrack] = []
    @State private var loading = true
    @State private var selectedVideo: YouTubeVideo?

    var body: some View {
        SolcoPage(kicker: "Genere", title: genre.name) {
            if loading {
                SolcoLoading()
            }
            if !videos.isEmpty {
                SolcoSectionHeader(title: "Video musicali")
                ScrollView(.horizontal) {
                    LazyHStack(alignment: .top, spacing: 14) {
                        ForEach(videos) { video in
                            Button {
                                selectedVideo = video
                            } label: {
                                SolcoCoverTile(
                                    title: video.title,
                                    subtitle: video.channelTitle,
                                    artworkUrl: video.thumbnailUrl,
                                    symbol: "play.rectangle",
                                    size: 168
                                )
                            }
                            .buttonStyle(.plain)
                        }
                    }
                }
                .scrollIndicators(.hidden)
            }
            if !stations.isEmpty {
                SolcoSectionHeader(title: "Radio")
                StationList(stations: stations)
            }
            if !tracks.isEmpty {
                SolcoSectionHeader(title: "Brani · Audius")
                AudiusTrackList(tracks: tracks)
            }
            if !loading && videos.isEmpty && stations.isEmpty && tracks.isEmpty {
                SolcoEmptyState(title: "Niente da mostrare", message: "Le fonti non hanno risposto. Riprova tra poco.")
            }
        }
        .sheet(item: $selectedVideo) { video in
            YouTubeVideoSheet(video: video)
        }
        .task { await load() }
    }

    private func load() async {
        async let videoResponse = try? APIClient.shared.get(GenreVideosResponse.self, path: "/api/music/genres/\(genre.slug)")
        async let radio: RadioListResponse? = genre.radioTag == nil ? nil : try? APIClient.shared.get(
            RadioListResponse.self,
            path: "/api/music/radio",
            query: [URLQueryItem(name: "tag", value: genre.radioTag), URLQueryItem(name: "limit", value: "16")]
        )
        async let audius = try? APIClient.shared.searchMusic(String(genre.audiusQuery.prefix(80)), source: "audius")
        let (v, r, a) = await (videoResponse, radio, audius)
        videos = v?.videos ?? []
        stations = r?.stations ?? []
        tracks = a?.tracks ?? []
        loading = false
    }
}

/// Video YouTube nel player ufficiale (visibile, come richiedono le norme di YouTube).
struct YouTubeVideoSheet: View {
    @EnvironmentObject private var audio: AudiusMusicPlayer
    let video: YouTubeVideo

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            YouTubeOfficialPlayer(videoID: video.videoId)
                .aspectRatio(16 / 9, contentMode: .fit)
                .clipShape(RoundedRectangle(cornerRadius: SolcoRadius.card))
            Text(video.title)
                .font(.solcoDisplay(.headline))
                .foregroundStyle(SolcoPalette.foreground)
            Text(video.channelTitle)
                .font(.solcoBody(.subheadline))
                .foregroundStyle(SolcoPalette.muted)
            Spacer()
        }
        .padding(20)
        .solcoScreenBackground()
        .presentationDetents([.medium, .large])
        .onAppear { audio.pause() }
    }
}

// MARK: - Record Pool

struct PoolView: View {
    @State private var genre: String?
    @State private var tracks: [AudiusTrack] = []
    @State private var loading = true

    private let genres: [(String, String)] = [
        ("techno", "Techno"), ("drum-and-bass", "Drum & Bass"), ("dubstep", "Dubstep"), ("trap", "Trap"),
        ("disco", "Disco"), ("funk", "Funk"), ("downtempo", "Downtempo"), ("ambient", "Ambient"),
        ("lo-fi", "Lo-Fi"), ("acoustic", "Acustica"), ("classical", "Classica"), ("jazz", "Jazz"),
    ]

    var body: some View {
        SolcoPage(kicker: "Per DJ e curiosi", title: "Record Pool", subtitle: "Brani pubblicati dagli artisti su Audius, filtrati per genere.") {
            ScrollView(.horizontal) {
                HStack(spacing: 8) {
                    chip("Tutti", selected: genre == nil) { genre = nil }
                    ForEach(genres, id: \.0) { item in
                        chip(item.1, selected: genre == item.0) { genre = item.0 }
                    }
                }
            }
            .scrollIndicators(.hidden)
            if loading {
                SolcoLoading()
            } else if tracks.isEmpty {
                SolcoEmptyState(title: "Nessun brano", message: "Prova un altro genere.")
            } else {
                AudiusTrackList(tracks: tracks)
            }
        }
        .task(id: genre) {
            loading = true
            let query = genre.map { [URLQueryItem(name: "genre", value: $0)] } ?? []
            tracks = (try? await APIClient.shared.get(PoolResponse.self, path: "/api/music/pool", query: query))?.tracks ?? []
            loading = false
        }
    }
}

func chip(_ title: String, selected: Bool, action: @escaping () -> Void) -> some View {
    Button(action: action) {
        Text(title)
            .font(.solcoBody(.footnote, weight: .semibold))
            .foregroundStyle(selected ? SolcoPalette.ink : SolcoPalette.foreground)
            .padding(.horizontal, 12)
            .frame(minHeight: 34)
            .background {
                RoundedRectangle(cornerRadius: SolcoRadius.control, style: .continuous)
                    .fill(selected ? AnyShapeStyle(SolcoPalette.brandGradient) : AnyShapeStyle(SolcoPalette.surface))
            }
            .overlay(
                RoundedRectangle(cornerRadius: SolcoRadius.control, style: .continuous)
                    .stroke(selected ? Color.clear : SolcoPalette.border, lineWidth: 1)
            )
    }
    .buttonStyle(.plain)
    .accessibilityAddTraits(selected ? .isSelected : [])
}

// MARK: - Classici

struct ClassicsView: View {
    @State private var decade = "60s"
    @State private var response: ClassicsResponse?
    @State private var loading = true

    var body: some View {
        SolcoPage(kicker: "Classici", title: response?.label ?? "Classici", subtitle: response?.tagline) {
            HStack(spacing: 8) {
                ForEach(["60s", "70s", "80s", "90s"], id: \.self) { value in
                    chip("Anni \(value.prefix(2))", selected: decade == value) { decade = value }
                }
            }
            if loading {
                SolcoLoading()
            } else if let playlists = response?.playlists, !playlists.isEmpty {
                ForEach(playlists) { playlist in
                    VStack(alignment: .leading, spacing: 8) {
                        SolcoSectionHeader(title: playlist.title)
                        if !playlist.description.isEmpty {
                            Text(playlist.description)
                                .font(.solcoBody(.footnote))
                                .foregroundStyle(SolcoPalette.muted)
                        }
                        AudiusTrackList(tracks: playlist.tracks)
                    }
                }
            } else {
                SolcoEmptyState(title: "Nessuna playlist", message: "Riprova tra poco.")
            }
        }
        .task(id: decade) {
            loading = true
            response = try? await APIClient.shared.get(
                ClassicsResponse.self,
                path: "/api/music/classics",
                query: [URLQueryItem(name: "decade", value: decade)]
            )
            loading = false
        }
    }
}
