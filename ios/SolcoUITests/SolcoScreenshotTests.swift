// @polsia:user-owned — UI test di sola cattura schermate (nessuna asserzione di prodotto).
// Avvia l'app sul simulatore e salva uno screenshot dell'onboarding e di ogni tab, come allegati
// XCTAttachment che il workflow esporta in PNG (vedi ios/build.sh modalità `screenshots-tabs`).
//
// L'onboarding si salta passando la chiave di AppStorage dal dominio argomenti di UserDefaults
// (`-chiave valore`): nessuna modifica all'app. I tab si toccano per indice (robusto: non dipende
// dalle etichette localizzate). Ordine dei tab = SolcoSection.allCases.
import XCTest

final class SolcoScreenshotTests: XCTestCase {
    override func setUpWithError() throws {
        continueAfterFailure = true
    }

    private func snapshot(_ name: String) {
        let shot = XCUIScreen.main.screenshot()
        let attachment = XCTAttachment(screenshot: shot)
        attachment.name = name
        attachment.lifetime = .keepAlways
        add(attachment)
    }

    func testCaptureScreens() {
        // 1) Onboarding: primo avvio, senza saltare nulla.
        let app = XCUIApplication()
        app.launch()
        Thread.sleep(forTimeInterval: 3)
        snapshot("00-onboarding")
        app.terminate()

        // 2) App principale: salta l'onboarding (AppStorage via NSArgumentDomain) e gira tra i tab.
        app.launchArguments = ["-solco.onboarding.completed", "YES"]
        app.launch()
        Thread.sleep(forTimeInterval: 3)

        let names = ["01-discover", "02-community", "03-messages", "04-player", "05-account"]
        let tabBar = app.tabBars.firstMatch
        if tabBar.waitForExistence(timeout: 20) {
            let count = tabBar.buttons.count
            for index in 0..<count {
                let button = tabBar.buttons.element(boundBy: index)
                if button.exists {
                    button.tap()
                }
                Thread.sleep(forTimeInterval: 2)
                snapshot(index < names.count ? names[index] : "tab-\(index)")
            }
        } else {
            // iPad (NavigationSplitView): nessuna tab bar. Cattura comunque la schermata corrente.
            snapshot("01-main")
        }
    }
}
