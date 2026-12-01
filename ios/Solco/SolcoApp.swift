// @polsia:user-owned
import SwiftUI

@main
struct SolcoApp: App {
    var body: some Scene {
        WindowGroup {
            ContentView()
                .preferredColorScheme(.dark)
                .tint(SolcoPalette.lime)
        }
    }
}

enum SolcoPalette {
    static let background = Color(solcoHex: 0x161310)
    static let surface = Color(solcoHex: 0x201B17)
    static let elevated = Color(solcoHex: 0x33251C)
    static let foreground = Color(solcoHex: 0xF8EDE3)
    static let muted = Color(solcoHex: 0xC6B2A2)
    static let lime = Color(solcoHex: 0xFFAB75)
    static let aqua = Color(solcoHex: 0xF3C184)
    static let border = Color(solcoHex: 0x46392F)
    static let ink = Color(solcoHex: 0x2D1509)
}

extension Color {
    init(solcoHex hex: UInt32) {
        self.init(
            .sRGB,
            red: Double((hex >> 16) & 0xFF) / 255,
            green: Double((hex >> 8) & 0xFF) / 255,
            blue: Double(hex & 0xFF) / 255,
            opacity: 1
        )
    }
}
