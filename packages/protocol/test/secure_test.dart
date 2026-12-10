import 'dart:convert';
import 'dart:typed_data';

import 'package:test/test.dart';
import 'package:whale_protocol/whale_protocol.dart';

Future<(WhaleIdentity, WhaleIdentity, Uint8List)> _pairUp() async {
  final host = await WhaleIdentity.generate();
  final phone = await WhaleIdentity.generate();
  final master = await deriveSessionSecret(
    identity: host,
    peerPublicKey: phone.publicKeyBytes,
  );
  final check = await deriveSessionSecret(
    identity: phone,
    peerPublicKey: host.publicKeyBytes,
  );
  expect(master, equals(check));
  return (host, phone, master);
}

void main() {
  test('X25519 协商出同一把会话密钥', () async {
    final (host, phone, master) = await _pairUp();
    expect(master, hasLength(64));
    expect(host.fingerprint, isNotEmpty);
    expect(phone.publicKeyBytes, hasLength(32));
  });

  test('主机 → 手机 加密帧往返', () async {
    final master = (await _pairUp()).$3;
    final hostChannel = SecureChannel.forHost(master);
    final phoneChannel = SecureChannel.forClient(master);

    final sealed = await hostChannel.seal({'v': 1, 'type': 'ping', 'body': {}});
    expect(sealed.keys, containsAll(['c', 'e', 'm']));

    final opened = await phoneChannel.open(sealed);
    expect(opened['type'], 'ping');
  });

  test('手机 → 主机 方向独立计数', () async {
    final master = (await _pairUp()).$3;
    final hostChannel = SecureChannel.forHost(master);
    final phoneChannel = SecureChannel.forClient(master);

    await hostChannel.seal({'from': 'host'});
    final reply = await phoneChannel.seal({'from': 'phone'});
    expect(reply['c'], 0);
    expect((await hostChannel.open(reply))['from'], 'phone');
  });

  test('篡改密文会被拒绝', () async {
    final master = (await _pairUp()).$3;
    final hostChannel = SecureChannel.forHost(master);
    final phoneChannel = SecureChannel.forClient(master);
    final sealed = await hostChannel.seal({'text': 'hello'});
    final cipher = base64.decode(sealed['e']! as String);
    cipher[0] ^= 0xff;
    sealed['e'] = base64.encode(cipher);
    expect(() => phoneChannel.open(sealed), throwsA(isA<ProtocolException>()));
  });

  test('重放同一帧被拒绝', () async {
    final master = (await _pairUp()).$3;
    final hostChannel = SecureChannel.forHost(master);
    final phoneChannel = SecureChannel.forClient(master);
    final sealed = await hostChannel.seal({'n': 1});
    await phoneChannel.open(sealed);
    expect(() => phoneChannel.open(sealed), throwsA(isA<ProtocolException>()));
  });

  test('密钥不匹配解不开', () async {
    final master = (await _pairUp()).$3;
    final other = await WhaleIdentity.generate();
    final wrongMaster = await deriveSessionSecret(
      identity: other,
      peerPublicKey: other.publicKeyBytes,
    );
    final hostChannel = SecureChannel.forHost(master);
    final wrongChannel = SecureChannel.forClient(wrongMaster);
    final sealed = await hostChannel.seal({'x': 1});
    expect(() => wrongChannel.open(sealed), throwsA(isA<ProtocolException>()));
  });

  test('加密帧判定', () async {
    final master = (await _pairUp()).$3;
    final sealed = await SecureChannel.forHost(master).seal({'x': 1});
    expect(SecureChannel.isEncrypted(sealed), isTrue);
    expect(SecureChannel.isEncrypted({'type': 'ping'}), isFalse);
  });

  group('PairingPayload', () {
    test('编码解码往返', () {
      final payload = PairingPayload(
        host: '192.168.0.7',
        port: 47800,
        token: 'abc123',
        publicKeyBase64: base64.encode(List<int>.filled(32, 7)),
        name: 'ALVIN-PC',
      );
      final parsed = PairingPayload.parse(payload.encode());
      expect(parsed.host, '192.168.0.7');
      expect(parsed.port, 47800);
      expect(parsed.token, 'abc123');
      expect(parsed.name, 'ALVIN-PC');
      expect(parsed.publicKeyBase64, payload.publicKeyBase64);
    });

    test('坏二维码被拒绝', () {
      expect(() => PairingPayload.parse('https://example.com'), throwsA(isA<ProtocolException>()));
      expect(() => PairingPayload.parse('whale://pair?h=1.2.3.4'), throwsA(isA<ProtocolException>()));
    });
  });

  test('随机 token 不重复', () {
    final tokens = List.generate(50, (_) => randomToken()).toSet();
    expect(tokens, hasLength(50));
  });
}
