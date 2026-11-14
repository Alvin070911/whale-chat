import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:whale_protocol/whale_protocol.dart';

/// 用 Dart 协议层当手机端，验证 Node 主机能正常配对、收发、传媒体。
Future<void> main(List<String> args) async {
  if (args.isEmpty) {
    stderr.writeln('用法: dart run bin/client.dart <whale://pair?...>');
    exit(2);
  }
  final payload = PairingPayload.parse(args[0]);
  final identity = await WhaleIdentity.generate();
  final received = <WireFrame>[];

  final ws = await WebSocket.connect('ws://${payload.host}:${payload.port}');
  SecureChannel? channel;
  Uint8List? master;

  ws.listen((dynamic data) async {
    if (data is! String) return;
    final decoded = jsonDecode(data) as Map<String, Object?>;
    if (SecureChannel.isEncrypted(decoded)) {
      final current = channel;
      if (current == null) return;
      final clear = await current.open(decoded);
      received.add(WireFrame.fromJson(clear));
      return;
    }
    final frame = WireFrame.fromJson(decoded);
    if (frame is PairOkFrame) {
      master = await deriveSessionSecret(
        identity: identity,
        peerPublicKey: Uint8List.fromList(base64DecodeSafe(frame.serverPublicKey)),
      );
      channel = SecureChannel.forClient(master!);
    }
    received.add(frame);
  });

  Future<WireFrame> waitFor(bool Function(WireFrame) test, {int timeoutMs = 6000}) async {
    final deadline = DateTime.now().add(Duration(milliseconds: timeoutMs));
    while (DateTime.now().isBefore(deadline)) {
      for (final frame in received) {
        if (test(frame)) return frame;
      }
      await Future<void>.delayed(const Duration(milliseconds: 20));
    }
    throw StateError('等不到帧，收到: ${received.map((f) => f.type).join(",")}');
  }

  Future<void> send(WireFrame frame) async {
    final current = channel;
    if (current == null) {
      ws.add(jsonEncode(frame.toJson()));
      return;
    }
    final sealed = await current.seal(frame.toJson());
    ws.add(jsonEncode(sealed));
  }

  // 1. 配对
  ws.add(jsonEncode(PairRequestFrame(
    token: payload.token,
    deviceName: 'Dart 互通测试机',
    devicePublicKey: identity.publicKeyBase64,
  ).toJson()));
  await waitFor((frame) => frame is PairOkFrame);
  final welcome = await waitFor((frame) => frame is WelcomeFrame) as WelcomeFrame;
  final conversations = await waitFor((frame) => frame is ConversationsFrame) as ConversationsFrame;

  // 2. 发一条文字，等主机回显 + ack
  final messageId = 'm_dart_${DateTime.now().microsecondsSinceEpoch}';
  final outgoing = WhaleMessage(
    id: messageId,
    chatId: 'chat',
    sender: MessageSenders.mobile,
    ts: DateTime.now().millisecondsSinceEpoch,
    seq: 0,
    status: MessageStatus.sending,
    payload: TextPayload('Dart 端发的：你好'),
  );
  await send(MessageFrame(outgoing));
  final echo = await waitFor((frame) => frame is MessageFrame && frame.message.id == messageId) as MessageFrame;
  final ack = await waitFor((frame) => frame is AckFrame && frame.messageId == messageId) as AckFrame;
  await send(PingFrame());
  await waitFor((frame) => frame is PongFrame);

  // 3. 媒体上传/下载
  final token = base64.encode(master!);
  final bytes = utf8.encode('dart upload payload ' * 10);
  final uploaded = await _upload(payload.host, payload.port + 1, token, bytes);
  final downloaded = await _download(payload.host, payload.port + 1, token, uploaded['id'] as String);

  final result = <String, Object?>{
    'ok': true,
    'serverName': welcome.serverName,
    'cursor': welcome.cursor,
    'conversations': conversations.conversations.length,
    'echoSeq': echo.message.seq,
    'echoStatus': echo.message.status.wireName,
    'ackStatus': ack.status.wireName,
    'mediaId': uploaded['id'],
    'mediaRoundTrip': downloaded.length == bytes.length,
    'masterBase64Length': token.length,
  };
  stdout.writeln(jsonEncode(result));
  await ws.close();
  exit(0);
}

Future<Map<String, Object?>> _upload(String host, int port, String token, List<int> bytes) async {
  final client = HttpClient();
  try {
    final request = await client.postUrl(
      Uri.parse('http://${host}:${port}/upload?name=dart.txt&mime=text/plain'),
    );
    request.headers.set('authorization', 'Bearer ${token}');
    request.add(bytes);
    final response = await request.close();
    if (response.statusCode != 200) {
      throw StateError('上传失败: ${response.statusCode}');
    }
    final body = await response.transform(utf8.decoder).join();
    return jsonDecode(body) as Map<String, Object?>;
  } finally {
    client.close(force: true);
  }
}

Future<List<int>> _download(String host, int port, String token, String id) async {
  final client = HttpClient();
  try {
    final request = await client.getUrl(Uri.parse('http://${host}:${port}/media/${id}'));
    request.headers.set('authorization', 'Bearer ${token}');
    final response = await request.close();
    if (response.statusCode != 200) {
      throw StateError('下载失败: ${response.statusCode}');
    }
    return await response.fold<List<int>>(<int>[], (all, chunk) => all..addAll(chunk));
  } finally {
    client.close(force: true);
  }
}
