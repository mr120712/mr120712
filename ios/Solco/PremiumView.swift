// @polsia:user-owned — Piani e Premium nell'app, con gli acquisti in-app di Apple (StoreKit 2).
//
// Flusso (lo stesso dell'app Flutter, verificato dal server del sito):
//   1. GET /api/solco-pro/iap/products → prodotti abilitati e `accountToken` (UUID legato all'account);
//   2. acquisto con `appAccountToken` = accountToken: il server rifiuta una transazione di un altro
//      account (account_mismatch);
//   3. POST /api/solco-pro/iap/verify {platform:"apple", productId, token: transaction.id} → il server
//      chiede la transazione all'App Store Server API e attiva Premium; poi `transaction.finish()`.
// Le transazioni arrivate fuori dall'app (rinnovi, Ripristina, acquisti in attesa) passano da
// `Transaction.updates` e vengono verificate allo stesso modo. Gli abbonamenti fatti sul sito restano
// validi e si vedono qui (GET /api/account/premium); dall'app si comprano solo con Apple.
import StoreKit
import SwiftUI

@MainActor
final class PremiumStore: ObservableObject {
    static let shared = PremiumStore()

    @Published private(set) var status: PremiumStatus?
    @Published private(set) var access: MusicAccess?
    @Published private(set) var catalog: IapProductsResponse?
    @Published private(set) var products: [Product] = []
    @Published private(set) var busy = false
    @Published var message: String?
    @Published private(set) var signedIn = true

    private var updatesTask: Task<Void, Never>?

    private init() {
        // Ascolta subito le transazioni (rinnovi, acquisti approvati più tardi, Ripristina).
        updatesTask = Task { [weak self] in
            for await update in StoreKit.Transaction.updates {
                await self?.handle(update, showResult: false)
            }
        }
    }

    var isPremium: Bool { status?.premium ?? access?.premium ?? false }

    func refresh() async {
        async let premium = try? APIClient.shared.get(PremiumStatus.self, path: "/api/account/premium")
        async let musicAccess = try? APIClient.shared.get(MusicAccess.self, path: "/api/music/access")
        let (loadedStatus, loadedAccess) = await (premium, musicAccess)
        status = loadedStatus
        access = loadedAccess
        signedIn = loadedAccess?.signedIn ?? (loadedStatus != nil)
        guard signedIn else {
            catalog = nil
            products = []
            return
        }
        do {
            let loaded = try await APIClient.shared.get(IapProductsResponse.self, path: "/api/solco-pro/iap/products")
            catalog = loaded
            if loaded.available, loaded.platforms.apple {
                let ids = loaded.products.map(\.productId)
                products = try await Product.products(for: ids).sorted { $0.price < $1.price }
            } else {
                products = []
            }
        } catch {
            products = []
        }
    }

    func buy(_ product: Product) async {
        guard let token = catalog?.accountToken, let accountToken = UUID(uuidString: token) else {
            message = "Accedi con il tuo account Solco prima di abbonarti."
            return
        }
        busy = true
        defer { busy = false }
        do {
            let result = try await product.purchase(options: [.appAccountToken(accountToken)])
            switch result {
            case .success(let verification):
                await handle(verification, showResult: true)
            case .pending:
                message = "Acquisto in attesa di approvazione. Premium si attiva appena Apple lo conferma."
            case .userCancelled:
                break
            @unknown default:
                break
            }
        } catch {
            message = "L’acquisto non è riuscito. Riprova."
        }
    }

    func restore() async {
        busy = true
        defer { busy = false }
        do {
            try await AppStore.sync()
        } catch {
            message = "Non è stato possibile contattare l’App Store."
            return
        }
        var found = false
        for await entitlement in StoreKit.Transaction.currentEntitlements {
            found = true
            await handle(entitlement, showResult: true)
        }
        if !found { message = "Nessun abbonamento da ripristinare su questo Apple ID." }
    }

    private func handle(_ verification: VerificationResult<StoreKit.Transaction>, showResult: Bool) async {
        guard case .verified(let transaction) = verification else {
            if showResult { message = "Apple non ha confermato l’acquisto." }
            return
        }
        let (status, data) = (try? await APIClient.shared.sendReadingErrors(
            method: "POST",
            path: "/api/solco-pro/iap/verify",
            json: ["platform": "apple", "productId": transaction.productID, "token": String(transaction.id)]
        )) ?? (0, Data())
        let response = try? APIClient.shared.decodeBody(IapVerifyResponse.self, from: data)
        if response?.ok == true {
            // Registrato sul server: la transazione si può chiudere.
            await transaction.finish()
            if showResult {
                message = response?.active == true ? "Premium è attivo. Buon ascolto!" : "Abbonamento registrato."
            }
            await refresh()
            return
        }
        if response?.reason == "account_mismatch" || response?.reason == "unknown_product" {
            // Definitivo: non riprovare all'infinito la stessa transazione.
            await transaction.finish()
        }
        guard showResult else { return }
        switch response?.reason {
        case "account_mismatch":
            message = "Questo abbonamento Apple è collegato a un altro account Solco."
        case "sandbox_not_allowed":
            message = "Acquisto di prova non accettato in produzione."
        case "not_configured":
            message = "Gli abbonamenti in-app non sono ancora attivi. Riprova più tardi."
        default:
            message = status == 401
                ? "Accedi con il tuo account Solco e premi Ripristina."
                : "Verifica dell’acquisto non riuscita: premi Ripristina tra poco."
        }
    }
}

struct PremiumView: View {
    @StateObject private var store = PremiumStore.shared

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 22) {
                VStack(alignment: .leading, spacing: 8) {
                    SolcoKicker("Piani")
                    (Text("Ascolta ")
                        .foregroundStyle(SolcoPalette.foreground)
                     + Text("senza limiti.")
                        .foregroundStyle(SolcoPalette.brandGradient))
                        .font(.solcoDisplay(.largeTitle, weight: .bold))
                        .tracking(-0.6)
                    Text("Nessuna pubblicità in nessun piano. Disdici quando vuoi.")
                        .font(.solcoBody(.subheadline))
                        .foregroundStyle(SolcoPalette.muted)
                }

                if store.isPremium {
                    activeCard
                }

                planCard(
                    name: "Free",
                    price: "0 €",
                    features: freeFeatures,
                    highlighted: false
                )
                planCard(
                    name: "Premium",
                    price: premiumPriceLine,
                    features: [
                        "Ascolti illimitati di brani e podcast, anche a schermo bloccato",
                        "Brani in evidenza senza limiti",
                        "Cerca con l’AI e Organizza con l’AI",
                        "Radio e video YouTube, come con Free",
                    ],
                    highlighted: true
                )

                if !store.isPremium {
                    purchaseSection
                }

                if let message = store.message {
                    Text(message)
                        .font(.solcoBody(.footnote, weight: .medium))
                        .foregroundStyle(SolcoPalette.aqua)
                        .fixedSize(horizontal: false, vertical: true)
                }

                legal
            }
            .frame(maxWidth: 640, alignment: .leading)
            .padding(.horizontal, 20)
            .padding(.vertical, 16)
            .frame(maxWidth: .infinity, alignment: .top)
        }
        .scrollIndicators(.hidden)
        .solcoScreenBackground()
        .navigationTitle("Premium")
        .navigationBarTitleDisplayMode(.inline)
        .task { await store.refresh() }
    }

    private var freeFeatures: [String] {
        let plays = store.access?.playsLimit ?? 10
        let featured = store.access?.featuredPlaysLimit ?? 5
        return [
            "\(plays) ascolti al mese di brani e podcast",
            "\(featured) avvii al mese dei brani in evidenza",
            "Radio dal vivo e video YouTube senza limiti",
        ]
    }

    private var premiumPriceLine: String {
        let prices = store.products.map { product in
            let period = product.subscription?.subscriptionPeriod.unit == .year ? "anno" : "mese"
            return "\(product.displayPrice)/\(period)"
        }
        return prices.isEmpty ? "4,99 €/mese · 49,99 €/anno" : prices.joined(separator: " · ")
    }

    private var activeCard: some View {
        HStack(spacing: 12) {
            Image(systemName: "checkmark.seal.fill")
                .font(.system(size: 26))
                .foregroundStyle(SolcoPalette.brandGradient)
            VStack(alignment: .leading, spacing: 3) {
                Text("Premium è attivo")
                    .font(.solcoDisplay(.headline))
                    .foregroundStyle(SolcoPalette.foreground)
                Text(sourceLabel)
                    .font(.solcoBody(.caption))
                    .foregroundStyle(SolcoPalette.muted)
            }
            Spacer()
        }
        .padding(16)
        .solcoCard()
    }

    private var sourceLabel: String {
        switch store.status?.source {
        case "inApp": "Abbonamento App Store: gestiscilo da Impostazioni › Apple ID › Abbonamenti."
        case "subscription": "Abbonamento attivato su solcomusic.online."
        case "rewards": "Giorni Premium ricevuti con i premi."
        default: "Il tuo account ha accesso Premium."
        }
    }

    private func planCard(name: String, price: String, features: [String], highlighted: Bool) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack(alignment: .firstTextBaseline) {
                Text(name)
                    .font(.solcoDisplay(.title2, weight: .bold))
                    .foregroundStyle(SolcoPalette.foreground)
                if highlighted {
                    Text("CONSIGLIATO")
                        .font(.solcoBody(.caption2, weight: .bold))
                        .tracking(1.2)
                        .foregroundStyle(SolcoPalette.ink)
                        .padding(.horizontal, 8)
                        .padding(.vertical, 4)
                        .background(SolcoPalette.brandGradient, in: Capsule())
                }
                Spacer()
            }
            Text(price)
                .font(.solcoBody(.subheadline, weight: .semibold))
                .foregroundStyle(highlighted ? SolcoPalette.lime : SolcoPalette.muted)
            VStack(alignment: .leading, spacing: 8) {
                ForEach(features, id: \.self) { feature in
                    HStack(alignment: .firstTextBaseline, spacing: 8) {
                        Image(systemName: "checkmark")
                            .font(.system(size: 12, weight: .bold))
                            .foregroundStyle(SolcoPalette.lime)
                        Text(feature)
                            .font(.solcoBody(.subheadline))
                            .foregroundStyle(SolcoPalette.foreground)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                }
            }
        }
        .padding(18)
        .solcoCard()
        .overlay(
            RoundedRectangle(cornerRadius: SolcoRadius.card, style: .continuous)
                .strokeBorder(highlighted ? AnyShapeStyle(SolcoPalette.brandGradient) : AnyShapeStyle(Color.clear), lineWidth: 1.5)
        )
    }

    @ViewBuilder
    private var purchaseSection: some View {
        if !store.signedIn {
            SolcoEmptyState(
                title: "Accedi per abbonarti",
                message: "Premium si collega al tuo account Solco: accedi dal Profilo, poi torna qui."
            )
        } else if store.products.isEmpty {
            SolcoEmptyState(
                title: "Abbonamenti in-app non ancora disponibili",
                message: "Stiamo attivando gli abbonamenti con Apple. Se ti sei già abbonato, premi Ripristina."
            )
            restoreButton
        } else {
            VStack(spacing: 10) {
                ForEach(store.products, id: \.id) { product in
                    Button {
                        Task { await store.buy(product) }
                    } label: {
                        VStack(spacing: 2) {
                            Text(product.displayName.isEmpty ? "Premium" : product.displayName)
                            Text(product.displayPrice)
                                .font(.solcoBody(.caption, weight: .medium))
                                .textCase(nil)
                        }
                        .frame(maxWidth: .infinity, minHeight: 54)
                    }
                    .buttonStyle(SolcoPrimaryButtonStyle())
                    .disabled(store.busy)
                }
                restoreButton
            }
        }
    }

    private var restoreButton: some View {
        Button {
            Task { await store.restore() }
        } label: {
            Text("Ripristina acquisti")
                .frame(maxWidth: .infinity, minHeight: 46)
        }
        .buttonStyle(SolcoSecondaryButtonStyle())
        .disabled(store.busy)
    }

    private var legal: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text("L’abbonamento si rinnova automaticamente alla fine di ogni periodo, salvo disdetta almeno 24 ore prima. Il pagamento è addebitato sull’Apple ID; gestisci o disdici l’abbonamento da Impostazioni › Apple ID › Abbonamenti.")
                .font(.solcoBody(.caption))
                .foregroundStyle(SolcoPalette.muted)
                .fixedSize(horizontal: false, vertical: true)
            HStack(spacing: 16) {
                Link("Termini", destination: URL(string: "https://www.solcomusic.online/terms")!)
                Link("Privacy", destination: URL(string: "https://www.solcomusic.online/privacy")!)
            }
            .font(.solcoBody(.caption, weight: .semibold))
            .foregroundStyle(SolcoPalette.lime)
        }
    }
}
