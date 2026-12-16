import 'package:flutter/material.dart';

/// Seed-color-based Material 3 theme, plus a type scale sized for long
/// reading/writing sessions (larger body text, slightly looser line
/// height than Material defaults, which are tuned for UI chrome, not
/// paragraphs of prose). Swap [seed] per-app to reuse this file
/// elsewhere — nothing below is HyPen-specific except the name and
/// the writing-focused type scale.
class HypenTheme {
  static const seed = Color(0xFF3A5A40); // inkwell green, matches the logo

  static const _editorBody = TextStyle(fontSize: 17, height: 1.5, letterSpacing: 0.1);

  static ThemeData light() => _base(ColorScheme.fromSeed(seedColor: seed));

  static ThemeData dark() => _base(
        ColorScheme.fromSeed(seedColor: seed, brightness: Brightness.dark),
      );

  static ThemeData _base(ColorScheme scheme) => ThemeData(
        useMaterial3: true,
        colorScheme: scheme,
        brightness: scheme.brightness,
        visualDensity: VisualDensity.comfortable,
        textTheme: const TextTheme(bodyLarge: _editorBody),
        appBarTheme: AppBarTheme(
          backgroundColor: scheme.surface,
          foregroundColor: scheme.onSurface,
          elevation: 0,
          scrolledUnderElevation: 1,
        ),
        floatingActionButtonTheme: FloatingActionButtonThemeData(
          backgroundColor: scheme.tertiaryContainer,
          foregroundColor: scheme.onTertiaryContainer,
        ),
        chipTheme: ChipThemeData(
          backgroundColor: scheme.secondaryContainer,
          labelStyle: TextStyle(color: scheme.onSecondaryContainer, fontSize: 12),
        ),
      );
}
