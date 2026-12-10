// @polsia:user-owned — lo stile del sito (src/app/brand-theme.css, tema scuro) portato in SwiftUI:
// colori, caratteri (Space Grotesk per i titoli, Inter per il testo), raggi, sfondo «ambientale»
// con la griglia di punti e le luci calde, pulsanti e card. Un solo posto da cambiare se cambia il sito.
import SwiftUI
import UIKit

// MARK: - Colori (tema scuro del sito)

enum SolcoPalette {
    /// --background
    static let background = Color(solcoHex: 0x161310)
    /// --card
    static let surface = Color(solcoHex: 0x201B17)
    /// --popover
    static let popover = Color(solcoHex: 0x261E19)
    /// --secondary
    static let elevated = Color(solcoHex: 0x33251C)
    /// --accent
    static let accent = Color(solcoHex: 0x3D2A20)
    /// --accent-foreground
    static let accentForeground = Color(solcoHex: 0xFFBD90)
    /// --foreground
    static let foreground = Color(solcoHex: 0xF8EDE3)
    /// --muted-foreground
    static let muted = Color(solcoHex: 0xC6B2A2)
    /// --primary (il nome resta per compatibilità con le schermate esistenti)
    static let lime = Color(solcoHex: 0xFFAB75)
    /// Seconda tinta del gradiente del marchio (--grad-brand)
    static let aqua = Color(solcoHex: 0xF3C184)
    /// --border
    static let border = Color(solcoHex: 0x46392F)
    /// --input
    static let input = Color(solcoHex: 0x705A4C)
    /// --primary-foreground
    static let ink = Color(solcoHex: 0x2D1509)
    /// --destructive
    static let destructive = Color(solcoHex: 0xFF7584)
    /// --status-positive
    static let positive = Color(solcoHex: 0x63D5A8)
    /// --ambient-line
    static let ambientLine = Color(solcoHex: 0x80593F)

    /// --grad-brand: linear-gradient(100deg, primary, #f3c184)
    static let brandGradient = LinearGradient(
        colors: [lime, aqua],
        startPoint: UnitPoint(x: 0, y: 0.41),
        endPoint: UnitPoint(x: 1, y: 0.59)
    )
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

// MARK: - Raggi (--radius 0.625rem = 10 px; pulsanti rounded-sm)

enum SolcoRadius {
    /// Card, pannelli, campi grandi.
    static let card: CGFloat = 12
    /// Pulsanti, schede, campi.
    static let control: CGFloat = 8
    /// Copertine piccole, chip.
    static let small: CGFloat = 6
}

// MARK: - Caratteri

/// Pesi disponibili nei file in ios/Solco/Fonts (istanze statiche dei font variabili del sito).
enum SolcoFontWeight {
    case regular, medium, semibold, bold
}

enum SolcoFonts {
    /// Dimensioni di base (Dynamic Type le scala con `relativeTo`).
    static func size(for style: Font.TextStyle) -> CGFloat {
        switch style {
        case .largeTitle: return 34
        case .title: return 28
        case .title2: return 22
        case .title3: return 20
        case .headline: return 17
        case .body: return 17
        case .callout: return 16
        case .subheadline: return 15
        case .footnote: return 13
        case .caption: return 12
        case .caption2: return 11
        @unknown default: return 17
        }
    }

    static func displayName(_ weight: SolcoFontWeight) -> String {
        switch weight {
        case .regular, .medium: return "SpaceGrotesk-Medium"
        case .semibold: return "SpaceGrotesk-SemiBold"
        case .bold: return "SpaceGrotesk-Bold"
        }
    }

    static func bodyName(_ weight: SolcoFontWeight) -> String {
        switch weight {
        case .regular: return "Inter-Regular"
        case .medium: return "Inter-Medium"
        case .semibold: return "Inter-SemiBold"
        case .bold: return "Inter-Bold"
        }
    }

    /// Imposta i caratteri del sito anche nelle barre di sistema (titoli e schede).
    static func applyAppearance() {
        let foreground = UIColor(SolcoPalette.foreground)
        let largeTitle = UIFont(name: displayName(.bold), size: 32) ?? .systemFont(ofSize: 32, weight: .bold)
        let inlineTitle = UIFont(name: displayName(.semibold), size: 17) ?? .systemFont(ofSize: 17, weight: .semibold)

        let navigation = UINavigationBarAppearance()
        navigation.configureWithTransparentBackground()
        navigation.backgroundEffect = UIBlurEffect(style: .systemUltraThinMaterialDark)
        navigation.backgroundColor = UIColor(SolcoPalette.background).withAlphaComponent(0.72)
        navigation.shadowColor = UIColor(SolcoPalette.border).withAlphaComponent(0.6)
        navigation.titleTextAttributes = [
            .font: UIFontMetrics(forTextStyle: .headline).scaledFont(for: inlineTitle),
            .foregroundColor: foreground,
        ]
        navigation.largeTitleTextAttributes = [
            .font: UIFontMetrics(forTextStyle: .largeTitle).scaledFont(for: largeTitle),
            .foregroundColor: foreground,
        ]
        let navigationBar = UINavigationBar.appearance()
        navigationBar.standardAppearance = navigation
        navigationBar.compactAppearance = navigation
        navigationBar.scrollEdgeAppearance = navigation

        let tabFont = UIFont(name: bodyName(.medium), size: 10) ?? .systemFont(ofSize: 10, weight: .medium)
        let tabs = UITabBarAppearance()
        tabs.configureWithTransparentBackground()
        tabs.backgroundEffect = UIBlurEffect(style: .systemUltraThinMaterialDark)
        tabs.backgroundColor = UIColor(SolcoPalette.background).withAlphaComponent(0.78)
        tabs.shadowColor = UIColor(SolcoPalette.border)
        for item in [tabs.stackedLayoutAppearance, tabs.inlineLayoutAppearance, tabs.compactInlineLayoutAppearance] {
            item.normal.iconColor = UIColor(SolcoPalette.muted)
            item.normal.titleTextAttributes = [.font: tabFont, .foregroundColor: UIColor(SolcoPalette.muted)]
            item.selected.iconColor = UIColor(SolcoPalette.lime)
            item.selected.titleTextAttributes = [.font: tabFont, .foregroundColor: UIColor(SolcoPalette.lime)]
        }
        let tabBar = UITabBar.appearance()
        tabBar.standardAppearance = tabs
        tabBar.scrollEdgeAppearance = tabs
    }
}

extension Font {
    /// Titoli editoriali della Home e del player web, con Dynamic Type.
    static func solcoEditorial(size: CGFloat, italic: Bool = false) -> Font {
        .custom(italic ? "InstrumentSerif-Italic" : "InstrumentSerif-Regular", size: size, relativeTo: .largeTitle)
    }


    /// Titoli: Space Grotesk (--font-display), scalato con Dynamic Type.
    static func solcoDisplay(_ style: Font.TextStyle, weight: SolcoFontWeight = .semibold) -> Font {
        .custom(SolcoFonts.displayName(weight), size: SolcoFonts.size(for: style), relativeTo: style)
    }

    /// Testo: Inter (--font-body), scalato con Dynamic Type.
    static func solcoBody(_ style: Font.TextStyle, weight: SolcoFontWeight = .regular) -> Font {
        .custom(SolcoFonts.bodyName(weight), size: SolcoFonts.size(for: style), relativeTo: style)
    }
}

// MARK: - Sfondo ambientale (body del sito: griglia di punti e due luci calde)

struct SolcoAmbientBackground: View {
    var body: some View {
        ZStack {
            SolcoPalette.background
            // radial-gradient(ellipse at 12% 8%, accent 17%) e (ellipse at 92% 32%, primary 9%)
            RadialGradient(
                colors: [SolcoPalette.accentForeground.opacity(0.12), .clear],
                center: UnitPoint(x: 0.12, y: 0.08),
                startRadius: 0,
                endRadius: 420
            )
            RadialGradient(
                colors: [SolcoPalette.lime.opacity(0.08), .clear],
                center: UnitPoint(x: 0.92, y: 0.32),
                startRadius: 0,
                endRadius: 380
            )
            // Griglia di punti da 36 pt, come il sito: ferma mentre il contenuto scorre.
            Canvas { context, size in
                let spacing: CGFloat = 36
                let dot = Path(ellipseIn: CGRect(x: 0, y: 0, width: 1.6, height: 1.6))
                var y: CGFloat = 1
                while y < size.height {
                    var x: CGFloat = 1
                    while x < size.width {
                        context.fill(
                            dot.offsetBy(dx: x, dy: y),
                            with: .color(SolcoPalette.ambientLine.opacity(0.16))
                        )
                        x += spacing
                    }
                    y += spacing
                }
            }
        }
        .ignoresSafeArea()
        .accessibilityHidden(true)
    }
}

extension View {
    /// Sfondo delle schermate: lo stesso del sito.
    func solcoScreenBackground() -> some View {
        background { SolcoAmbientBackground() }
    }

    /// Card del sito: superficie, bordo sottile e ombra morbida (--elevation-2).
    func solcoCard(cornerRadius: CGFloat = SolcoRadius.card, fill: Color = SolcoPalette.surface) -> some View {
        background(fill, in: RoundedRectangle(cornerRadius: cornerRadius, style: .continuous))
            .overlay(
                RoundedRectangle(cornerRadius: cornerRadius, style: .continuous)
                    .strokeBorder(SolcoPalette.border, lineWidth: 1)
            )
            .shadow(color: .black.opacity(0.24), radius: 14, x: 0, y: 8)
    }
}

/// Occhiello sopra i titoli (kicker del sito): maiuscolo, spaziato, colore primario.
struct SolcoKicker: View {
    let text: LocalizedStringKey

    init(_ text: LocalizedStringKey) {
        self.text = text
    }

    var body: some View {
        Text(text)
            .font(.solcoBody(.caption, weight: .semibold))
            .textCase(.uppercase)
            .tracking(1.6)
            .foregroundStyle(SolcoPalette.lime)
    }
}

// MARK: - Pulsanti (Button del sito: primario pieno, contorno con alone)

struct SolcoPrimaryButtonStyle: ButtonStyle {
    @Environment(\.isEnabled) private var isEnabled

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.solcoBody(.subheadline, weight: .semibold))
            .textCase(.uppercase)
            .tracking(1.2)
            .foregroundStyle(SolcoPalette.ink)
            .background(SolcoPalette.brandGradient, in: RoundedRectangle(cornerRadius: SolcoRadius.control, style: .continuous))
            .shadow(color: SolcoPalette.lime.opacity(configuration.isPressed ? 0.1 : 0.22), radius: 18, x: 0, y: 6)
            .opacity(isEnabled ? (configuration.isPressed ? 0.86 : 1) : 0.5)
            .scaleEffect(configuration.isPressed ? 0.98 : 1)
            .animation(.easeOut(duration: 0.15), value: configuration.isPressed)
    }
}

struct SolcoSecondaryButtonStyle: ButtonStyle {
    @Environment(\.isEnabled) private var isEnabled

    func makeBody(configuration: Configuration) -> some View {
        let shape = RoundedRectangle(cornerRadius: SolcoRadius.control, style: .continuous)
        return configuration.label
            .font(.solcoBody(.subheadline, weight: .semibold))
            .foregroundStyle(configuration.isPressed ? SolcoPalette.lime : SolcoPalette.foreground)
            .background(
                configuration.isPressed ? SolcoPalette.lime.opacity(0.1) : SolcoPalette.background.opacity(0.6),
                in: shape
            )
            .overlay(shape.strokeBorder(configuration.isPressed ? SolcoPalette.lime : SolcoPalette.input, lineWidth: 1))
            .shadow(color: SolcoPalette.lime.opacity(configuration.isPressed ? 0.3 : 0), radius: 12)
            .opacity(isEnabled ? 1 : 0.5)
            .animation(.easeOut(duration: 0.15), value: configuration.isPressed)
    }
}
