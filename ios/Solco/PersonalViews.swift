// @polsia:user-owned — funzioni personali del sito nell'app: consigli, statistiche, premi e inviti,
// ricerca AI (Premium), Crea playlist, download offline e testi dei brani in evidenza.
import SwiftUI

// MARK: - Consigli (riga della Home)

struct RecommendationsRow: View {
    @EnvironmentObject private var audio: AudiusMusicPlayer
    @State private var items: [RecommendationItem] = []
    @State private var title = "Per te"

    private var tracks: [AudiusTrack] { items.compactMap(\.track) }

    var body: some View {
        Group {
            if !tracks.isEmpty {
                VStack(alignment: .leading, spacing: 12) {
                    SolcoSectionHeader(title: title)
                    ScrollView(.horizontal) {
                        LazyHStack(alignment: .top, spacing: 14) {
                            ForEach(items.filter { $0.track != nil }) { item in
                                Button {
                                    if let track = item.track { Task { await audio.play(track: track, queue: tracks) } }
                                } label: {
                                    SolcoCoverTile(
                                        title: item.title,
                                        subtitle: item.reason.text,
                                        artworkUrl: item.artworkUrl,
                                        isPlaying: audio.currentTrack?.id == item.id && audio.isPlaying
                                    )
                                }
                                .buttonStyle(.plain)
                                .contextMenu {
                                    Button("Non mi interessa", systemImage: "hand.thumbsdown") {
                                        Task { await hide(item) }
                                    }
                                }
                            }
                        }
                    }
                    .scrollIndicators(.hidden)
                }
            }
        }
        .task { await load() }
    }

    private func load() async {
        guard let response = try? await APIClient.shared.get(
            RecommendationsResponse.self,
            path: "/api/music/recommendations",
            query: [URLQueryItem(name: "page", value: "0")]
        ) else { return }
        items = response.items
        title = response.mode == "personal" ? "Per te" : "Popolari su Solco"
    }

    private func hide(_ item: RecommendationItem) async {
        items.removeAll { $0.qualifiedId == item.qualifiedId }
        _ = try? await APIClient.shared.sendRaw(
            method: "POST",
            path: "/api/music/recommendations/feedback",
            json: ["kind": "hide", "itemKey": item.qualifiedId]
        )
    }
}

// MARK: - Statistiche

struct StatsView: View {
    @State private var stats: ListeningStats?
    @State private var signedOut = false
    @State private var loading = true

    var body: some View {
        SolcoPage(kicker: "I tuoi ascolti", title: "Statistiche") {
            if loading {
                SolcoLoading()
            } else if signedOut {
                SolcoEmptyState(title: "Accedi per le statistiche", message: "Le statistiche vengono dai tuoi ascolti: accedi dal Profilo.")
            } else if let stats {
                LazyVGrid(columns: [GridItem(.adaptive(minimum: 140), spacing: 12)], spacing: 12) {
                    metric("Ascolti", stats.totalListens)
                    metric("Brani diversi", stats.uniqueTracks)
                    metric("Artisti", stats.uniqueArtists)
                    metric("Minuti (stima)", stats.estimatedMinutes)
                }
                if !stats.topArtists.isEmpty {
                    SolcoSectionHeader(title: "Artisti più ascoltati")
                    bars(stats.topArtists.prefix(10).map { ($0.name ?? $0.label ?? "", $0.plays) })
                }
                if !stats.bySource.isEmpty {
                    SolcoSectionHeader(title: "Da dove ascolti")
                    bars(stats.bySource.map { ($0.label ?? $0.name ?? "", $0.plays) })
                }
            } else {
                SolcoEmptyState(title: "Statistiche non disponibili", message: "Riprova tra poco.")
            }
        }
        .task {
            do {
                stats = try await APIClient.shared.get(ListeningStatsResponse.self, path: "/api/music/stats").stats
            } catch SolcoAPIError.unauthorized {
                signedOut = true
            } catch {}
            loading = false
        }
    }

    private func metric(_ label: String, _ value: Int) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Text("\(value)")
                .font(.solcoDisplay(.title, weight: .bold))
                .foregroundStyle(SolcoPalette.brandGradient)
            Text(label)
                .font(.solcoBody(.caption, weight: .medium))
                .foregroundStyle(SolcoPalette.muted)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(14)
        .solcoCard()
    }

    private func bars(_ rows: [(String, Int)]) -> some View {
        let top = max(rows.map(\.1).max() ?? 1, 1)
        return VStack(spacing: 8) {
            ForEach(Array(rows.enumerated()), id: \.offset) { _, row in
                VStack(alignment: .leading, spacing: 4) {
                    HStack {
                        Text(row.0).font(.solcoBody(.footnote, weight: .semibold)).foregroundStyle(SolcoPalette.foreground)
                        Spacer()
                        Text("\(row.1)").font(.solcoBody(.caption).monospacedDigit()).foregroundStyle(SolcoPalette.muted)
                    }
                    GeometryReader { proxy in
                        Capsule()
                            .fill(SolcoPalette.brandGradient)
                            .frame(width: max(6, proxy.size.width * CGFloat(row.1) / CGFloat(top)))
                    }
                    .frame(height: 6)
                }
            }
        }
        .padding(14)
        .solcoCard()
    }
}

// MARK: - Premi e inviti

struct RewardsView: View {
    @State private var summary: RewardsSummary?
    @State private var signedOut = false
    @State private var loading = true
    @State private var birthday = Date()
    @State private var message: String?

    private var inviteURL: URL? {
        summary.map { URL(string: "https://www.solcomusic.online/invito/\($0.code.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? $0.code)") } ?? nil
    }

    var body: some View {
        SolcoPage(kicker: "Premium gratis", title: "Premi e inviti", subtitle: "Invita amici e ascolta: ogni traguardo ti regala giorni di Premium.") {
            if loading {
                SolcoLoading()
            } else if signedOut {
                SolcoEmptyState(title: "Accedi per i premi", message: "I premi sono legati al tuo account: accedi dal Profilo.")
            } else if let summary {
                VStack(alignment: .leading, spacing: 10) {
                    SolcoSectionHeader(title: "Invita amici")
                    Text("Quando un amico si registra con il tuo link e paga il primo abbonamento Premium, ricevete 30 giorni di Premium gratis a testa.")
                        .font(.solcoBody(.subheadline))
                        .foregroundStyle(SolcoPalette.muted)
                        .fixedSize(horizontal: false, vertical: true)
                    if let inviteURL {
                        ShareLink(item: inviteURL, message: Text("Ascolta con me su Solco")) {
                            Label("Condividi il tuo link", systemImage: "square.and.arrow.up")
                                .frame(maxWidth: .infinity, minHeight: 50)
                        }
                        .buttonStyle(SolcoPrimaryButtonStyle())
                        Text(inviteURL.absoluteString)
                            .font(.solcoBody(.caption).monospaced())
                            .foregroundStyle(SolcoPalette.muted)
                            .textSelection(.enabled)
                    }
                    Text("Amici iscritti: \(summary.friends.joined) · con Premium: \(summary.friends.qualified)")
                        .font(.solcoBody(.footnote, weight: .semibold))
                        .foregroundStyle(SolcoPalette.foreground)
                }
                .padding(16)
                .solcoCard()

                VStack(alignment: .leading, spacing: 8) {
                    SolcoSectionHeader(title: "Ascolta e guadagna")
                    Text("Ogni 10 giorni in cui ascolti almeno 10 minuti ricevi 1 giorno di Premium.")
                        .font(.solcoBody(.subheadline))
                        .foregroundStyle(SolcoPalette.muted)
                    ProgressView(value: Double(10 - min(summary.listening.nextRewardIn, 10)), total: 10)
                        .tint(SolcoPalette.lime)
                    Text("Giorni validi: \(summary.listening.qualifyingDays) · prossimo premio tra \(summary.listening.nextRewardIn) giorni")
                        .font(.solcoBody(.caption))
                        .foregroundStyle(SolcoPalette.muted)
                }
                .padding(16)
                .solcoCard()

                VStack(alignment: .leading, spacing: 8) {
                    SolcoSectionHeader(title: "Compleanno")
                    if let saved = summary.birthday {
                        Text("Il tuo compleanno: \(saved.suffix(2))/\(saved.prefix(2)). Quel giorno ricevi Premium in regalo.")
                            .font(.solcoBody(.subheadline))
                            .foregroundStyle(SolcoPalette.muted)
                    } else {
                        DatePicker("Giorno e mese", selection: $birthday, displayedComponents: .date)
                            .font(.solcoBody(.subheadline))
                        Button("Salva il compleanno") { Task { await saveBirthday() } }
                            .buttonStyle(SolcoSecondaryButtonStyle())
                    }
                }
                .padding(16)
                .solcoCard()

                if let until = summary.premiumUntil {
                    Text("Premium dai premi fino al \(until.prefix(10)).")
                        .font(.solcoBody(.footnote, weight: .semibold))
                        .foregroundStyle(SolcoPalette.lime)
                }
                if let message {
                    Text(message).font(.solcoBody(.footnote)).foregroundStyle(SolcoPalette.aqua)
                }
            }
        }
        .task { await load() }
    }

    private func load() async {
        do {
            summary = try await APIClient.shared.get(RewardsSummary.self, path: "/api/rewards")
        } catch SolcoAPIError.unauthorized {
            signedOut = true
        } catch {}
        loading = false
    }

    private func saveBirthday() async {
        let parts = Calendar.current.dateComponents([.month, .day], from: birthday)
        let value = String(format: "%02d-%02d", parts.month ?? 1, parts.day ?? 1)
        let (status, data) = (try? await APIClient.shared.sendReadingErrors(
            method: "POST", path: "/api/rewards", json: ["action": "set_birthday", "birthday": value]
        )) ?? (0, Data())
        if (200..<300).contains(status) {
            message = "Compleanno salvato."
            await load()
        } else {
            message = (try? APIClient.shared.decodeBody(ApiErrorBody.self, from: data))?.message ?? "Non è stato possibile salvarlo."
        }
    }
}

// MARK: - Ricerca AI (Premium)

struct AiSearchView: View {
    @State private var prompt = ""
    @State private var status: AiSearchStatus?
    @State private var plan: AiSearchPlan?
    @State private var tracks: [AudiusTrack] = []
    @State private var stations: [RadioStation] = []
    @State private var podcasts: [Podcast] = []
    @State private var videos: [YouTubeVideo] = []
    @State private var busy = false
    @State private var message: String?
    @State private var selectedVideo: YouTubeVideo?

    var body: some View {
        SolcoPage(kicker: "Premium", title: "Cerca con l’AI", subtitle: "Descrivi a parole la musica che vuoi, per esempio «jazz rilassato per una cena tra amici».") {
            if let status, !status.enabled {
                SolcoEmptyState(title: "Non disponibile", message: "La ricerca con l’AI è momentaneamente spenta.")
            } else if let status, !status.premium {
                SolcoEmptyState(title: "Funzione Premium", message: "Con Premium descrivi la musica che vuoi e Solco la cerca per te.")
                NavigationLink { PremiumView() } label: {
                    Text("Passa a Premium").frame(maxWidth: .infinity, minHeight: 50)
                }
                .buttonStyle(SolcoPrimaryButtonStyle())
            } else {
                TextField("Che musica vuoi ascoltare?", text: $prompt, axis: .vertical)
                    .lineLimit(2...4)
                    .padding(14)
                    .solcoCard()
                Button {
                    Task { await search() }
                } label: {
                    Text(busy ? "Sto cercando…" : "Cerca").frame(maxWidth: .infinity, minHeight: 50)
                }
                .buttonStyle(SolcoPrimaryButtonStyle())
                .disabled(busy || prompt.trimmingCharacters(in: .whitespaces).count < 3)
                if let message {
                    Text(message).font(.solcoBody(.footnote)).foregroundStyle(SolcoPalette.aqua)
                }
                if let plan {
                    Text(plan.intro)
                        .font(.solcoBody(.subheadline))
                        .foregroundStyle(SolcoPalette.foreground)
                        .fixedSize(horizontal: false, vertical: true)
                    if !plan.genres.isEmpty {
                        ScrollView(.horizontal) {
                            HStack(spacing: 8) {
                                ForEach(SolcoGenre.all.filter { plan.genres.contains($0.slug) }) { genre in
                                    NavigationLink { GenreDetailView(genre: genre) } label: {
                                        Text(genre.name).padding(.horizontal, 12).frame(minHeight: 34)
                                    }
                                    .buttonStyle(SolcoSecondaryButtonStyle())
                                }
                            }
                        }
                    }
                }
                if !videos.isEmpty {
                    SolcoSectionHeader(title: "Video")
                    ForEach(videos.prefix(6)) { video in
                        Button { selectedVideo = video } label: {
                            SolcoListRow(title: video.title, subtitle: video.channelTitle, artworkUrl: video.thumbnailUrl, symbol: "play.rectangle")
                        }
                        .buttonStyle(.plain)
                    }
                }
                if !tracks.isEmpty {
                    SolcoSectionHeader(title: "Brani")
                    AudiusTrackList(tracks: tracks)
                }
                if !stations.isEmpty {
                    SolcoSectionHeader(title: "Radio")
                    StationList(stations: stations)
                }
                if !podcasts.isEmpty {
                    SolcoSectionHeader(title: "Podcast")
                    PodcastStrip(podcasts: podcasts)
                }
            }
        }
        .sheet(item: $selectedVideo) { YouTubeVideoSheet(video: $0) }
        .task { status = try? await APIClient.shared.get(AiSearchStatus.self, path: "/api/music/ai-search") }
    }

    private func search() async {
        busy = true
        defer { busy = false }
        message = nil
        let (code, data) = (try? await APIClient.shared.sendReadingErrors(
            method: "POST", path: "/api/music/ai-search",
            json: ["prompt": prompt.trimmingCharacters(in: .whitespacesAndNewlines)]
        )) ?? (0, Data())
        guard (200..<300).contains(code), let response = try? APIClient.shared.decodeBody(AiSearchResponse.self, from: data) else {
            message = (try? APIClient.shared.decodeBody(ApiErrorBody.self, from: data))?.message ?? "La ricerca non è riuscita. Riprova."
            return
        }
        plan = response.plan
        tracks = []; stations = []; podcasts = []; videos = []
        // Come il sito: brani Audius per ogni ricerca audio, radio per tag, podcast e il primo video.
        for query in response.plan.audioQueries {
            if let result = try? await APIClient.shared.searchMusic(String(query.prefix(80)), source: "audius") {
                tracks += result.tracks.filter { new in !tracks.contains { $0.id == new.id } }
            }
        }
        for tag in response.plan.radioTags {
            if let result = try? await APIClient.shared.get(
                RadioListResponse.self, path: "/api/music/radio",
                query: [URLQueryItem(name: "tag", value: tag), URLQueryItem(name: "limit", value: "8")]
            ) {
                stations += result.stations.filter { new in !stations.contains { $0.id == new.id } }
            }
        }
        stations = Array(stations.prefix(16))
        if let query = response.plan.podcastQuery,
           let result = try? await APIClient.shared.get(PodcastListResponse.self, path: "/api/music/podcasts", query: [URLQueryItem(name: "q", value: query)]) {
            podcasts = Array(result.podcasts.prefix(8))
        }
        if let query = response.plan.youtubeQueries.first,
           let result = try? await APIClient.shared.searchMusic(query, source: "youtube") {
            videos = result.videos
        }
    }
}

// MARK: - Crea playlist

struct CreatePlaylistView: View {
    @EnvironmentObject private var audio: AudiusMusicPlayer
    @State private var status: PlaylistEngineStatus?
    @State private var mode = "mood"
    @State private var mood = "relax"
    @State private var artist = ""
    @State private var prompt = ""
    @State private var count = 20
    @State private var draft: PlaylistSuggestion?
    @State private var name = ""
    @State private var busy = false
    @State private var message: String?

    var body: some View {
        SolcoPage(kicker: "Playlist", title: "Crea playlist", subtitle: "Scegli un mood, un artista o descrivi la playlist: Solco la prepara e la salvi nella Libreria.") {
            HStack(spacing: 8) {
                chip("Mood", selected: mode == "mood") { mode = "mood" }
                chip("Artista", selected: mode == "seed") { mode = "seed" }
                chip("Descrivi (AI)", selected: mode == "describe") { mode = "describe" }
            }
            switch mode {
            case "seed":
                TextField("Un artista che ti piace", text: $artist)
                    .padding(14).solcoCard()
            case "describe":
                if status?.premium == false {
                    Text("Descrivere la playlist usa l’AI: è una funzione Premium.")
                        .font(.solcoBody(.footnote)).foregroundStyle(SolcoPalette.aqua)
                }
                TextField("Es. canzoni allegre per un viaggio in macchina", text: $prompt, axis: .vertical)
                    .lineLimit(2...4).padding(14).solcoCard()
            default:
                ScrollView(.horizontal) {
                    HStack(spacing: 8) {
                        ForEach(SolcoMood.allCases) { item in
                            chip(item.label, selected: mood == item.rawValue) { mood = item.rawValue }
                        }
                    }
                }
                .scrollIndicators(.hidden)
            }
            Picker("Brani", selection: $count) {
                Text("10 brani").tag(10)
                Text("20 brani").tag(20)
                Text("30 brani").tag(30)
            }
            .pickerStyle(.segmented)
            Button {
                Task { await suggest() }
            } label: {
                Text(busy ? "Preparo la playlist…" : "Crea la playlist").frame(maxWidth: .infinity, minHeight: 50)
            }
            .buttonStyle(SolcoPrimaryButtonStyle())
            .disabled(busy)
            if let message {
                Text(message).font(.solcoBody(.footnote)).foregroundStyle(SolcoPalette.aqua)
            }
            if let draft {
                TextField("Nome della playlist", text: $name)
                    .padding(14).solcoCard()
                if let description = draft.description {
                    Text(description).font(.solcoBody(.footnote)).foregroundStyle(SolcoPalette.muted)
                }
                AudiusTrackList(tracks: draft.tracks.compactMap(\.track))
                let songs = draft.tracks.filter { $0.source == "song" }
                ForEach(songs) { song in
                    SolcoListRow(title: song.title, subtitle: song.creatorName, artworkUrl: nil)
                        .opacity(0.8)
                }
                Button {
                    Task { await save(draft) }
                } label: {
                    Text("Salva nella Libreria").frame(maxWidth: .infinity, minHeight: 50)
                }
                .buttonStyle(SolcoPrimaryButtonStyle())
                .disabled(busy || name.trimmingCharacters(in: .whitespaces).isEmpty)
            }
        }
        .task { status = try? await APIClient.shared.get(PlaylistEngineStatus.self, path: "/api/music/playlist-engine") }
    }

    private func suggest() async {
        busy = true
        defer { busy = false }
        message = nil
        var body: [String: Any] = ["mode": mode, "count": count, "exclude": [Any]()]
        switch mode {
        case "seed": body["seed"] = ["artist": artist.trimmingCharacters(in: .whitespacesAndNewlines)]
        case "describe": body["prompt"] = prompt.trimmingCharacters(in: .whitespacesAndNewlines)
        default: body["mood"] = mood
        }
        let (code, data) = (try? await APIClient.shared.sendReadingErrors(
            method: "POST", path: "/api/music/playlist-engine/suggest", json: body
        )) ?? (0, Data())
        if (200..<300).contains(code), let suggestion = try? APIClient.shared.decodeBody(PlaylistSuggestion.self, from: data) {
            draft = suggestion
            name = suggestion.name
            message = suggestion.notice ?? suggestion.ai.message
        } else if code == 401 {
            message = "Accedi dal Profilo per creare playlist."
        } else {
            message = (try? APIClient.shared.decodeBody(ApiErrorBody.self, from: data))?.message ?? "Non è stato possibile creare la playlist."
        }
    }

    private func save(_ draft: PlaylistSuggestion) async {
        busy = true
        defer { busy = false }
        func orNull(_ value: Any?) -> Any { value ?? NSNull() }
        let (code, data) = (try? await APIClient.shared.sendReadingErrors(
            method: "POST", path: "/api/music/playlist-engine/save",
            json: [
                "name": name.trimmingCharacters(in: .whitespacesAndNewlines),
                "description": orNull(draft.description),
                "tracks": draft.tracks.map(\.json),
            ]
        )) ?? (0, Data())
        if (200..<300).contains(code), let saved = try? APIClient.shared.decodeBody(PlaylistSaveResponse.self, from: data) {
            message = "«\(saved.name)» salvata con \(saved.saved) brani: la trovi in Libreria › Playlist e Preferiti."
        } else {
            message = (try? APIClient.shared.decodeBody(ApiErrorBody.self, from: data))?.message ?? "Salvataggio non riuscito."
        }
    }
}

// MARK: - Offline

struct OfflineView: View {
    @EnvironmentObject private var audio: AudiusMusicPlayer
    @StateObject private var store = OfflineStore.shared

    var body: some View {
        SolcoPage(kicker: "Senza rete", title: "Scaricati", subtitle: "Brani ed episodi salvati su questo iPhone: si ascoltano anche senza connessione.") {
            if store.items.isEmpty {
                SolcoEmptyState(title: "Nessun download", message: "Scarica brani in evidenza o episodi con l’icona ↓ e li ritrovi qui.")
            } else {
                LazyVStack(spacing: 10) {
                    ForEach(store.items) { item in
                        Button {
                            let queue = store.items.map(store.track(for:))
                            Task { await audio.play(track: store.track(for: item), queue: queue) }
                        } label: {
                            SolcoListRow(
                                title: item.meta.title,
                                subtitle: item.meta.artist ?? item.meta.album,
                                artworkUrl: item.artworkUrl,
                                symbol: "arrow.down.circle",
                                isCurrent: audio.currentTrack?.id == item.id
                            )
                        }
                        .buttonStyle(.plain)
                        .contextMenu {
                            Button("Elimina dal dispositivo", systemImage: "trash", role: .destructive) { store.remove(item) }
                        }
                    }
                }
            }
        }
    }
}

/// Pulsante ↓ per scaricare un contenuto offline (stato: in corso, già scaricato).
struct DownloadButton: View {
    @StateObject private var store = OfflineStore.shared
    let key: String
    let path: String
    let artworkUrl: String?

    var body: some View {
        Button {
            Task { await store.download(path: path, key: key, artworkUrl: artworkUrl) }
        } label: {
            Group {
                if store.downloading.contains(key) {
                    ProgressView().controlSize(.small).tint(SolcoPalette.lime)
                } else {
                    Image(systemName: store.contains(key) ? "checkmark.circle.fill" : "arrow.down.circle")
                        .foregroundStyle(SolcoPalette.lime)
                }
            }
            .frame(width: 40, height: 40)
        }
        .buttonStyle(.plain)
        .disabled(store.contains(key) || store.downloading.contains(key))
        .accessibilityLabel(Text(store.contains(key) ? "Scaricato" : "Scarica per l’ascolto offline"))
    }
}

// MARK: - Testi dei brani in evidenza

struct LyricsSheet: View {
    @EnvironmentObject private var audio: AudiusMusicPlayer
    let pathname: String
    let title: String
    @State private var lyrics: Lyrics?
    @State private var loading = true

    var body: some View {
        NavigationStack {
            ScrollViewReader { proxy in
                ScrollView {
                    VStack(alignment: .leading, spacing: 12) {
                        if loading {
                            SolcoLoading()
                        } else if let lyrics {
                            ForEach(Array(lyrics.lines.enumerated()), id: \.offset) { index, line in
                                Text(line.text.isEmpty ? " " : line.text)
                                    .font(.solcoDisplay(.title3, weight: isCurrent(index) ? .bold : .medium))
                                    .foregroundStyle(isCurrent(index) ? AnyShapeStyle(SolcoPalette.brandGradient) : AnyShapeStyle(SolcoPalette.muted))
                                    .id(index)
                                    .onTapGesture {
                                        if let time = line.timeMs { audio.seek(to: Double(time) / 1000) }
                                    }
                            }
                            if let credit = lyrics.credit {
                                Text(credit).font(.solcoBody(.caption)).foregroundStyle(SolcoPalette.muted).padding(.top, 12)
                            }
                        } else {
                            SolcoEmptyState(title: "Testo non disponibile", message: "Per questo brano non c’è ancora il testo.")
                        }
                    }
                    .padding(20)
                }
                .onChange(of: currentIndex) { _, index in
                    if let index { withAnimation { proxy.scrollTo(index, anchor: .center) } }
                }
            }
            .solcoScreenBackground()
            .navigationTitle(title)
            .navigationBarTitleDisplayMode(.inline)
        }
        .presentationDetents([.medium, .large])
        .task {
            lyrics = (try? await APIClient.shared.get(
                LyricsResponse.self, path: "/api/music/lyrics",
                query: [URLQueryItem(name: "featured", value: pathname)]
            ))?.lyrics
            loading = false
        }
    }

    private var currentIndex: Int? {
        guard let lyrics, lyrics.kind == "synced" else { return nil }
        let now = Int(audio.currentSeconds * 1000)
        return lyrics.lines.lastIndex { ($0.timeMs ?? .max) <= now }
    }

    private func isCurrent(_ index: Int) -> Bool { currentIndex == index }
}
