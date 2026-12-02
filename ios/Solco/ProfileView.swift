// @polsia:user-owned — Profilo: account, Premium, community, messaggi, guida e eliminazione
// dell'account (DELETE /api/account, come la pagina /delete-account del sito; richiesta anche da Apple).
import SwiftUI

struct ProfileView: View {
    @StateObject private var store = PremiumStore.shared

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                VStack(alignment: .leading, spacing: 6) {
                    SolcoKicker("Il tuo Solco")
                    Text("Profilo")
                        .font(.solcoDisplay(.largeTitle, weight: .bold))
                        .foregroundStyle(SolcoPalette.foreground)
                }
                .padding(.bottom, 6)

                profileLink("Account", detail: "Accedi, registrati o esci", symbol: "person.crop.circle") {
                    AccountView()
                }
                profileLink(
                    store.isPremium ? "Premium attivo" : "Passa a Premium",
                    detail: store.isPremium ? "Gestisci il tuo piano" : "Ascolti senza limiti",
                    symbol: "sparkles",
                    highlighted: !store.isPremium
                ) {
                    PremiumView()
                }
                profileLink("Premi e inviti", detail: "Giorni di Premium gratis", symbol: "gift") {
                    RewardsView()
                }
                profileLink("Statistiche", detail: "I tuoi ascolti in numeri", symbol: "chart.bar") {
                    StatsView()
                }
                profileLink("Scaricati", detail: "Brani ed episodi offline", symbol: "arrow.down.circle") {
                    OfflineView()
                }
                profileLink("Community", detail: "Artisti e ascoltatori", symbol: "person.2") {
                    CommunityView()
                }
                profileLink("Messaggi", detail: "Le tue conversazioni", symbol: "bubble.left.and.bubble.right") {
                    MessagesInboxView()
                }

                SolcoSectionHeader(title: "Aiuto")
                    .padding(.top, 10)
                externalLink("Guida", url: "https://www.solcomusic.online/guida", symbol: "book")
                externalLink("Privacy", url: "https://www.solcomusic.online/privacy", symbol: "hand.raised")
                externalLink("Termini", url: "https://www.solcomusic.online/terms", symbol: "doc.text")

                profileLink("Elimina account", detail: "Cancella definitivamente i tuoi dati", symbol: "trash", destructive: true) {
                    DeleteAccountView()
                }
                .padding(.top, 10)
            }
            .frame(maxWidth: 640, alignment: .leading)
            .padding(.horizontal, 20)
            .padding(.vertical, 16)
            .frame(maxWidth: .infinity, alignment: .top)
        }
        .scrollIndicators(.hidden)
        .solcoScreenBackground()
        .navigationTitle("Profilo")
        .navigationBarTitleDisplayMode(.inline)
        .task { await store.refresh() }
    }

    private func profileLink<Destination: View>(
        _ title: String,
        detail: String,
        symbol: String,
        highlighted: Bool = false,
        destructive: Bool = false,
        @ViewBuilder destination: @escaping () -> Destination
    ) -> some View {
        NavigationLink {
            destination()
        } label: {
            HStack(spacing: 14) {
                Image(systemName: symbol)
                    .font(.system(size: 18, weight: .semibold))
                    .foregroundStyle(highlighted ? SolcoPalette.ink : destructive ? SolcoPalette.destructive : SolcoPalette.lime)
                    .frame(width: 42, height: 42)
                    .background {
                        RoundedRectangle(cornerRadius: SolcoRadius.control, style: .continuous)
                            .fill(highlighted ? AnyShapeStyle(SolcoPalette.brandGradient) : AnyShapeStyle(SolcoPalette.accent))
                    }
                VStack(alignment: .leading, spacing: 2) {
                    Text(title)
                        .font(.solcoDisplay(.headline))
                        .foregroundStyle(destructive ? SolcoPalette.destructive : SolcoPalette.foreground)
                    Text(detail)
                        .font(.solcoBody(.caption))
                        .foregroundStyle(SolcoPalette.muted)
                }
                Spacer()
                Image(systemName: "chevron.right")
                    .foregroundStyle(SolcoPalette.muted)
                    .accessibilityHidden(true)
            }
            .padding(12)
            .solcoCard()
        }
        .buttonStyle(.plain)
    }

    private func externalLink(_ title: String, url: String, symbol: String) -> some View {
        Link(destination: URL(string: url)!) {
            HStack(spacing: 14) {
                Image(systemName: symbol)
                    .foregroundStyle(SolcoPalette.lime)
                    .frame(width: 42, height: 42)
                    .background(SolcoPalette.accent, in: RoundedRectangle(cornerRadius: SolcoRadius.control, style: .continuous))
                Text(title)
                    .font(.solcoBody(.subheadline, weight: .semibold))
                    .foregroundStyle(SolcoPalette.foreground)
                Spacer()
                Image(systemName: "arrow.up.right").foregroundStyle(SolcoPalette.muted)
            }
            .padding(12)
            .solcoCard()
        }
    }
}

struct DeleteAccountView: View {
    @EnvironmentObject private var audio: AudiusMusicPlayer
    @Environment(\.dismiss) private var dismiss
    @State private var confirmation = ""
    @State private var busy = false
    @State private var message: String?

    private let phrase = "ELIMINA ACCOUNT"

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                Text("Elimina account")
                    .font(.solcoDisplay(.title, weight: .bold))
                    .foregroundStyle(SolcoPalette.foreground)
                Text("Cancella definitivamente il tuo account Solco: profilo, Libreria, playlist, messaggi e cronologia. Non si può annullare. Un abbonamento App Store va disdetto anche da Impostazioni › Apple ID › Abbonamenti.")
                    .font(.solcoBody(.subheadline))
                    .foregroundStyle(SolcoPalette.muted)
                    .fixedSize(horizontal: false, vertical: true)
                Text("Per confermare scrivi \(phrase)")
                    .font(.solcoBody(.footnote, weight: .semibold))
                    .foregroundStyle(SolcoPalette.foreground)
                TextField(phrase, text: $confirmation)
                    .textInputAutocapitalization(.characters)
                    .autocorrectionDisabled()
                    .padding(.horizontal, 14)
                    .frame(minHeight: 50)
                    .solcoCard()
                Button(role: .destructive) {
                    Task { await deleteAccount() }
                } label: {
                    Text(busy ? "Eliminazione…" : "Elimina definitivamente")
                        .font(.solcoBody(.subheadline, weight: .semibold))
                        .foregroundStyle(.white)
                        .frame(maxWidth: .infinity, minHeight: 50)
                        .background(SolcoPalette.destructive.opacity(confirmation == phrase ? 1 : 0.4), in: RoundedRectangle(cornerRadius: SolcoRadius.control))
                }
                .buttonStyle(.plain)
                .disabled(confirmation != phrase || busy)
                if let message {
                    Text(message).font(.solcoBody(.footnote)).foregroundStyle(SolcoPalette.aqua)
                }
            }
            .frame(maxWidth: 560, alignment: .leading)
            .padding(20)
            .frame(maxWidth: .infinity, alignment: .top)
        }
        .solcoScreenBackground()
        .navigationTitle("Elimina account")
        .navigationBarTitleDisplayMode(.inline)
    }

    private func deleteAccount() async {
        busy = true
        defer { busy = false }
        do {
            try await APIClient.shared.sendRaw(method: "DELETE", path: "/api/account", json: ["confirmation": phrase])
            audio.stop()
            HTTPCookieStorage.shared.cookies?.forEach(HTTPCookieStorage.shared.deleteCookie)
            message = "Account eliminato."
            await PremiumStore.shared.refresh()
            dismiss()
        } catch SolcoAPIError.unauthorized {
            message = "Accedi prima di eliminare l’account."
        } catch {
            message = "Non è stato possibile eliminare l’account. Riprova o scrivi a solcomusic@polsia.app."
        }
    }
}
