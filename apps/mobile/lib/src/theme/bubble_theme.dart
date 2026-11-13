import 'dart:convert';

import 'package:material_ui/material_ui.dart';

/// 气泡主题（和电脑端同一个 JSON 格式，可以互相导入）。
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
    this.fontSize = 15,
    this.lineHeight = 1.4,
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
        },
      };

  String encode() => const JsonEncoder.withIndent('  ').convert(toJson());

  static BubbleTheme decode(String raw) {
    final decoded = jsonDecode(raw);
    if (decoded is! Map) throw const FormatException('不是主题 JSON');
    final json = decoded.map((key, value) => MapEntry(key.toString(), value));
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

    double number(Map<dynamic, dynamic> map, String key, double fallback) {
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
      radius: number(bubble, 'radius', fallback.radius),
      fontSize: number(bubble, 'fontSize', fallback.fontSize),
      lineHeight: number(bubble, 'lineHeight', fallback.lineHeight),
    );
  }

  static String _hex(Color color) {
    final value = color.toARGB32() & 0xFFFFFF;
    return '#${value.toRadixString(16).padLeft(6, '0').toUpperCase()}';
  }
}
