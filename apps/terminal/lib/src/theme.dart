import 'package:flutter/material.dart';

/// Adapter One tokens shared with the Manager design system.
class Brand {
  static const ink = Color(0xFF172826);
  static const secondaryText = Color(0xFF596963);
  static const muted = Color(0xFF5F6F6A);
  static const brandPrimary = Color(0xFF176C53);
  static const brandHover = Color(0xFF115A45);
  static const brandNavigation = Color(0xFF142F29);
  static const brandDeep = Color(0xFF112E29);
  static const brandAccent = Color(0xFFB8E377);
  static const canvas = Color(0xFFF4F6F2);
  static const surface = Color(0xFFFFFFFF);
  static const border = Color(0xFFE2E8E1);
  static const positiveBg = Color(0xFFE4F3E5);
  static const positiveInk = Color(0xFF216E47);
  static const cautionBg = Color(0xFFFFF2D8);
  static const cautionInk = Color(0xFF946323);
  static const dangerBg = Color(0xFFFFF0ED);
  static const danger = Color(0xFFA9433B);
  // Temporary aliases for widgets being migrated incrementally.
  static const forest900 = brandDeep;
  static const forest800 = brandNavigation;
  static const forest700 = brandPrimary;
  static const forest100 = positiveBg;
  static const cream50 = surface;
  static const cream100 = canvas;
  static const cream200 = border;
  static const amber500 = brandAccent;
  static const amber100 = cautionBg;
  static const ink900 = ink;
  static const ink600 = secondaryText;
}

ThemeData buildTheme() {
  final scheme = ColorScheme.fromSeed(
    seedColor: Brand.brandPrimary,
    primary: Brand.brandPrimary,
    onPrimary: Brand.surface,
    secondary: Brand.brandAccent,
    onSecondary: Brand.brandDeep,
    surface: Brand.surface,
    onSurface: Brand.ink,
    error: Brand.danger,
  );
  return ThemeData(
    useMaterial3: true,
    colorScheme: scheme,
    scaffoldBackgroundColor: Brand.canvas,
    fontFamily: 'Segoe UI',
    textTheme: const TextTheme(
      displaySmall: TextStyle(fontWeight: FontWeight.w700, letterSpacing: -0.5, color: Brand.ink900),
      headlineSmall: TextStyle(fontWeight: FontWeight.w700, color: Brand.ink900),
      titleLarge: TextStyle(fontWeight: FontWeight.w600, color: Brand.ink900),
      titleMedium: TextStyle(fontWeight: FontWeight.w600, color: Brand.ink900),
    ),
    filledButtonTheme: FilledButtonThemeData(
      style: FilledButton.styleFrom(
        backgroundColor: Brand.forest800,
        foregroundColor: Brand.cream50,
        minimumSize: const Size(64, 56),
        textStyle: const TextStyle(fontSize: 18, fontWeight: FontWeight.w700),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
      ),
    ),
    outlinedButtonTheme: OutlinedButtonThemeData(
      style: OutlinedButton.styleFrom(
        foregroundColor: Brand.forest800,
        minimumSize: const Size(64, 52),
        side: const BorderSide(color: Brand.forest800, width: 1.5),
        textStyle: const TextStyle(fontSize: 16, fontWeight: FontWeight.w600),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
      ),
    ),
    inputDecorationTheme: InputDecorationTheme(
      filled: true,
      fillColor: Colors.white,
      border: OutlineInputBorder(borderRadius: BorderRadius.circular(10), borderSide: const BorderSide(color: Brand.cream200)),
      enabledBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(10), borderSide: const BorderSide(color: Brand.cream200)),
      focusedBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(10), borderSide: const BorderSide(color: Brand.brandPrimary, width: 2)),
    ),
    cardTheme: CardThemeData(
      color: Brand.cream50,
      elevation: 0,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14), side: const BorderSide(color: Brand.cream200)),
    ),
  );
}
