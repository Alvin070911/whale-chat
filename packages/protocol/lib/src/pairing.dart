import 'dart:convert';

import 'package:cryptography/cryptography.dart'
    show KeyPairType, SimplePublicKey;

import 'errors.dart';

/// 二维码里的配对信息：`whale://pair?h=<ip>&p=<port>&t=<token>&k=<base64 公钥>`。
class PairingPayload {
  const PairingPayload({
    required this.host,
    required this.port,
    required this.token,
    required this.publicKeyBase64,
    this.name = '',
  });

  static const String scheme = 'whale';
  static const String hostAndPath = 'pair';

  final String host;
  final int port;

  /// 一次性配对 token，5 分钟有效。
  final String token;

  /// 主机 X25519 公钥（base64）。
  final String publicKeyBase64;

  /// 主机显示名。
  final String name;

  Uri toUri() => Uri(
        scheme: scheme,
        host: hostAndPath,
        queryParameters: {
          'h': host,
          'p': '$port',
          't': token,
          'k': publicKeyBase64,
          if (name.isNotEmpty) 'n': name,
        },
      );

  String encode() => toUri().toString();

  static PairingPayload parse(String raw) {
    final uri = Uri.tryParse(raw.trim());
    if (uri == null || uri.scheme != scheme) {
      throw const ProtocolException('不是鲸聊配对二维码', field: 'qr');
    }
    final host = uri.queryParameters['h'];
    final port = int.tryParse(uri.queryParameters['p'] ?? '');
    final token = uri.queryParameters['t'];
    final key = uri.queryParameters['k'];
    if (host == null || host.isEmpty || port == null || port <= 0 || port > 65535) {
      throw const ProtocolException('配对二维码缺少主机信息', field: 'qr');
    }
    if (token == null || token.isEmpty || key == null || key.isEmpty) {
      throw const ProtocolException('配对二维码缺少 token 或公钥', field: 'qr');
    }
    return PairingPayload(
      host: host,
      port: port,
      token: token,
      publicKeyBase64: key,
      name: uri.queryParameters['n'] ?? '',
    );
  }

  /// 把 base64 公钥转成 X25519 公钥对象。
  SimplePublicKey toPublicKey() {
    final bytes = base64DecodeSafe(publicKeyBase64);
    if (bytes.length != 32) {
      throw const ProtocolException('公钥长度不对', field: 'k');
    }
    return SimplePublicKey(bytes, type: KeyPairType.x25519);
  }
}

/// base64 解码，容忍 URL-safe 变体与缺省 padding。
List<int> base64DecodeSafe(String value) {
  var normalized = value.replaceAll('-', '+').replaceAll('_', '/');
  while (normalized.length % 4 != 0) {
    normalized += '=';
  }
  try {
    return base64.decode(normalized);
  } on FormatException {
    throw const ProtocolException('公钥不是合法 base64', field: 'k');
  }
}
