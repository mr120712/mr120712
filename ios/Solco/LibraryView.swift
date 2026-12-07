// @polsia:user-owned — Libreria come nel sito: ascolti recenti, stazioni salvate, podcast seguiti e
// le raccolte (Preferiti e playlist, PlayerLandingView). Dati da GET /api/music/library (account).
import SwiftUI

struct LibraryView: View {
    @EnvironmentObject private var audio: AudiusMusicPlayer
    @State private var library: LibraryResponse?
    @State private var signedOut = false
    @State private var loading = true

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 24) {
                VStack(alignment: .leading, spacing: 6) {
                    SolcoKicker("La tua musica")
                    Text("Libreria")
                        .font(.solcoDisplay(.largeTitle, weight: .bold))
                        .foregroundStyle(SolcoPalette.foreground)
                    Text("Playlist, preferiti, radio, podcast e ascolti recenti.")
                        .font(.solcoBody(.subheadline))
                        .foregroundStyle(SolcoPalette.muted)
                }

                NavigationLink {
                    PlayerLandingView()
                } label: {
                    HStack(spacing: 14) {
                        Image(systemName: "music.note.list")
                            .font(.system(size: 20, weight: .semibold))
                            .foregroundStyle(SolcoPalette.ink)
                            .frame(width: 48, height: 48)
                            .background(SolcoPalette.brandGradient, in: RoundedRectangle(cornerRadius: SolcoRadius.control))
                        VStack(alignment: .leading, spacing: 3) {
                            Text("Playlist e Preferiti")
                                .font(.solcoDisplay(.headline))
                                .foregroundStyle(SolcoPalette.foreground)
                            Text("Le raccolte del tuo account")
                                .font(.solcoBody(.caption))
                                .foregroundStyle(SolcoPalette.muted)
                        }
                        Spacer()
                        Image(systemName: "chevron.right").foregroundStyle(SolcoPalette.muted)
                    }
                    .padding(14)
                    .solcoCard()
                }
                .buttonStyle(.plain)

                NavigationLink {
                    OfflineView()
                } label: {
                    HStack(spacing: 14) {
                        Image(systemName: "arrow.down.circle")
                            .font(.system(size: 20, weight: .semibold))
                            .foregroundStyle(SolcoPalette.lime)
                            .frame(width: 48, height: 48)
                            .background(SolcoPalette.accent, in: RoundedRectangle(cornerRadius: SolcoRadius.control))
                        VStack(alignment: .leading, spacing: 3) {
                            Text("Scaricati")
                                .font(.solcoDisplay(.headline))
                                .foregroundStyle(SolcoPalette.foreground)
                            Text("Ascolta senza connessione")
                                .font(.solcoBody(.caption))
                                .foregroundStyle(SolcoPalette.muted)
                        }
                        Spacer()
                        Image(systemName: "chevron.right").foregroundStyle(SolcoPalette.muted)
                    }
                    .padding(14)
                    .solcoCard()
                }
                .buttonStyle(.plain)

                if signedOut {
                    SolcoEmptyState(
                        title: "Accedi per la tua Libreria",
                        message: "Stazioni salvate, podcast seguiti e ascolti recenti restano nel tuo account: accedi dal Profilo."
                    )
                } else if loading && library == nil {
                    ProgressView().tint(SolcoPalette.lime).frame(maxWidth: .infinity, minHeight: 100)
                } else if let library {
                    stationsSection(library.stations)
                    podcastsSection(library.podcasts)
                    historySection(library.history)
                }
            }
            .frame(maxWidth: 820, alignment: .leading)
            .padding(.horizontal, 20)
            .padding(.vertical, 16)
            .frame(maxWidth: .infinity, alignment: .top)
        }
        .scrollIndicators(.hidden)
        .solcoScreenBackground()
        .navigationTitle("Libreria")
        .navigationBarTitleDisplayMode(.inline)
        .refreshable { await load() }
        .task { await load() }
    }

    @ViewBuilder
    private func stationsSection(_ stations: [SavedStation]) -> some View {
        if !stations.isEmpty {
            VStack(alignment: .leading, spacing: 10) {
                SolcoSectionHeader(title: "Le tue radio")
                ForEach(stations) { station in
                    Button {
                        let tracks = stations.map(Self.radioTrack)
                        Task { await audio.play(track: Self.radioTrack(station), queue: tracks) }
                    } label: {
                        SolcoListRow(
                            title: station.name,
                            subtitle: station.country,
                            artworkUrl: station.artworkUrl,
                            symbol: "dot.radiowaves.left.and.right",
                            isCurrent: audio.currentTrack?.id == station.stationId
                        )
                    }
                    .buttonStyle(.plain)
                }
            }
        }
    }

    @ViewBuilder
    private func podcastsSection(_ podcasts: [FollowedPodcast]) -> some View {
        if !podcasts.isEmpty {
            VStack(alignment: .leading, spacing: 10) {
                SolcoSectionHeader(title: "Podcast che segui")
                ScrollView(.horizontal) {
                    LazyHStack(alignment: .top, spacing: 14) {
                        ForEach(podcasts) { followed in
                            NavigationLink {
                                PodcastDetailView(
                                    podcast: Podcast(
                                        id: followed.podcastId,
                                        title: followed.title,
                                        author: followed.author,
                                        artworkUrl: followed.artworkUrl,
                                        genre: nil
                                    )
                                )
                            } label: {
                                SolcoCoverTile(
                                    title: followed.title,
                                    subtitle: followed.author ?? "Podcast",
                                    artworkUrl: followed.artworkUrl,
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
    }

    @ViewBuilder
    private func historySection(_ history: [HistoryEntry]) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            SolcoSectionHeader(title: "Ascolti recenti")
            if history.isEmpty {
                Text("Quello che ascolti comparirà qui.")
                    .font(.solcoBody(.subheadline))
                    .foregroundStyle(SolcoPalette.muted)
            } else {
                ForEach(history.prefix(30)) { entry in
                    SolcoListRow(
                        title: entry.title,
                        subtitle: "\(entry.artistName) · \(entry.sourceLabel)",
                        artworkUrl: entry.artworkUrl,
                        symbol: entry.playbackMode == "radio" ? "dot.radiowaves.left.and.right" : "music.note",
                        isCurrent: audio.currentTrack?.qualifiedId == entry.qualifiedId
                    )
                }
            }
        }
    }

    private static func radioTrack(_ station: SavedStation) -> AudiusTrack {
        .radio(
            RadioStation(
                id: station.stationId,
                name: station.name,
                artworkUrl: station.artworkUrl,
                country: station.country,
                countryCode: nil,
                tags: station.tags.map { $0.split(separator: ",").map(String.init) } ?? [],
                codec: nil,
                bitrate: nil,
                homepage: station.homepage,
                votes: 0
            )
        )
    }

    private func load() async {
        loading = true
        defer { loading = false }
        do {
            library = try await APIClient.shared.get(LibraryResponse.self, path: "/api/music/library")
            signedOut = false
        } catch SolcoAPIError.unauthorized {
            signedOut = true
        } catch {
            library = nil
        }
    }
}
