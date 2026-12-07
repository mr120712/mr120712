# Font dell'app iOS

Gli stessi caratteri del sito (`public/fonts/`, `src/app/brand-theme.css`):

- **Space Grotesk** (titoli): Medium, SemiBold, Bold. Copyright 2020 The Space Grotesk Project Authors
  (https://github.com/floriankarsten/space-grotesk).
- **Inter** (testo): Regular, Medium, SemiBold, Bold. Copyright 2016 The Inter Project Authors
  (https://github.com/rsms/inter).

Entrambi sono distribuiti con la SIL Open Font License, Version 1.1 (https://openfontlicense.org).
I file `.ttf` sono istanze statiche ricavate con fontTools dai `.woff2` latin del sito (variabili),
con nomi PostScript espliciti (`SpaceGrotesk-Bold`, `Inter-Regular`, …) usati da `SolcoTheme.swift`
e dichiarati in `Info.plist` (`UIAppFonts`). Copyright e licenza restano nella tabella `name`.
