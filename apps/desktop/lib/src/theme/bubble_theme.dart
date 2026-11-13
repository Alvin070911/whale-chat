import 'dart:convert';

import 'package:material_ui/material_ui.dart';

/// 气泡主题：一套 JSON，可以导出/导入，两端共用同一份格式。
class BubbleTheme {
  const BubbleTheme({
    this.name = '深海',
    this.selfBubble = const Color(0xFF3D8BFF),
    this.peerBubble = const Color(0xFF18233A),
    this.selfText = const Color(0xFFFFFFFF),
    this.peerText = const Color(0xFFE8EEF9),
    this.background = const Color(0xFF0B1220),
    this.accent = const Color(0xFF4FD1C5),
    this.radius = 12,
    this.fontSize = 14,
    this.lineHeight = 1.45,
    this.maxWidth = 460,
  });

  static const BubbleTheme fallback = BubbleTheme();

  final String name;
  final Color selfBubble;
  final Color peerBubble;
  final Color selfText;
  final Color peerText;
  final Color background;
  final Color accent;
  final double radius;
  final double fontSize;
  final double lineHeight;
  final double maxWidth;

  BubbleTheme copyWith({
    String? name,
    Color? selfBubble,
    Color? peerBubble,
    Color? selfText,
    Color? peerText,
    Color? background,
    Color? accent,
    double? radius,
    double? fontSize,
    double? lineHeight,
    double? maxWidth,
  }) {
    return BubbleTheme(
      name: name ?? this.name,
      selfBubble: selfBubble ?? this.selfBubble,
      peerBubble: peerBubble ?? this.peerBubble,
      selfText: selfText ?? this.selfText,
      peerText: peerText ?? this.peerText,
      background: background ?? this.background,
      accent: accent ?? this.accent,
      radius: radius ?? this.radius,
      fontSize: fontSize ?? this.fontSize,
      lineHeight: lineHeight ?? this.lineHeight,
      maxWidth: maxWidth ?? this.maxWidth,
    );
  }

  Map<String, Object?> toJson() => {
        'format': 'whalechat.bubble-theme',
        'version': 1,
        'name': name,
        'colors': {
          'selfBubble': _hex(selfBubble),
          'peerBubble': _hex(peerBubble),
          'selfText': _hex(selfText),
          'peerText': _hex(peerText),
          'background': _hex(background),
          'accent': _hex(accent),
        },
        'bubble': {
          'radius': radius,
          'fontSize': fontSize,
          'lineHeight': lineHeight,
          'maxWidth': maxWidth,
        },
      };

  String encode() => const JsonEncoder.withIndent('  ').convert(toJson());

  static BubbleTheme fromJson(Map<String, Object?> json) {
    final colors = (json['colors'] as Map?) ?? const {};
    final bubble = (json['bubble'] as Map?) ?? const {};
    Color read(String key, Color fallback) {
      final value = colors[key];
      if (value is String && value.startsWith('#')) {
        final parsed = int.tryParse(value.substring(1), radix: 16);
        if (parsed != null) {
          return Color(value.length == 7 ? 0xFF000000 | parsed : parsed);
        }
      }
      return fallback;
    }

    double readNum(Map<dynamic, dynamic> map, String key, double fallback) {
      final value = map[key];
      return value is num ? value.toDouble() : fallback;
    }

    return BubbleTheme(
      name: (json['name'] as String?)?.trim().isNotEmpty == true
          ? json['name']! as String
          : fallback.name,
      selfBubble: read('selfBubble', fallback.selfBubble),
      peerBubble: read('peerBubble', fallback.peerBubble),
      selfText: read('selfText', fallback.selfText),
      peerText: read('peerText', fallback.peerText),
      background: read('background', fallback.background),
      accent: read('accent', fallback.accent),
      radius: readNum(bubble, 'radius', fallback.radius),
      fontSize: readNum(bubble, 'fontSize', fallback.fontSize),
      lineHeight: readNum(bubble, 'lineHeight', fallback.lineHeight),
      maxWidth: readNum(bubble, 'maxWidth', fallback.maxWidth),
    );
  }

  static BubbleTheme decode(String raw) {
    final decoded = jsonDecode(raw);
    if (decoded is! Map) {
      throw const FormatException('主题文件不是 JSON 对象');
    }
    return fromJson(decoded.map((key, value) => MapEntry(key.toString(), value)));
  }

  static String _hex(Color color) {
    final value = color.toARGB32() & 0xFFFFFF;
    return '#${value.toRadixString(16).padLeft(6, '0').toUpperCase()}';
  }
}

/// 主题编辑器里可选的调色板。
const List<Color> kThemePalette = [
  Color(0xFF3D8BFF),
  Color(0xFF4FD1C5),
  Color(0xFF7C5CFF),
  Color(0xFFFF6B8A),
  Color(0xFFFFB84D),
  Color(0xFF2ED573),
  Color(0xFF18233A),
  Color(0xFF121A2B),
  Color(0xFF0B1220),
  Color(0xFFE8EEF9),
  Color(0xFFFFFFFF),
  Color(0xFF8798B5),
];
