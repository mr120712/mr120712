import 'package:material_ui/material_ui.dart';

/// Palette Solco: vinile scuro, superfici calde e accenti rame.
const Color kSolcoNavy = Color(0xFF161310);
const Color kSolcoNavyCard = Color(0xFF201B17);
const Color kSolcoLime = Color(0xFFFFAB75);
const Color kSolcoChristmasRed = Color(0xFFFF7584);
const Color kSolcoGold = Color(0xFFF8C269);

const LinearGradient kSolcoGradient = LinearGradient(
  begin: Alignment.centerLeft,
  end: Alignment.centerRight,
  colors: [kSolcoLime, Color(0xFFF3C184)],
);

const Color _fg = Color(0xFFF8EDE3);
const Color _onAccent = Color(0xFF2D1509);
const Color _border = Color(0xFF46392F);
const Color _muted = Color(0xFFC6B2A2);

ThemeData solcoTheme() {
  final base = ThemeData.dark(useMaterial3: true);
  return base.copyWith(
    scaffoldBackgroundColor: kSolcoNavy,
    colorScheme: base.colorScheme.copyWith(
      primary: kSolcoLime,
      onPrimary: _onAccent,
      secondary: kSolcoLime,
      onSecondary: _onAccent,
      surface: kSolcoNavyCard,
      onSurface: _fg,
      onSurfaceVariant: _muted,
      surfaceContainerHighest: const Color(0xFF33251C),
      error: kSolcoChristmasRed,
      outline: _border,
    ),
    appBarTheme: const AppBarTheme(
      backgroundColor: kSolcoNavy,
      foregroundColor: _fg,
      elevation: 0,
      centerTitle: false,
    ),
    cardColor: kSolcoNavyCard,
    dividerColor: _border,
    filledButtonTheme: FilledButtonThemeData(
      style: FilledButton.styleFrom(
        backgroundColor: kSolcoLime,
        foregroundColor: _onAccent,
        minimumSize: const Size.fromHeight(48),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
      ),
    ),
    inputDecorationTheme: InputDecorationTheme(
      filled: true,
      fillColor: kSolcoNavyCard,
      border: OutlineInputBorder(
        borderRadius: BorderRadius.circular(10),
        borderSide: const BorderSide(color: _border),
      ),
      enabledBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(10),
        borderSide: const BorderSide(color: _border),
      ),
      focusedBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(10),
        borderSide: const BorderSide(color: kSolcoLime, width: 1.5),
      ),
    ),
    navigationBarTheme: NavigationBarThemeData(
      backgroundColor: kSolcoNavyCard,
      elevation: 0,
      indicatorColor: kSolcoLime.withValues(alpha: 0.20),
      labelTextStyle: WidgetStateProperty.all(
        const TextStyle(fontSize: 12, color: _muted),
      ),
    ),
  );
}
