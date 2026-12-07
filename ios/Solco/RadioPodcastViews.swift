// @polsia:user-owned — Radio e Podcast come nel sito. Elenchi pubblici (GET /api/music/radio,
// /api/music/podcasts); l'ascolto passa dalle route di stream del sito con il cookie di sessione
// (radio senza limite, episodi nel limite Free). Salvare una stazione o seguire un podcast scrive nella
// Libreria del sito (POST /api/music/library, con Origin).
import SwiftUI

struct RadioView: View {
    @EnvironmentObject private var audio: AudiusMusicPlayer
    @State private var query = ""
    @State private var submitted = ""
    @State private var stations: [RadioStation] = []
    @State private var loading = false
    @State private var notice: String?
    @State private var saved: Set<String> = []

    private let genres = ["pop", "rock", "jazz", "classical", "dance", "hiphop", "news", "chillout"]

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 18) {
                VStack(alignment: .leading, spacing: 6) {
                    SolcoKicker("In diretta")
                    Text("Radio")
                        .font(.solcoDisplay(.largeTitle, weight: .bold))
                        .foregroundStyle(SolcoPalette.foreground)
                    Text("Stazioni da tutto il mondo, senza limiti anche con il piano Free.")
                        .font(.solcoBody(.subheadline))
                        .foregroundStyle(SolcoPalette.muted)
                }
                SolcoSearchField(placeholder: "Cerca una stazione", text: $query) {
                    submitted = query.trimmingCharacters(in: .whitespacesAndNewlines)
                }
                ScrollView(.horizontal) {
                    HStack(spacing: 8) {
                        ForEach(genres, id: \.self) { genre in
                            Button {
                                query = genre
                                submitted = genre
                            } label: {
                                Text(genre.capitalized)
                                    .font(.solcoBody(.footnote, weight: .semibold))
                                    .padding(.horizontal, 12)
                                    .frame(minHeight: 34)
                            }
                            .buttonStyle(SolcoSecondaryButtonStyle())
                        }
                    }
                }
                .scrollIndicators(.hidden)
                if let notice {
                    Text(notice).font(.solcoBody(.footnote)).foregroundStyle(SolcoPalette.aqua)
                }
                if loading {
                    ProgressView().tint(SolcoPalette.lime).frame(maxWidth: .infinity, minHeight: 100)
                } else if stations.isEmpty {
                    SolcoEmptyState(title: "Nessuna stazione", message: "Prova un altro nome o un genere.")
                } else {
                    LazyVStack(spacing: 10) {
                        ForEach(stations) { station in
                            HStack(spacing: 8) {
                                Button {
                                    let queue = stations.map(AudiusTrack.radio)
                                    Task { await audio.play(track: .radio(station), queue: queue) }
                                } label: {
                                    SolcoListRow(
                                        title: station.name,
                                        subtitle: [station.country, station.tags.prefix(2).joined(separator: ", ")]
                                            .compactMap { $0 }.filter { !$0.isEmpty }.joined(separator: " · "),
                                        artworkUrl: station.artworkUrl,
                                        symbol: "dot.radiowaves.left.and.right",
                                        isCurrent: audio.currentTrack?.id == station.id
                                    )
                                }
                                .buttonStyle(.plain)
                                Button {
                                    Task { await save(station) }
                                } label: {
                                    Image(systemName: saved.contains(station.id) ? "heart.fill" : "heart")
                                        .foregroundStyle(SolcoPalette.lime)
                                        .frame(width: 44, height: 44)
                                }
                                .accessibilityLabel(Text(saved.contains(station.id) ? "Stazione salvata" : "Salva la stazione"))
                            }
                        }
                    }
                }
            }
            .frame(maxWidth: 820, alignment: .leading)
            .padding(.horizontal, 20)
            .padding(.vertical, 16)
            .frame(maxWidth: .infinity, alignment: .top)
        }
        .scrollIndicators(.hidden)
        .solcoScreenBackground()
        .navigationTitle("Radio")
        .navigationBarTitleDisplayMode(.inline)
        .task(id: submitted) { await load() }
    }

    private func load() async {
        loading = true
        defer { loading = false }
        var items = [URLQueryItem(name: "limit", value: "40")]
        if submitted.isEmpty {
            items.append(URLQueryItem(name: "country", value: "IT"))
        } else {
            items.append(URLQueryItem(name: "q", value: submitted))
        }
        let response = try? await APIClient.shared.get(RadioListResponse.self, path: "/api/music/radio", query: items)
        stations = response?.stations ?? []
        notice = response?.outcome == "unavailable" ? "Il catalogo delle radio non risponde. Riprova tra poco." : nil
    }

    private func save(_ station: RadioStation) async {
        func orNull(_ value: Any?) -> Any { value ?? NSNull() }
        let payload: [String: Any] = [
            "action": "save_station",
            "station": [
                "stationId": station.id,
                "name": station.name,
                "artworkUrl": orNull(station.artworkUrl),
                "country": orNull(station.country),
                "tags": orNull(station.tags.isEmpty ? nil : station.tags.joined(separator: ",")),
                "homepage": orNull(station.homepage),
            ] as [String: Any],
        ]
        do {
            try await APIClient.shared.sendRaw(method: "POST", path: "/api/music/library", json: payload)
            saved.insert(station.id)
            notice = "«\(station.name)» è nella tua Libreria."
        } catch SolcoAPIError.unauthorized {
            notice = "Accedi dal Profilo per salvare le stazioni."
        } catch {
            notice = "Non è stato possibile salvare la stazione."
        }
    }
}

struct PodcastsView: View {
    @State private var query = ""
    @State private var submitted = ""
    @State private var podcasts: [Podcast] = []
    @State private var loading = false

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 18) {
                VStack(alignment: .leading, spacing: 6) {
                    SolcoKicker("Da ascoltare")
                    Text("Podcast")
                        .font(.solcoDisplay(.largeTitle, weight: .bold))
                        .foregroundStyle(SolcoPalette.foreground)
                    Text("Programmi a puntate da tutto il mondo. Con il piano Free ogni episodio conta negli ascolti del mese.")
                        .font(.solcoBody(.subheadline))
                        .foregroundStyle(SolcoPalette.muted)
                        .fixedSize(horizontal: false, vertical: true)
                }
                SolcoSearchField(placeholder: "Cerca un podcast", text: $query) {
                    submitted = query.trimmingCharacters(in: .whitespacesAndNewlines)
                }
                if loading {
                    ProgressView().tint(SolcoPalette.lime).frame(maxWidth: .infinity, minHeight: 100)
                } else if podcasts.isEmpty {
                    SolcoEmptyState(title: "Nessun podcast", message: "Prova con un altro nome.")
                } else {
                    LazyVGrid(columns: [GridItem(.adaptive(minimum: 150), spacing: 14)], spacing: 18) {
                        ForEach(podcasts) { podcast in
                            NavigationLink {
                                PodcastDetailView(podcast: podcast)
                            } label: {
                                SolcoCoverTile(
                                    title: podcast.title,
                                    subtitle: podcast.author ?? podcast.genre ?? "Podcast",
                                    artworkUrl: podcast.artworkUrl,
                                    symbol: "mic",
                                    size: 150
                                )
                            }
                            .buttonStyle(.plain)
                        }
                    }
                }
            }
            .frame(maxWidth: 820, alignment: .leading)
            .padding(.horizontal, 20)
            .padding(.vertical, 16)
            .frame(maxWidth: .infinity, alignment: .top)
        }
        .scrollIndicators(.hidden)
        .solcoScreenBackground()
        .navigationTitle("Podcast")
        .navigationBarTitleDisplayMode(.inline)
        .task(id: submitted) { await load() }
    }

    private func load() async {
        loading = true
        defer { loading = false }
        let items = submitted.isEmpty ? [] : [URLQueryItem(name: "q", value: submitted)]
        let response = try? await APIClient.shared.get(PodcastListResponse.self, path: "/api/music/podcasts", query: items)
        podcasts = response?.podcasts ?? []
    }
}

struct PodcastDetailView: View {
    @EnvironmentObject private var audio: AudiusMusicPlayer
    let podcast: Podcast
    @State private var episodes: [PodcastEpisode] = []
    @State private var loading = true
    @State private var notice: String?

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 18) {
                HStack(alignment: .bottom, spacing: 16) {
                    SolcoArtwork(url: podcast.artworkUrl, symbol: "mic")
                        .frame(width: 120, height: 120)
                        .clipShape(RoundedRectangle(cornerRadius: SolcoRadius.card, style: .continuous))
                    VStack(alignment: .leading, spacing: 6) {
                        Text(podcast.title)
                            .font(.solcoDisplay(.title2, weight: .bold))
                            .foregroundStyle(SolcoPalette.foreground)
                        if let author = podcast.author {
                            Text(author).font(.solcoBody(.subheadline)).foregroundStyle(SolcoPalette.muted)
                        }
                        Button {
                            Task { await follow() }
                        } label: {
                            Label("Segui", systemImage: "plus")
                                .padding(.horizontal, 14)
                                .frame(minHeight: 36)
                        }
                        .buttonStyle(SolcoSecondaryButtonStyle())
                    }
                }
                if let notice {
                    Text(notice).font(.solcoBody(.footnote)).foregroundStyle(SolcoPalette.aqua)
                }
                if loading {
                    ProgressView().tint(SolcoPalette.lime).frame(maxWidth: .infinity, minHeight: 100)
                } else if episodes.isEmpty {
                    SolcoEmptyState(title: "Nessun episodio", message: "Il feed del podcast non risponde o è vuoto.")
                } else {
                    LazyVStack(spacing: 10) {
                        ForEach(episodes) { episode in
                            HStack(spacing: 6) {
                                Button {
                                    let queue = episodes.map { AudiusTrack.podcast($0, of: podcast) }
                                    Task { await audio.play(track: .podcast(episode, of: podcast), queue: queue) }
                                } label: {
                                    SolcoListRow(
                                        title: episode.title,
                                        subtitle: episodeSubtitle(episode),
                                        artworkUrl: episode.artworkUrl ?? podcast.artworkUrl,
                                        symbol: "mic",
                                        isCurrent: audio.currentTrack?.id == "\(podcast.id)~\(episode.key)"
                                    )
                                }
                                .buttonStyle(.plain)
                                DownloadButton(
                                    key: "podcast:\(podcast.id)~\(episode.key)",
                                    path: "/api/music/podcasts/\(podcast.id)/episodes/\(episode.key)/download",
                                    artworkUrl: episode.artworkUrl ?? podcast.artworkUrl
                                )
                            }
                        }
                    }
                }
            }
            .frame(maxWidth: 820, alignment: .leading)
            .padding(.horizontal, 20)
            .padding(.vertical, 16)
            .frame(maxWidth: .infinity, alignment: .top)
        }
        .scrollIndicators(.hidden)
        .solcoScreenBackground()
        .navigationTitle(podcast.title)
        .navigationBarTitleDisplayMode(.inline)
        .task { await load() }
    }

    private func episodeSubtitle(_ episode: PodcastEpisode) -> String {
        var parts: [String] = []
        if let date = episode.publishedAt?.prefix(10) { parts.append(String(date)) }
        if let seconds = episode.durationSeconds, seconds > 0 { parts.append("\(seconds / 60) min") }
        return parts.joined(separator: " · ")
    }

    private func load() async {
        loading = true
        defer { loading = false }
        let response = try? await APIClient.shared.get(
            PodcastDetailResponse.self,
            path: "/api/music/podcasts/\(podcast.id)"
        )
        episodes = response?.episodes ?? []
    }

    private func follow() async {
        func orNull(_ value: Any?) -> Any { value ?? NSNull() }
        let payload: [String: Any] = [
            "action": "follow_podcast",
            "podcast": [
                "podcastId": podcast.id,
                "title": podcast.title,
                "author": orNull(podcast.author),
                "artworkUrl": orNull(podcast.artworkUrl),
            ] as [String: Any],
        ]
        do {
            try await APIClient.shared.sendRaw(method: "POST", path: "/api/music/library", json: payload)
            notice = "Segui «\(podcast.title)»: lo trovi nella Libreria."
        } catch SolcoAPIError.unauthorized {
            notice = "Accedi dal Profilo per seguire i podcast."
        } catch {
            notice = "Non è stato possibile seguire il podcast."
        }
    }
}

/// Campo di ricerca nello stile del sito.
struct SolcoSearchField: View {
    let placeholder: String
    @Binding var text: String
    let onSubmit: () -> Void

    var body: some View {
        HStack(spacing: 10) {
            Image(systemName: "magnifyingglass")
                .foregroundStyle(SolcoPalette.lime)
                .accessibilityHidden(true)
            TextField(placeholder, text: $text)
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
                .submitLabel(.search)
                .onSubmit(onSubmit)
        }
        .padding(.horizontal, 14)
        .frame(minHeight: 50)
        .solcoCard(cornerRadius: SolcoRadius.card)
    }
}
