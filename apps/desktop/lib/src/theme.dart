import 'package:material_ui/material_ui.dart';

/// 鲸聊主色：深海蓝 + 鲸鱼青。
abstract final class WhaleColors {
  static const Color deepSea = Color(0xFF0B1220);
  static const Color panel = Color(0xFF121A2B);
  static const Color card = Color(0xFF18233A);
  static const Color line = Color(0xFF24314D);
  static const Color primary = Color(0xFF3D8BFF);
  static const Color accent = Color(0xFF4FD1C5);
  static const Color textPrimary = Color(0xFFE8EEF9);
  static const Color textMuted = Color(0xFF8798B5);
}

/// 桌面端 / 手机端共用的深色主题（两端各自引用，避免为一个主题加依赖）。
ThemeData buildWhaleTheme() {
  final colorScheme = ColorScheme.fromSeed(
    seedColor: WhaleColors.primary,
    brightness: Brightness.dark,
  ).copyWith(
    surface: WhaleColors.deepSea,
    primary: WhaleColors.primary,
    secondary: WhaleColors.accent,
  );

  return ThemeData(
    useMaterial3: true,
    colorScheme: colorScheme,
    scaffoldBackgroundColor: WhaleColors.deepSea,
    appBarTheme: const AppBarTheme(
      backgroundColor: WhaleColors.panel,
      foregroundColor: WhaleColors.textPrimary,
      elevation: 0,
      centerTitle: false,
      titleTextStyle: TextStyle(
        color: WhaleColors.textPrimary,
        fontSize: 16,
        fontWeight: FontWeight.w600,
      ),
    ),
    dividerTheme: const DividerThemeData(color: WhaleColors.line, thickness: 1),
    textTheme: const TextTheme(
      bodyMedium: TextStyle(color: WhaleColors.textPrimary),
      bodySmall: TextStyle(color: WhaleColors.textMuted),
    ),
    cardTheme: const CardThemeData(color: WhaleColors.card),
  );
}
