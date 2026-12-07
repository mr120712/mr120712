// @polsia:user-owned
import SwiftUI

@main
struct SolcoApp: App {
    init() {
        // Barre di navigazione e delle schede con i caratteri e i colori del sito (SolcoTheme.swift).
        SolcoFonts.applyAppearance()
    }

    var body: some Scene {
        WindowGroup {
            ContentView()
                .preferredColorScheme(.dark)
                .tint(SolcoPalette.lime)
                .font(.solcoBody(.body))
        }
    }
}
