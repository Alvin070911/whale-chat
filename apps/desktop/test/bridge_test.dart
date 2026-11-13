import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:flutter_test/flutter_test.dart';
import 'package:whale_chat_desktop/src/data/app_paths.dart';
import 'package:whale_chat_desktop/src/host/host_service.dart';
import 'package:whale_protocol/whale_protocol.dart';

/// 端到端验证 DSH 桥：手机在 AI 会话里发一句 → 桥调（假的）dsh → 拆成多条气泡写回。
void main() {
  late Directory temp;
  late HostService host;
  late WebSocket socket;
  SecureChannel? channel;
  final received = <Map<String, Object?>>[];

  /// 轮询式等待，避免先到后订阅漏帧。
  Future<Map<String, Object?>> waitFor(String type,
      {Duration timeout = const Duration(seconds: 10)}) async {
    final deadline = DateTime.now().add(timeout);
    while (DateTime.now().isBefore(deadline)) {
      for (final frame in received) {
        if (frame['type'] == type) return frame;
      }
      await Future<void>.delayed(const Duration(milliseconds: 100));
    }
    throw TimeoutException('没等到 $type；收到的是 ${jsonEncode(received)}');
  }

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

  test('桥把回复拆成多条气泡写回，思考过程只在第一条', () async {
    final identity = await WhaleIdentity.generate();
    final session = host.beginPairing();
    final pendingEncrypted = <Map<String, Object?>>[];

    socket = await WebSocket.connect('ws://127.0.0.1:${HostService.wsPort}');
    socket.listen((data) async {
      if (data is! String) return;
      final decoded = jsonDecode(data) as Map<String, Object?>;
      if (SecureChannel.isEncrypted(decoded)) {
        final c = channel;
        if (c == null) {
          pendingEncrypted.add(decoded);
          return;
        }
        received.add(await c.open(decoded));
      } else {
        received.add(decoded);
      }
    });

    socket.add(jsonEncode(PairRequestFrame(
      token: session.token,
      deviceName: '桥测试手机',
      devicePublicKey: identity.publicKeyBase64,
    ).toJson()));

    final pairOk = await waitFor('pair.ok');
    final ok = WireFrame.fromJson(pairOk) as PairOkFrame;
    final master = await deriveSessionSecret(
      identity: identity,
      peerPublicKey: Uint8List.fromList(base64DecodeSafe(ok.serverPublicKey)),
    );
    channel = SecureChannel.forClient(master);
    for (final buffered in pendingEncrypted) {
      received.add(await channel!.open(buffered));
    }
    pendingEncrypted.clear();
    await waitFor('welcome');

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

    final replies = <WhaleMessage>[];
    final deadline = DateTime.now().add(const Duration(seconds: 40));
    while (DateTime.now().isBefore(deadline) && replies.length < 2) {
      replies
        ..clear()
        ..addAll(host.messages.where(
          (m) => m.chatId == 'ai:default' && m.sender == MessageSenders.dsh,
        ));
      if (replies.length >= 2) break;
      await Future<void>.delayed(const Duration(milliseconds: 300));
    }

    process.kill();
    expect(replies.length, greaterThanOrEqualTo(2),
        reason: '桥应该拆成多条气泡：$logs');

    final first = replies.first;
    expect(first.payload, isA<TextPayload>());
    final firstText = (first.payload as TextPayload).text;
    expect(firstText, contains('收到'));
    expect(firstText, isNot(contains('*')));
    expect(first.reasoning ?? '', contains('先看对方说了什么'));

    final secondText = (replies[1].payload as TextPayload).text;
    expect(secondText, contains('早点睡'));
    expect(replies[1].reasoning, isNull);
  });
}
