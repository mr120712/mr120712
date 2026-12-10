// @polsia:user-owned — Home dell'app come quella del sito: brani in evidenza per sezione, contatore
// del limite Free, ascolti recenti. Dati da GET /api/music/home-tracks (pubblico) e /api/music/access;
// l'ascolto passa dal proxy del sito (/api/music/home-tracks/stream) con il cookie di sessione.
import SwiftUI

struct HomeView: View {
    @EnvironmentObject private var audio: AudiusMusicPlayer
    @State private var sections: [HomeTrackSection] = []
    /// Classifica «Brani più ascoltati» (come la Home del sito): tutti i brani, i più ascoltati prima.
    @State private var ranked: [(track: HomeTrack, plays: Int)] = []
    @State private var access: MusicAccess?
    @State private var history: [HistoryEntry] = []
    @State private var loading = true
    @State private var failed = false
    @State private var search = ""
    @State private var submittedSearch = ""
    @State private var showsSearch = false

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 26) {
                hero
                listeningRoutes
                MoodChipsRow()
                ExploreGrid()
                if let access, !access.premium, access.signedIn {
                    quotaCard(access)
                }
                if loading && sections.isEmpty {
                    ProgressView("Caricamento dei brani in evidenza…")
                        .tint(SolcoPalette.lime)
                        .frame(maxWidth: .infinity, minHeight: 140)
                } else if failed && ranked.isEmpty {
                    SolcoEmptyState(
                        title: "Brani in evidenza non disponibili",
                        message: "Controlla la connessione e riprova."
                    )
                } else {
                    FeaturedChartRow(ranked: ranked)
                }
                if !history.isEmpty {
                    recentRow
                }
                RecommendationsRow()
            }
            .frame(maxWidth: 900, alignment: .leading)
            .padding(.horizontal, 20)
            .padding(.top, 12)
            .padding(.bottom, 32)
            .frame(maxWidth: .infinity, alignment: .top)
        }
        .scrollIndicators(.hidden)
        .solcoScreenBackground()
        .navigationTitle("Home")
        .navigationBarTitleDisplayMode(.inline)
        .navigationDestination(isPresented: $showsSearch) {
            DiscoveryView(initialQuery: submittedSearch)
        }
        .refreshable { await load() }
        .task { await load() }
    }

    private var hero: some View {
        VStack(alignment: .leading, spacing: 16) {
            SolcoKicker("Musica, radio e podcast")
            (Text("Segui il ").font(.solcoEditorial(size: 54)).foregroundColor(SolcoPalette.foreground)
             + Text("suono.").font(.solcoEditorial(size: 54, italic: true)).foregroundColor(SolcoPalette.lime))
                .accessibilityAddTraits(.isHeader)
            Text("Dai brani che ami a quelli che scoprirai oggi. Tutto in un unico player.")
                .font(.solcoBody(.subheadline))
                .foregroundStyle(SolcoPalette.muted)
                .fixedSize(horizontal: false, vertical: true)
            HStack(spacing: 10) {
                Image(systemName: "magnifyingglass")
                    .foregroundStyle(SolcoPalette.lime)
                    .accessibilityHidden(true)
                TextField("Cerca brani e artisti", text: $search)
                    .font(.solcoBody(.subheadline))
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                    .submitLabel(.search)
                    .onSubmit(openSearch)
                Button(action: openSearch) {
                    Image(systemName: "arrow.right")
                        .foregroundStyle(SolcoPalette.lime)
                        .frame(width: 44, height: 44)
                }
                .buttonStyle(.plain)
                .accessibilityLabel("Apri Cerca")
            }
            .padding(.leading, 14)
            .background(SolcoPalette.surface, in: Capsule())
            .overlay(Capsule().strokeBorder(SolcoPalette.input))
        }
        .padding(22)
        .frame(maxWidth: .infinity, minHeight: 338, alignment: .bottomLeading)
        .background {
            ZStack {
                SolcoPalette.background
                GeometryReader { geometry in
                    Image("VinylArtwork")
                        .resizable()
                        .scaledToFill()
                        .frame(width: geometry.size.width, height: geometry.size.height, alignment: .trailing)
                        .clipped()
                }
                LinearGradient(
                    colors: [SolcoPalette.background, SolcoPalette.background.opacity(0.9), .clear],
                    startPoint: .bottom,
                    endPoint: .top
                )
            }
            .accessibilityHidden(true)
        }
        .clipShape(RoundedRectangle(cornerRadius: 24))
        .overlay(RoundedRectangle(cornerRadius: 24).strokeBorder(SolcoPalette.border))
        .foregroundStyle(SolcoPalette.foreground)
    }

    private func openSearch() {
        submittedSearch = String(search.trimmingCharacters(in: .whitespacesAndNewlines).prefix(80))
        showsSearch = true
    }

    private var listeningRoutes: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack {
                SolcoSectionHeader(title: "Esplora Solco")
                Spacer()
                Image(systemName: "arrow.down.right")
                    .foregroundStyle(SolcoPalette.lime)
                    .accessibilityHidden(true)
            }
            Divider().overlay(SolcoPalette.border)
            listeningRoute("Generi", "Trova il tuo prossimo suono", symbol: "opticaldisc") {
                GenresView()
            }
            listeningRoute("Radio dal vivo", "Sintonizzati sul mondo", symbol: "dot.radiowaves.left.and.right") {
                RadioView()
            }
            listeningRoute("Podcast", "Storie da ascoltare", symbol: "mic") {
                PodcastsView()
            }
        }
    }

    private func listeningRoute<Destination: View>(
        _ title: String, _ description: String, symbol: String,
        @ViewBuilder destination: () -> Destination
    ) -> some View {
        NavigationLink {
            destination()
        } label: {
            HStack(spacing: 14) {
                Image(systemName: symbol)
                    .font(.system(size: 18))
                    .foregroundStyle(SolcoPalette.lime)
                    .frame(width: 42, height: 42)
                    .background(SolcoPalette.elevated, in: Circle())
                    .accessibilityHidden(true)
                VStack(alignment: .leading, spacing: 3) {
                    Text(title)
                        .font(.solcoBody(.subheadline, weight: .semibold))
                        .foregroundStyle(SolcoPalette.foreground)
                    Text(description)
                        .font(.solcoBody(.caption))
                        .foregroundStyle(SolcoPalette.muted)
                }
                Spacer(minLength: 4)
                Image(systemName: "arrow.up.right")
                    .font(.system(size: 13, weight: .semibold))
                    .foregroundStyle(SolcoPalette.lime)
                    .accessibilityHidden(true)
            }
            .padding(10)
            .frame(minHeight: 64)
            .background(SolcoPalette.surface, in: RoundedRectangle(cornerRadius: 14))
            .overlay(RoundedRectangle(cornerRadius: 14).strokeBorder(SolcoPalette.border))
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }

    private func quotaCard(_ access: MusicAccess) -> some View {
        HStack(spacing: 14) {
            VStack(alignment: .leading, spacing: 4) {
                Text("Piano Free")
                    .font(.solcoDisplay(.headline))
                    .foregroundStyle(SolcoPalette.foreground)
                Text(quotaLine(access))
                    .font(.solcoBody(.footnote))
                    .foregroundStyle(SolcoPalette.muted)
                    .fixedSize(horizontal: false, vertical: true)
            }
            Spacer(minLength: 8)
            NavigationLink {
                PremiumView()
            } label: {
                Text("Premium")
                    .padding(.horizontal, 14)
                    .frame(minHeight: 40)
            }
            .buttonStyle(SolcoPrimaryButtonStyle())
        }
        .padding(16)
        .solcoCard()
    }

    private func quotaLine(_ access: MusicAccess) -> String {
        var parts: [String] = []
        if let used = access.playsUsed, let limit = access.playsLimit {
            parts.append("Ascolti: \(min(used, limit)) di \(limit)")
        }
        if let used = access.featuredPlaysUsed, let limit = access.featuredPlaysLimit {
            parts.append("Brani in evidenza: \(min(used, limit)) di \(limit)")
        }
        return parts.isEmpty ? "Radio e YouTube senza limiti." : parts.joined(separator: " · ") + " questo mese"
    }

    private var recentRow: some View {
        VStack(alignment: .leading, spacing: 12) {
            SolcoSectionHeader(title: "Ascoltati di recente")
            ScrollView(.horizontal) {
                LazyHStack(alignment: .top, spacing: 14) {
                    ForEach(history.prefix(20)) { entry in
                        SolcoCoverTile(
                            title: entry.title,
                            subtitle: entry.artistName,
                            artworkUrl: entry.artworkUrl,
                            symbol: entry.playbackMode == "radio" ? "dot.radiowaves.left.and.right" : "music.note"
                        )
                    }
                }
            }
            .scrollIndicators(.hidden)
        }
    }

    private func load() async {
        loading = true
        defer { loading = false }
        async let tracks = try? APIClient.shared.get(HomeTracksResponse.self, path: "/api/music/home-tracks")
        async let accessResult = try? APIClient.shared.get(MusicAccess.self, path: "/api/music/access")
        async let library = try? APIClient.shared.get(LibraryResponse.self, path: "/api/music/library")
        async let chart = try? APIClient.shared.get(HomeTracksChart.self, path: "/api/music/home-tracks/chart")
        let (loadedTracks, loadedAccess, loadedLibrary, loadedChart) = await (tracks, accessResult, library, chart)
        if let loadedTracks {
            let filled = loadedTracks.sections.filter { !$0.items.isEmpty }
            sections = filled.isEmpty && !loadedTracks.items.isEmpty
                ? [HomeTrackSection(id: "evidenza", title: "In evidenza", items: loadedTracks.items)]
                : filled
            failed = false
        } else {
            failed = true
        }
        // Ogni brano una volta, i più ascoltati prima; a parità l'ordine dell'elenco.
        var seen = Set<String>()
        let all = sections.flatMap(\.items).filter { seen.insert($0.id).inserted }
        let plays = loadedChart?.plays ?? [:]
        ranked = all.enumerated()
            .sorted { lhs, rhs in
                let a = plays[lhs.element.id] ?? 0, b = plays[rhs.element.id] ?? 0
                return a != b ? a > b : lhs.offset < rhs.offset
            }
            .map { (track: $0.element, plays: max(0, plays[$0.element.id] ?? 0)) }
        access = loadedAccess
        history = loadedLibrary?.history ?? []
    }
}

/// Una sezione dei brani in evidenza: copertine scorrevoli, tocca per ascoltare l'intera sezione.
struct FeaturedSectionRow: View {
    @EnvironmentObject private var audio: AudiusMusicPlayer
    let section: HomeTrackSection

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack {
                SolcoSectionHeader(title: section.title)
                Spacer()
                Button {
                    let queue = section.items.map(AudiusTrack.featured)
                    if let first = queue.first { Task { await audio.play(track: first, queue: queue) } }
                } label: {
                    Label("Riproduci", systemImage: "play.fill")
                        .font(.solcoBody(.footnote, weight: .semibold))
                        .padding(.horizontal, 12)
                        .frame(minHeight: 34)
                }
                .buttonStyle(SolcoSecondaryButtonStyle())
                .accessibilityLabel(Text("Riproduci \(section.title)"))
            }
            ScrollView(.horizontal) {
                LazyHStack(alignment: .top, spacing: 14) {
                    ForEach(section.items) { item in
                        Button {
                            let queue = section.items.map(AudiusTrack.featured)
                            Task { await audio.play(track: .featured(item), queue: queue) }
                        } label: {
                            SolcoCoverTile(
                                title: item.title,
                                subtitle: item.artist ?? "Solco",
                                artworkUrl: item.artworkUrl,
                                symbol: "music.note",
                                isPlaying: audio.currentTrack?.id == item.id && audio.isPlaying
                            )
                        }
                        .buttonStyle(.plain)
                        .contextMenu {
                            if let shareId = item.shareId {
                                Button("Scarica per l’ascolto offline", systemImage: "arrow.down.circle") {
                                    Task {
                                        await OfflineStore.shared.download(
                                            path: "/api/music/featured/tracks/\(shareId)/download",
                                            key: "featured:\(shareId)",
                                            artworkUrl: APIClient.shared.resolvedURLString(item.artworkUrl)
                                        )
                                    }
                                }
                            }
                        }
                    }
                }
            }
            .scrollIndicators(.hidden)
        }
    }
}

/// «Brani più ascoltati»: la classifica dei brani in evidenza (ultimi 30 giorni, al massimo un
/// ascolto al giorno per persona, calcolata dal sito). La coda è la classifica, nel suo ordine.
struct FeaturedChartRow: View {
    @EnvironmentObject private var audio: AudiusMusicPlayer
    let ranked: [(track: HomeTrack, plays: Int)]

    var body: some View {
        if !ranked.isEmpty {
            VStack(alignment: .leading, spacing: 12) {
                SolcoKicker("Classifica · ultimi 30 giorni")
                SolcoSectionHeader(title: "Brani più ascoltati")
                LazyVStack(spacing: 10) {
                    ForEach(Array(ranked.enumerated()), id: \.element.track.id) { index, entry in
                        Button {
                            let queue = ranked.map { AudiusTrack.featured($0.track) }
                            Task { await audio.play(track: .featured(entry.track), queue: queue) }
                        } label: {
                            HStack(spacing: 12) {
                                Text("\(index + 1)")
                                    .font(.solcoDisplay(.title2, weight: .bold).monospacedDigit())
                                    .foregroundStyle(index < 3 ? AnyShapeStyle(SolcoPalette.brandGradient) : AnyShapeStyle(SolcoPalette.muted))
                                    .frame(minWidth: 34)
                                SolcoListRow(
                                    title: entry.track.title,
                                    subtitle: [entry.track.artist ?? "Solco", entry.plays > 0 ? (entry.plays == 1 ? "1 ascolto" : "\(entry.plays) ascolti") : nil]
                                        .compactMap { $0 }.joined(separator: " · "),
                                    artworkUrl: entry.track.artworkUrl,
                                    isCurrent: audio.currentTrack?.id == entry.track.id
                                )
                            }
                        }
                        .buttonStyle(.plain)
                        .accessibilityLabel(Text("Numero \(index + 1): \(entry.track.title)"))
                        .contextMenu {
                            if let shareId = entry.track.shareId {
                                Button("Scarica per l’ascolto offline", systemImage: "arrow.down.circle") {
                                    Task {
                                        await OfflineStore.shared.download(
                                            path: "/api/music/featured/tracks/\(shareId)/download",
                                            key: "featured:\(shareId)",
                                            artworkUrl: APIClient.shared.resolvedURLString(entry.track.artworkUrl)
                                        )
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

// MARK: - Componenti condivisi delle nuove schermate

struct SolcoSectionHeader: View {
    let title: String

    var body: some View {
        Text(title)
            .font(.solcoDisplay(.title3, weight: .semibold))
            .foregroundStyle(SolcoPalette.foreground)
            .accessibilityAddTraits(.isHeader)
    }
}

/// Copertina quadrata con titolo e sottotitolo, come le card dei brani del sito.
struct SolcoCoverTile: View {
    let title: String
    let subtitle: String
    let artworkUrl: String?
    var symbol: String = "music.note"
    var isPlaying = false
    var size: CGFloat = 148

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            SolcoArtwork(url: artworkUrl, symbol: symbol)
                .frame(width: size, height: size)
                .clipShape(RoundedRectangle(cornerRadius: SolcoRadius.card, style: .continuous))
                .overlay(
                    RoundedRectangle(cornerRadius: SolcoRadius.card, style: .continuous)
                        .strokeBorder(isPlaying ? SolcoPalette.lime : SolcoPalette.border, lineWidth: isPlaying ? 2 : 1)
                )
                .overlay(alignment: .bottomTrailing) {
                    if isPlaying {
                        Image(systemName: "waveform")
                            .font(.system(size: 13, weight: .bold))
                            .foregroundStyle(SolcoPalette.ink)
                            .padding(7)
                            .background(SolcoPalette.brandGradient, in: Circle())
                            .padding(8)
                    }
                }
                .shadow(color: .black.opacity(0.28), radius: 12, x: 0, y: 6)
            Text(title)
                .font(.solcoBody(.subheadline, weight: .semibold))
                .foregroundStyle(SolcoPalette.foreground)
                .lineLimit(2)
            Text(subtitle)
                .font(.solcoBody(.caption))
                .foregroundStyle(SolcoPalette.muted)
                .lineLimit(1)
        }
        .frame(width: size, alignment: .leading)
        .accessibilityElement(children: .combine)
    }
}

/// Copertina da URL del sito (relativo o https) con un simbolo di riserva.
struct SolcoArtwork: View {
    let url: String?
    var symbol: String = "music.note"

    var body: some View {
        ZStack {
            LinearGradient(
                colors: [SolcoPalette.accent, SolcoPalette.elevated],
                startPoint: .topLeading,
                endPoint: .bottomTrailing
            )
            Image(systemName: symbol)
                .font(.system(size: 26, weight: .light))
                .foregroundStyle(SolcoPalette.accentForeground.opacity(0.8))
            if let resolved = APIClient.shared.resolvedURL(url) {
                AsyncImage(url: resolved) { phase in
                    if let image = phase.image {
                        image.resizable().scaledToFill()
                    }
                }
            }
        }
        .clipped()
        .accessibilityHidden(true)
    }
}

struct SolcoEmptyState: View {
    let title: String
    let message: String

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(title)
                .font(.solcoDisplay(.headline))
                .foregroundStyle(SolcoPalette.foreground)
            Text(message)
                .font(.solcoBody(.subheadline))
                .foregroundStyle(SolcoPalette.muted)
                .fixedSize(horizontal: false, vertical: true)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(18)
        .solcoCard()
    }
}

/// Riga di un elenco (stazione, episodio, brano) nello stile delle liste del sito.
struct SolcoListRow: View {
    let title: String
    let subtitle: String?
    let artworkUrl: String?
    var symbol: String = "music.note"
    var isCurrent = false

    var body: some View {
        HStack(spacing: 12) {
            SolcoArtwork(url: artworkUrl, symbol: symbol)
                .frame(width: 52, height: 52)
                .clipShape(RoundedRectangle(cornerRadius: SolcoRadius.small, style: .continuous))
            VStack(alignment: .leading, spacing: 3) {
                Text(title)
                    .font(.solcoBody(.subheadline, weight: .semibold))
                    .foregroundStyle(isCurrent ? SolcoPalette.lime : SolcoPalette.foreground)
                    .lineLimit(2)
                if let subtitle, !subtitle.isEmpty {
                    Text(subtitle)
                        .font(.solcoBody(.caption))
                        .foregroundStyle(SolcoPalette.muted)
                        .lineLimit(1)
                }
            }
            Spacer(minLength: 8)
            Image(systemName: isCurrent ? "waveform" : "play.fill")
                .font(.system(size: 14, weight: .bold))
                .foregroundStyle(SolcoPalette.lime)
                .accessibilityHidden(true)
        }
        .padding(10)
        .solcoCard(cornerRadius: SolcoRadius.card)
        .accessibilityElement(children: .combine)
    }
}
