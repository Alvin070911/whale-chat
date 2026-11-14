import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:whale_protocol/whale_protocol.dart';

/// 生成跨语言测试向量：给 TypeScript 端比对用。
Future<void> main() async {
  final hostPriv = Uint8List.fromList(List<int>.generate(32, (i) => i + 1));
  final phonePriv = Uint8List.fromList(List<int>.generate(32, (i) => 255 - i));

  final host = await WhaleIdentity.fromPrivateKey(hostPriv);
  final phone = await WhaleIdentity.fromPrivateKey(phonePriv);
  final master = await deriveSessionSecret(
    identity: host,
    peerPublicKey: phone.publicKeyBytes,
  );
  final channel = SecureChannel.forHost(master);
  final sealed = await channel.seal({'v': 1, 'type': 'ping', 'body': <String, Object?>{}});

  // 也导出一条消息帧的 JSON，确认字段一致
  final message = WhaleMessage(
    id: 'm-vector',
    chatId: 'ai:default',
    sender: MessageSenders.mobile,
    ts: 1763000000000,
    seq: 42,
    replyTo: 'm-1',
    status: MessageStatus.delivered,
    reasoning: '先想想',
    payload: TextPayload('今天的鱼有点咸'),
  );

  stdout.writeln(const JsonEncoder.withIndent('  ').convert({
    'hostPrivate': base64.encode(hostPriv),
    'hostPublic': base64.encode(host.publicKeyBytes),
    'phonePrivate': base64.encode(phonePriv),
    'phonePublic': base64.encode(phone.publicKeyBytes),
    'master': base64.encode(master),
    'sealed': sealed,
    'message': message.toJson(),
  }));
}
