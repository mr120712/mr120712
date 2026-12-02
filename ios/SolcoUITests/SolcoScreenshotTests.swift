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

    func testPodcastSkipUpdatesElapsedTimeAndClampsAtZero() {
        let app = XCUIApplication()
        app.launchArguments = ["-solco.onboarding.completed", "YES", "--solco-fixture-podcast"]
        app.launch()

        let forward = app.buttons["solco.player.forward15"].firstMatch
        let back = app.buttons["solco.player.back15"].firstMatch
        let elapsed = app.staticTexts["solco.player.elapsed"].firstMatch
        guard forward.waitForExistence(timeout: 10), back.exists, elapsed.exists else {
            return XCTFail("Podcast controls not visible")
        }

        func expectTime(_ label: String) {
            let wait = XCTNSPredicateExpectation(predicate: NSPredicate(format: "label == %@", label), object: elapsed)
            XCTAssertEqual(XCTWaiter.wait(for: [wait], timeout: 5), .completed, "Expected elapsed time \(label)")
        }

        expectTime("0:00")
        forward.tap()
        expectTime("0:15")
        back.tap()
        expectTime("0:00")
        back.tap()
        expectTime("0:00")
    }

    func testLiveRadioDoesNotExposeSeeking() {
        let app = XCUIApplication()
        app.launchArguments = ["-solco.onboarding.completed", "YES", "--solco-fixture-radio"]
        app.launch()

        XCTAssertTrue(app.descendants(matching: .any)["solco.player.live"].firstMatch.waitForExistence(timeout: 10))
        XCTAssertFalse(app.sliders["solco.player.progress"].firstMatch.exists)
        XCTAssertFalse(app.buttons["solco.player.forward15"].firstMatch.exists)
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

        let names = ["01-home", "02-search", "03-radio", "04-podcasts", "05-library"]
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
        // Profilo (icona in alto a destra) e Premium.
        let profile = app.navigationBars.buttons["Profilo"].firstMatch
        if profile.waitForExistence(timeout: 5) {
            profile.tap()
            Thread.sleep(forTimeInterval: 2)
            snapshot("06-profile")
            let premium = app.buttons.containing(NSPredicate(format: "label CONTAINS 'Premium'")).firstMatch
            if premium.waitForExistence(timeout: 5) {
                premium.tap()
                Thread.sleep(forTimeInterval: 3)
                snapshot("07-premium")
            }
        }
    }
}
