import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:flutter_test/flutter_test.dart';
import 'package:whale_chat_mobile/src/client/whale_client.dart';
import 'package:whale_chat_mobile/src/data/mobile_settings.dart';
import 'package:whale_chat_mobile/src/data/mobile_store.dart';
import 'package:whale_protocol/whale_protocol.dart';

/// 假的主机：只实现配对 + 回显 + 下发的足够逻辑，用来验证手机端客户端。
class MockHost {
  MockHost(this.identity);

  final WhaleIdentity identity;
  late HttpServer server;
  WebSocket? socket;
  SecureChannel? channel;
  int seq = 0;

  final List<WhaleMessage> received = [];
  final StreamController<WhaleMessage> receivedStream =
      StreamController<WhaleMessage>.broadcast();

  Future<int> start() async {
    server = await HttpServer.bind(InternetAddress.loopbackIPv4, 0);
    server.listen((request) async {
      if (!WebSocketTransformer.isUpgradeRequest(request)) {
        request.response.statusCode = 200;
        await request.response.close();
        return;
      }
      final ws = await WebSocketTransformer.upgrade(request);
      socket = ws;
      ws.listen(_onData);
    });
    return server.port;
  }

  Future<void> _onData(dynamic data) async {
    if (data is! String) return;
    final decoded = jsonDecode(data) as Map<String, Object?>;
    final Map<String, Object?> json;
    if (SecureChannel.isEncrypted(decoded)) {
      final c = channel;
      if (c == null) return;
      json = await c.open(decoded);
    } else {
      json = decoded;
    }
    final frame = WireFrame.fromJson(json);
    switch (frame) {
      case PairRequestFrame():
        final peerKey = Uint8List.fromList(base64DecodeSafe(frame.devicePublicKey));
        final master = await deriveSessionSecret(
          identity: identity,
          peerPublicKey: peerKey,
        );
        socket!.add(jsonEncode(PairOkFrame(
          deviceId: 'dev_test',
          serverPublicKey: identity.publicKeyBase64,
          pairedAt: DateTime.now().millisecondsSinceEpoch,
        ).toJson()));
        channel = SecureChannel.forHost(master);
        await send(WelcomeFrame(serverName: '测试电脑', cursor: seq));
      case MessageFrame():
        final message = frame.message.copyWith(
          seq: ++seq,
          status: MessageStatus.delivered,
        );
        received.add(message);
        receivedStream.add(message);
        await send(MessageFrame(message));
      case PingFrame():
        await send(PongFrame());
      case AckFrame() || TypingFrame() || HelloFrame() || SyncRequestFrame():
        break;
      default:
        break;
    }
  }

  Future<void> send(WireFrame frame) async {
    final ws = socket;
    final c = channel;
    if (ws == null || c == null) return;
    ws.add(jsonEncode(await c.seal(frame.toJson())));
  }

  Future<void> stop() async {
    await socket?.close();
    await server.close(force: true);
  }
}

void main() {
  late Directory temp;
  late MobileSettings settings;
  late MobileStore store;
  late WhaleClient client;
  late MockHost host;

  setUp(() async {
    temp = await Directory.systemTemp.createTemp('whalechat_mobile_test_');
    settings = MobileSettings.forTesting(temp);
    store = MobileStore.open(temp.path);
    client = WhaleClient(settings: settings, store: store);
    await client.init();
    host = MockHost(await WhaleIdentity.generate());
  });

  tearDown(() async {
    await client.disconnect();
    await host.stop();
    client.dispose();
    store.close();
    try {
      await temp.delete(recursive: true);
    } catch (_) {}
  });

  Future<void> waitUntil(bool Function() predicate) async {
    final deadline = DateTime.now().add(const Duration(seconds: 6));
    while (!predicate()) {
      if (DateTime.now().isAfter(deadline)) {
        throw TimeoutException('等待超时');
      }
      await Future<void>.delayed(const Duration(milliseconds: 50));
    }
  }

  test('扫码配对 → 加密握手 → 连接成功', () async {
    final port = await host.start();
    await client.startPairing(PairingPayload(
      host: '127.0.0.1',
      port: port,
      token: 'tok-1',
      publicKeyBase64: host.identity.publicKeyBase64,
      name: '测试电脑',
    ));

    await waitUntil(() => client.connected);
    expect(client.paired, isTrue);
    expect(settings.deviceId, 'dev_test');
    expect(client.hostName, '测试电脑');
  });

  test('发消息：乐观插入 → 主机回显补 seq → 状态 delivered', () async {
    final port = await host.start();
    await client.startPairing(PairingPayload(
      host: '127.0.0.1',
      port: port,
      token: 'tok-2',
      publicKeyBase64: host.identity.publicKeyBase64,
    ));
    await waitUntil(() => client.connected);

    final future = client.sendText('你好电脑');
    // 先看到本地乐观消息
    expect(client.messages.last.status, MessageStatus.sending);

    await future;
    await waitUntil(() => host.received.isNotEmpty);
    expect(host.received.last.payload, TextPayload('你好电脑'));

    await waitUntil(() => client.messages.last.seq > 0);
    expect(client.messages.last.status, MessageStatus.delivered);
    expect(client.messages.last.seq, 1);
  });

  test('主机下发消息：进列表并触发通知回调', () async {
    final port = await host.start();
    await client.startPairing(PairingPayload(
      host: '127.0.0.1',
      port: port,
      token: 'tok-3',
      publicKeyBase64: host.identity.publicKeyBase64,
    ));
    await waitUntil(() => client.connected);

    WhaleMessage? notified;
    client.onIncoming = (message) => notified = message;

    await host.send(MessageFrame(WhaleMessage(
      id: 'host_1',
      chatId: 'main',
      sender: MessageSenders.pc,
      ts: DateTime.now().millisecondsSinceEpoch,
      seq: ++host.seq,
      status: MessageStatus.sent,
      payload: TextPayload('电脑发来的'),
    )));

    await waitUntil(() => notified != null);
    expect(notified!.payload, TextPayload('电脑发来的'));
    expect(client.messages.any((m) => m.id == 'host_1'), isTrue);
  });

  test('贴纸与表情', () async {
    final port = await host.start();
    await client.startPairing(PairingPayload(
      host: '127.0.0.1',
      port: port,
      token: 'tok-4',
      publicKeyBase64: host.identity.publicKeyBase64,
    ));
    await waitUntil(() => client.connected);

    await client.sendSticker('🐋');
    await waitUntil(() => host.received.isNotEmpty);
    expect(host.received.last.payload, StickerPayload(stickerId: '🐋'));
  });
}
