import 'package:flutter/material.dart';

/// Misma paleta que el panel web de la comisión (server/public/css/app.css).
abstract final class Palette {
  static const ink = Color(0xFF14284B);
  static const ink2 = Color(0xFF4A5B78);
  static const paper = Color(0xFFEDF0F4);
  static const rule = Color(0xFFD3DAE5);
  static const cobalt = Color(0xFF2A55D6); // dentro / acción principal
  static const cobaltSoft = Color(0xFFDCE5FB);
  static const flag = Color(0xFFD6341F); // crítico
  static const flagSoft = Color(0xFFFBE3DF);
  static const warn = Color(0xFF8F5500); // advertencia
  static const warnSoft = Color(0xFFFFF0CF);
}

ThemeData buildTheme() {
  final scheme = ColorScheme.fromSeed(seedColor: Palette.cobalt, brightness: Brightness.light).copyWith(
    primary: Palette.cobalt,
    onSurface: Palette.ink,
    error: Palette.flag,
  );
  final shape = RoundedRectangleBorder(borderRadius: BorderRadius.circular(6));
  return ThemeData(
    useMaterial3: true,
    colorScheme: scheme,
    scaffoldBackgroundColor: Palette.paper,
    appBarTheme: const AppBarTheme(
      backgroundColor: Colors.white,
      foregroundColor: Palette.ink,
      elevation: 0,
      scrolledUnderElevation: 0,
      shape: Border(bottom: BorderSide(color: Palette.rule)),
    ),
    filledButtonTheme: FilledButtonThemeData(
      style: FilledButton.styleFrom(
        minimumSize: const Size.fromHeight(52),
        shape: shape,
        textStyle: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700),
      ),
    ),
    outlinedButtonTheme: OutlinedButtonThemeData(
      style: OutlinedButton.styleFrom(
        minimumSize: const Size.fromHeight(52),
        shape: shape,
        foregroundColor: Palette.ink,
        side: const BorderSide(color: Palette.ink2),
        textStyle: const TextStyle(fontSize: 16, fontWeight: FontWeight.w600),
      ),
    ),
    inputDecorationTheme: InputDecorationTheme(
      filled: true,
      fillColor: Colors.white,
      border: OutlineInputBorder(borderRadius: BorderRadius.circular(6)),
    ),
  );
}
