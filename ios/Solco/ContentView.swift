// @polsia:user-owned
import SwiftUI

struct ContentView: View {
    @Environment(\.horizontalSizeClass) private var sizeClass
    @AppStorage("solco.onboarding.completed") private var onboardingCompleted = false
    @State private var phoneSection: SolcoSection = .home
    @State private var tabletSection: SolcoSection? = .home
    @StateObject private var audioPlayer = AudiusMusicPlayer()

    var body: some View {
        Group {
            if !onboardingCompleted {
                OnboardingView { onboardingCompleted = true }
            } else if sizeClass == .regular {
                tabletNavigation
            } else {
                phoneNavigation
            }
        }
        .environmentObject(audioPlayer)
        .task {
            #if DEBUG
            let args = ProcessInfo.processInfo.arguments
            if args.contains("--solco-fixture-podcast") { audioPlayer.prepareValidationAudio(live: false) }
            if args.contains("--solco-fixture-radio") { audioPlayer.prepareValidationAudio(live: true) }
            #endif
        }
        .solcoScreenBackground()
        // I brani offline sono dell'account che li ha scaricati (come il sito). Solo con una risposta
        // del server: senza rete non si cancella nulla.
        .task {
            do {
                let user = try await APIClient.shared.currentSession()
                OfflineStore.shared.claim(userID: user?.id)
            } catch {}
        }
        // Limite Free finito: Premium in primo piano, come il blocco del player del sito.
        .sheet(isPresented: Binding(
            get: { audioPlayer.paywallReason != nil },
            set: { if !$0 { audioPlayer.paywallReason = nil } }
        )) {
            NavigationStack {
                PremiumView()
                    .safeAreaInset(edge: .top) {
                        if let reason = audioPlayer.paywallReason {
                            Text(reason)
                                .font(.solcoBody(.footnote, weight: .semibold))
                                .foregroundStyle(SolcoPalette.ink)
                                .frame(maxWidth: .infinity, alignment: .leading)
                                .padding(12)
                                .background(SolcoPalette.brandGradient)
                        }
                    }
                    .toolbar {
                        ToolbarItem(placement: .cancellationAction) {
                            Button("Chiudi") { audioPlayer.paywallReason = nil }
                        }
                    }
            }
            .environmentObject(audioPlayer)
            .preferredColorScheme(.dark)
        }
    }

    private var phoneNavigation: some View {
        TabView(selection: $phoneSection) {
            ForEach(SolcoSection.tabs) { section in
                NavigationStack {
                    sectionContent(section)
                        .safeAreaInset(edge: .bottom, spacing: 0) {
                            AudiusMiniPlayer()
                        }
                        .toolbar {
                            ToolbarItem(placement: .topBarTrailing) {
                                NavigationLink {
                                    ProfileView()
                                } label: {
                                    Image(systemName: "person.crop.circle")
                                        .foregroundStyle(SolcoPalette.lime)
                                }
                                .accessibilityLabel(Text("Profilo"))
                            }
                        }
                }
                .tabItem {
                    Label {
                        Text(LocalizedStringKey(section.titleKey))
                    } icon: {
                        Image(systemName: section.symbol)
                    }
                }
                .tag(section)
            }
        }
        .tint(SolcoPalette.lime)
    }

    private var tabletNavigation: some View {
        NavigationSplitView {
            List(selection: $tabletSection) {
                ForEach(SolcoSection.allCases) { section in
                    Label {
                        Text(LocalizedStringKey(section.titleKey))
                    } icon: {
                        Image(systemName: section.symbol)
                    }
                    .tag(section as SolcoSection?)
                }
            }
            .scrollContentBackground(.hidden)
            .solcoScreenBackground()
            .navigationTitle("SOLCO")
            .navigationSplitViewColumnWidth(min: 230, ideal: 260)
        } detail: {
            NavigationStack {
                sectionContent(tabletSection ?? .home)
                    .safeAreaInset(edge: .bottom, spacing: 0) {
                        AudiusMiniPlayer()
                    }
            }
        }
    }

    @ViewBuilder
    private func sectionContent(_ section: SolcoSection) -> some View {
        switch section {
        case .home:
            HomeView()
        case .discover:
            DiscoveryView()
        case .radio:
            RadioView()
        case .podcasts:
            PodcastsView()
        case .library:
            LibraryView()
        case .profile:
            ProfileView()
        }
    }
}

private struct OnboardingPage: Identifiable {
    let id: Int
    let title: String
    let body: String
    let symbol: String

    static let all: [OnboardingPage] = [
        OnboardingPage(id: 0, title: "onboarding.first.title", body: "onboarding.first.body", symbol: "person.wave.2"),
        OnboardingPage(id: 1, title: "onboarding.second.title", body: "onboarding.second.body", symbol: "waveform.path"),
        OnboardingPage(id: 2, title: "onboarding.third.title", body: "onboarding.third.body", symbol: "checkmark.shield"),
    ]
}

private struct OnboardingView: View {
    let onComplete: () -> Void
    @State private var selectedPage = 0
    @ScaledMetric(relativeTo: .largeTitle) private var markSize: CGFloat = 112

    var body: some View {
        VStack(spacing: 0) {
            HStack(spacing: 12) {
                SolcoMark()
                    .stroke(SolcoPalette.brandGradient, style: SolcoMark().strokeStyle(in: CGRect(x: 0, y: 0, width: 42, height: 42)))
                    .frame(width: 42, height: 42)
                    .accessibilityLabel(Text("brand.accessibility"))
                Text("SOLCO")
                    .font(.solcoDisplay(.headline, weight: .bold))
                    .tracking(2.5)
                    .foregroundStyle(SolcoPalette.foreground)
                Spacer()
                Text("onboarding.counter \(selectedPage + 1) \(OnboardingPage.all.count)")
                    .font(.solcoBody(.subheadline).monospacedDigit())
                    .foregroundStyle(SolcoPalette.muted)
            }
            .padding(.horizontal, 24)
            .padding(.top, 16)

            TabView(selection: $selectedPage) {
                ForEach(OnboardingPage.all) { page in
                    VStack(alignment: .leading, spacing: 22) {
                        Spacer(minLength: 12)
                        Image(systemName: page.symbol)
                            .font(.system(size: markSize * 0.55, weight: .light))
                            .foregroundStyle(SolcoPalette.brandGradient)
                            .shadow(color: SolcoPalette.lime.opacity(0.35), radius: 24)
                            .frame(maxWidth: .infinity, minHeight: markSize + 36, alignment: .leading)
                        Text(LocalizedStringKey(page.title))
                            .font(.solcoDisplay(.largeTitle, weight: .semibold))
                            .foregroundStyle(SolcoPalette.foreground)
                            .fixedSize(horizontal: false, vertical: true)
                        Text(LocalizedStringKey(page.body))
                            .font(.solcoBody(.body))
                            .lineSpacing(6)
                            .foregroundStyle(SolcoPalette.muted)
                            .fixedSize(horizontal: false, vertical: true)
                        Spacer(minLength: 20)
                    }
                    .frame(maxWidth: 560, alignment: .leading)
                    .padding(.horizontal, 28)
                    .tag(page.id)
                }
            }
            .tabViewStyle(.page(indexDisplayMode: .never))

            HStack(spacing: 8) {
                ForEach(OnboardingPage.all) { page in
                    Capsule()
                        .fill(selectedPage == page.id ? AnyShapeStyle(SolcoPalette.brandGradient) : AnyShapeStyle(SolcoPalette.border))
                        .frame(width: selectedPage == page.id ? 24 : 7, height: 7)
                }
            }
            .padding(.bottom, 22)

            Button(action: advance) {
                Text(selectedPage == OnboardingPage.all.count - 1 ? "onboarding.start" : "common.continue")
                    .font(.solcoDisplay(.headline, weight: .semibold))
                    .frame(maxWidth: .infinity, minHeight: 54)
            }
            .buttonStyle(SolcoPrimaryButtonStyle())
            .padding(.horizontal, 24)
            .padding(.bottom, 24)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .solcoScreenBackground()
    }

    private func advance() {
        if selectedPage == OnboardingPage.all.count - 1 {
            onComplete()
        } else {
            withAnimation(.easeInOut(duration: 0.2)) { selectedPage += 1 }
        }
    }
}

struct SolcoMark: Shape {
    func path(in rect: CGRect) -> Path {
        var path = Path()
        let scaleX = rect.width / 512
        let scaleY = rect.height / 512
        path.move(to: CGPoint(x: 96 * scaleX, y: 272 * scaleY))
        path.addLine(to: CGPoint(x: 160 * scaleX, y: 272 * scaleY))
        path.addLine(to: CGPoint(x: 192 * scaleX, y: 176 * scaleY))
        path.addLine(to: CGPoint(x: 256 * scaleX, y: 368 * scaleY))
        path.addLine(to: CGPoint(x: 304 * scaleX, y: 224 * scaleY))
        path.addLine(to: CGPoint(x: 352 * scaleX, y: 272 * scaleY))
        path.addLine(to: CGPoint(x: 416 * scaleX, y: 272 * scaleY))
        return path.applying(CGAffineTransform(translationX: rect.minX, y: rect.minY))
    }

    func strokeStyle(in rect: CGRect) -> StrokeStyle {
        StrokeStyle(lineWidth: rect.width * 35.2 / 512, lineCap: .round, lineJoin: .round)
    }
}
