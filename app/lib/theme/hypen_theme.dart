import 'package:flutter/material.dart';

/// Seed-color-based Material 3 theme. Swap [seed] per-app to reuse this
/// file elsewhere — nothing below is HyPen-specific except the name.
class HypenTheme {
  static const seed = Color(0xFF3A5A40); // inkwell green, matches the logo

  static ThemeData light() => ThemeData(
        useMaterial3: true,
        colorScheme: ColorScheme.fromSeed(seedColor: seed),
        brightness: Brightness.light,
      );

  static ThemeData dark() => ThemeData(
        useMaterial3: true,
        colorScheme: ColorScheme.fromSeed(
          seedColor: seed,
          brightness: Brightness.dark,
        ),
        brightness: Brightness.dark,
      );
}
