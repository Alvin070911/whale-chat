import 'dart:convert';
import 'dart:math';
import 'dart:typed_data';

import 'package:cryptography/cryptography.dart';

import 'errors.dart';

const String _sessionInfo = 'whalechat/session/v1';

/// 一段随机字节，用于 token / transferId。
Uint8List randomBytes(int length) {
  final random = Random.secure();
  return Uint8List.fromList(
    List<int>.generate(length, (_) => random.nextInt(256)),
  );
}

/// 随机 token 的十六进制表示。
String randomToken([int bytes = 16]) {
  return randomBytes(bytes).map((b) => b.toRadixString(16).padLeft(2, '0')).join();
}

/// 本机长期身份密钥（X25519）。
///
/// 私钥落盘（Windows: DPAPI 包一层；MVP 先存应用目录），公钥随二维码给出。
class WhaleIdentity {
  WhaleIdentity._(this.privateKeyBytes, this.publicKeyBytes);

  /// 从 32 字节私钥恢复（读盘时用）。
  static Future<WhaleIdentity> fromPrivateKey(Uint8List privateKeyBytes) async {
    if (privateKeyBytes.length != 32) {
      throw const ProtocolException('X25519 私钥应为 32 字节', field: 'privateKey');
    }
    final pair = await X25519().newKeyPairFromSeed(privateKeyBytes);
    final publicKey = await pair.extractPublicKey();
    return WhaleIdentity._(
      Uint8List.fromList(privateKeyBytes),
      Uint8List.fromList(publicKey.bytes),
    );
  }

  /// 新生成一对身份密钥。
  static Future<WhaleIdentity> generate() =>
      fromPrivateKey(randomBytes(32));

  final Uint8List privateKeyBytes;
  final Uint8List publicKeyBytes;

  String get publicKeyBase64 => base64.encode(publicKeyBytes);

  /// 公钥指纹，二维码里给用户比对用。
  String get fingerprint {
    final pub = publicKeyBytes;
    final chunks = <String>[];
    for (var i = 0; i + 1 < pub.length && i < 12; i += 2) {
      chunks.add((pub[i] * 256 + pub[i + 1]).toRadixString(16).padLeft(4, '0'));
    }
    return chunks.join(' ').toUpperCase();
  }
}

/// 用双方 X25519 公钥算出的 64 字节会话密钥（前 32 主机→手机，后 32 手机→主机）。
Future<Uint8List> deriveSessionSecret({
  required WhaleIdentity identity,
  required Uint8List peerPublicKey,
}) async {
  final algorithm = X25519();
  final keyPair = await algorithm.newKeyPairFromSeed(identity.privateKeyBytes);
  final shared = await algorithm.sharedSecretKey(
    keyPair: keyPair,
    remotePublicKey: SimplePublicKey(peerPublicKey, type: KeyPairType.x25519),
  );
  final raw = Uint8List.fromList(await shared.extractBytes());
  final hkdf = Hkdf(hmac: Hmac.sha256(), outputLength: 64);
  final derived = await hkdf.deriveKey(
    secretKey: SecretKey(raw),
    nonce: const <int>[],
    info: utf8.encode(_sessionInfo),
  );
  return Uint8List.fromList(await derived.extractBytes());
}

const int _nonceLength = 12;

Uint8List _nonceFor(int counter) {
  final nonce = Uint8List(_nonceLength);
  final data = ByteData.view(nonce.buffer);
  data.setUint32(0, 0, Endian.big);
  data.setUint64(4, counter, Endian.big);
  return nonce;
}

/// 配对之后的帧加密通道：AES-256-GCM + 方向密钥 + 计数器防重放。
///
/// 线上形态：`{"c": 12, "e": "<base64 密文>", "m": "<base64 MAC>"}`。
/// 计数器既是 nonce 来源也是重放窗口，接收端只接受严格递增的计数器。
class SecureChannel {
  SecureChannel._(this._txKey, this._rxKey);

  /// 主机侧：master 前 32 字节发，后 32 字节收。
  factory SecureChannel.forHost(Uint8List masterKey) {
    _checkKey(masterKey);
    return SecureChannel._(
      Uint8List.fromList(masterKey.sublist(0, 32)),
      Uint8List.fromList(masterKey.sublist(32, 64)),
    );
  }

  /// 手机侧：方向反过来。
  factory SecureChannel.forClient(Uint8List masterKey) {
    _checkKey(masterKey);
    return SecureChannel._(
      Uint8List.fromList(masterKey.sublist(32, 64)),
      Uint8List.fromList(masterKey.sublist(0, 32)),
    );
  }

  static void _checkKey(Uint8List key) {
    if (key.length != 64) {
      throw const ProtocolException('会话密钥应为 64 字节', field: 'sessionKey');
    }
  }

  final Uint8List _txKey;
  final Uint8List _rxKey;

  final AesGcm _aes = AesGcm.with256bits();

  int _txCounter = 0;
  int _rxCounter = -1;

  /// 已经发出的帧数（重启连接时可以用它续上，或直接换新密钥）。
  int get sentCounter => _txCounter;

  /// 加密一帧（入参是帧的 JSON 对象）。
  Future<Map<String, Object?>> seal(Map<String, Object?> frame) async {
    final counter = _txCounter++;
    final clear = utf8.encode(jsonEncode(frame));
    final box = await _aes.encrypt(
      clear,
      secretKey: SecretKey(_txKey),
      nonce: _nonceFor(counter),
    );
    return {
      'c': counter,
      'e': base64.encode(box.cipherText),
      'm': base64.encode(box.mac.bytes),
    };
  }

  /// 解密一帧，返回帧的 JSON 对象。
  Future<Map<String, Object?>> open(Map<String, Object?> envelope) async {
    final counter = envelope['c'];
    final cipher = envelope['e'];
    final mac = envelope['m'];
    if (counter is! int || cipher is! String || mac is! String) {
      throw const ProtocolException('加密帧格式不对', field: 'frame');
    }
    if (counter <= _rxCounter) {
      throw ProtocolException('重放或乱序的帧（c=$counter）', field: 'c');
    }
    final List<int> cipherBytes;
    final List<int> macBytes;
    try {
      cipherBytes = base64.decode(cipher);
      macBytes = base64.decode(mac);
    } on FormatException {
      throw const ProtocolException('加密帧 base64 损坏', field: 'frame');
    }
    final SecretBox box = SecretBox(
      cipherBytes,
      nonce: _nonceFor(counter),
      mac: Mac(macBytes),
    );
    final List<int> clear;
    try {
      clear = await _aes.decrypt(box, secretKey: SecretKey(_rxKey));
    } on SecretBoxAuthenticationError {
      throw const ProtocolException('解密失败：密钥不匹配或数据被改', field: 'frame');
    }
    _rxCounter = counter;
    final decoded = jsonDecode(utf8.decode(clear));
    if (decoded is! Map) {
      throw const ProtocolException('解密后不是 JSON 对象', field: 'frame');
    }
    return decoded.map((key, value) => MapEntry(key.toString(), value));
  }

  /// 判断一个收到的 JSON 是不是加密帧。
  static bool isEncrypted(Map<String, Object?> json) =>
      json.containsKey('e') && json.containsKey('c');
}
