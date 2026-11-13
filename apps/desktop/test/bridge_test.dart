import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:flutter_test/flutter_test.dart';
import 'package:whale_chat_desktop/src/data/app_paths.dart';
import 'package:whale_chat_desktop/src/host/host_service.dart';
import 'package:whale_protocol/whale_protocol.dart';

/// 端到端验证 DSH 桥：手机在 AI 会话里发一句 → 桥调（假的）dsh → 回复写回会话。
void main() {
  late Directory temp;
  late HostService host;
  late WebSocket socket;
  SecureChannel? channel;

  setUpAll(() async {
    HostService.bridgeAutoStart = false;
    temp = await Directory.systemTemp.createTemp('whalechat_bridge_test_');
    host = HostService(AppPaths(temp));
    await host.init();
    await host.start();
  });

  tearDownAll(() async {
    try {
      await socket.close();
    } catch (_) {}
    await host.stop();
    host.dispose();
    try {
      await temp.delete(recursive: true);
    } catch (_) {}
  });

  test('桥能把 AI 回复（带思考过程）写回会话', () async {
    final identity = await WhaleIdentity.generate();
    final session = host.beginPairing();
    final frames = StreamController<Map<String, Object?>>.broadcast();

    socket = await WebSocket.connect('ws://127.0.0.1:${HostService.wsPort}');
    socket.listen((data) async {
      if (data is! String) return;
      final decoded = jsonDecode(data) as Map<String, Object?>;
      if (SecureChannel.isEncrypted(decoded)) {
        final c = channel;
        if (c == null) return;
        frames.add(await c.open(decoded));
      } else {
        frames.add(decoded);
      }
    });

    socket.add(jsonEncode(PairRequestFrame(
      token: session.token,
      deviceName: '桥测试手机',
      devicePublicKey: identity.publicKeyBase64,
    ).toJson()));
    final pairOk = await frames.stream
        .firstWhere((f) => f['type'] == 'pair.ok')
        .timeout(const Duration(seconds: 8));
    final ok = WireFrame.fromJson(pairOk) as PairOkFrame;
    final master = await deriveSessionSecret(
      identity: identity,
      peerPublicKey: Uint8List.fromList(base64DecodeSafe(ok.serverPublicKey)),
    );
    channel = SecureChannel.forClient(master);
    await frames.stream
        .firstWhere((f) => f['type'] == 'welcome')
        .timeout(const Duration(seconds: 8));
    await Future<void>.delayed(const Duration(milliseconds: 300));

    final incoming = WhaleMessage(
      id: 'phone_ai_1',
      chatId: 'ai:default',
      sender: MessageSenders.mobile,
      ts: DateTime.now().millisecondsSinceEpoch,
      seq: 0,
      payload: TextPayload('今天有点累'),
    );
    socket.add(jsonEncode(await channel!.seal(MessageFrame(incoming).toJson())));
    await Future<void>.delayed(const Duration(milliseconds: 400));

    // flutter test 的工作目录是 apps/desktop，仓库根在往上两层
    final repoRoot = Directory.current.parent.parent.path;
    final bridge = File('$repoRoot/plugins/dsh-whale-chat/bridge.mjs');
    expect(bridge.existsSync(), isTrue, reason: 'bridge.mjs 不存在');
    final stub = File('$repoRoot/plugins/dsh-whale-chat/test/stub-dsh.mjs');
    expect(stub.existsSync(), isTrue, reason: 'stub-dsh.mjs 不存在');

    final process = await Process.start(
      'node',
      [bridge.path],
      workingDirectory: repoRoot,
      environment: {
        'WHALE_API': 'http://127.0.0.1:47802',
        'WHALE_STATE': '${temp.path}/bridge-state.json',
        'WHALE_JSON': '1',
        'DSH_BIN': 'node "${stub.path}"',
      },
    );
    final logs = StringBuffer();
    process.stdout.listen((data) => logs.write(utf8.decode(data)));
    process.stderr.listen((data) => logs.write(utf8.decode(data)));

    WhaleMessage? reply;
    final deadline = DateTime.now().add(const Duration(seconds: 30));
    while (DateTime.now().isBefore(deadline)) {
      for (final message in host.messages) {
        if (message.chatId == 'ai:default' &&
            message.sender == MessageSenders.dsh) {
          reply = message;
          break;
        }
      }
      if (reply != null) break;
      await Future<void>.delayed(const Duration(milliseconds: 300));
    }

    process.kill();
    expect(reply, isNotNull, reason: '桥没有写回回复：$logs');
    final answer = reply!;
    expect(answer.payload, isA<TextPayload>());
    expect((answer.payload as TextPayload).text, contains('收到'));
    expect(answer.reasoning ?? '', contains('先看对方说了什么'));
  });
}
