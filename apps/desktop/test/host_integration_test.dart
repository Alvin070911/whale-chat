import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:flutter_test/flutter_test.dart';
import 'package:whale_chat_desktop/src/data/app_paths.dart';
import 'package:whale_chat_desktop/src/host/host_service.dart';
import 'package:whale_protocol/whale_protocol.dart';

/// 用一个假的手机客户端跑通：配对 → 加密握手 → 收发 → 重连补发 → 本地 API。
void main() {
  late Directory temp;
  late HostService host;
  late WhaleIdentity phoneIdentity;
  late WebSocket socket;
  SecureChannel? channel;
  late StreamController<Map<String, Object?>> frames;

  setUpAll(() async {
    HostService.bridgeAutoStart = false;
    temp = await Directory.systemTemp.createTemp('whalechat_test_');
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

  Future<Map<String, Object?>> waitFor(
    String type, {
    Duration timeout = const Duration(seconds: 8),
    bool Function(Map<String, Object?> json)? match,
  }) {
    return frames.stream
        .firstWhere((frame) =>
            frame['type'] == type && (match == null || match(frame)))
        .timeout(timeout);
  }

  test('主机本地服务起来了', () {
    expect(host.state, HostState.running);
    expect(host.lanIp, isNotNull);
  });

  test('扫码配对后建立加密通道', () async {
    phoneIdentity = await WhaleIdentity.generate();
    final session = host.beginPairing();
    expect(session.payload.encode(), startsWith('whale://pair?'));

    frames = StreamController<Map<String, Object?>>.broadcast();
    final pendingEncrypted = <Map<String, Object?>>[];
    socket = await WebSocket.connect('ws://127.0.0.1:${HostService.wsPort}');
    socket.listen((data) async {
      if (data is! String) return;
      final decoded = jsonDecode(data) as Map<String, Object?>;
      if (SecureChannel.isEncrypted(decoded)) {
        final c = channel;
        if (c == null) {
          // 通道还没建好先把密文攒着，配对完再解
          pendingEncrypted.add(decoded);
          return;
        }
        frames.add(await c.open(decoded));
      } else {
        frames.add(decoded);
      }
    });

    socket.add(jsonEncode(PairRequestFrame(
      token: session.token,
      deviceName: '测试手机',
      devicePublicKey: phoneIdentity.publicKeyBase64,
    ).toJson()));

    final pairOk = await waitFor('pair.ok');
    final ok = WireFrame.fromJson(pairOk) as PairOkFrame;
    expect(ok.deviceId, isNotEmpty);

    final master = await deriveSessionSecret(
      identity: phoneIdentity,
      peerPublicKey: Uint8List.fromList(base64DecodeSafe(ok.serverPublicKey)),
    );
    channel = SecureChannel.forClient(master);
    for (final buffered in pendingEncrypted) {
      frames.add(await channel!.open(buffered));
    }
    pendingEncrypted.clear();

    final welcome = await waitFor('welcome');
    expect((WireFrame.fromJson(welcome) as WelcomeFrame).serverName, host.deviceName);
    expect(host.peer?.name, '测试手机');

    // 主机在配对后会发一条系统提示，等它到。
    await Future<void>.delayed(const Duration(milliseconds: 400));
    expect(host.phoneOnline, isTrue);
  });

  test('手机发消息：分配 seq、落库、回显', () async {
    final before = host.messages.length;
    final incoming = WhaleMessage(
      id: 'phone_1',
      chatId: 'main',
      sender: MessageSenders.mobile,
      ts: DateTime.now().millisecondsSinceEpoch,
      seq: 0,
      payload: TextPayload('你好电脑'),
    );

    final echoFuture = waitFor(
      'msg',
      match: (json) => (json['body'] as Map)['id'] == 'phone_1' &&
          ((json['body'] as Map)['seq'] as int) > 0,
    );

    socket.add(jsonEncode(await channel!.seal(MessageFrame(incoming).toJson())));
    final echo = await echoFuture;
    final echoed = (WireFrame.fromJson(echo) as MessageFrame).message;
    expect(echoed.seq, greaterThan(0));
    expect(host.messages.length, before + 1);
    expect(host.messages.last.payload, TextPayload('你好电脑'));
  });

  test('电脑发消息：手机能收到', () async {
    final receivedFuture = waitFor(
      'msg',
      match: (json) => ((json['body'] as Map)['sender'] as String) == MessageSenders.pc &&
          ((json['body'] as Map)['payload'] as Map)['text'] == '在的，鲸聊通了',
    );

    await host.sendText('在的，鲸聊通了');
    final received = await receivedFuture;
    final message = (WireFrame.fromJson(received) as MessageFrame).message;
    expect(message.payload, TextPayload('在的，鲸聊通了'));
    expect(message.seq, greaterThan(0));
  });

  test('电脑端标记已读会更新状态', () async {
    await host.markAllRead();
    final phoneMessages = host.messages.where(
      (m) => m.sender == MessageSenders.mobile,
    );
    expect(phoneMessages.every((m) => m.status == MessageStatus.read), isTrue);
  });

  test('断线重连后拿到最新游标', () async {
    await socket.close();
    await Future<void>.delayed(const Duration(milliseconds: 300));
    expect(host.phoneOnline, isFalse);

    final socket2 = await WebSocket.connect('ws://127.0.0.1:${HostService.wsPort}');
    final frames2 = StreamController<Map<String, Object?>>.broadcast();
    SecureChannel? channel2;
    socket2.listen((data) async {
      if (data is! String) return;
      final decoded = jsonDecode(data) as Map<String, Object?>;
      if (SecureChannel.isEncrypted(decoded)) {
        final c = channel2;
        if (c == null) return;
        frames2.add(await c.open(decoded));
      } else {
        frames2.add(decoded);
      }
    });

    final master = await deriveSessionSecret(
      identity: phoneIdentity,
      peerPublicKey: Uint8List.fromList(base64DecodeSafe(host.publicKeyBase64)),
    );
    channel2 = SecureChannel.forClient(master);

    socket2.add(jsonEncode(HelloFrame(
      deviceId: host.peer!.deviceId,
      deviceName: '测试手机',
      platform: 'android',
      since: 0,
    ).toJson()));

    final welcome = await frames2.stream
        .firstWhere((frame) => frame['type'] == 'welcome')
        .timeout(const Duration(seconds: 8));
    final cursor = (WireFrame.fromJson(welcome) as WelcomeFrame).cursor;
    expect(cursor, greaterThanOrEqualTo(2));

    await socket2.close();
  });

  test('通话信令能从手机转发到主机的通话回调', () async {
    final received = Completer<CallFrame>();
    host.onCallFrame = (frame) {
      if (!received.isCompleted) received.complete(frame);
    };

    final socket3 = await WebSocket.connect('ws://127.0.0.1:${HostService.wsPort}');
    final frames3 = StreamController<Map<String, Object?>>.broadcast();
    SecureChannel? channel3;
    socket3.listen((data) async {
      if (data is! String) return;
      final decoded = jsonDecode(data) as Map<String, Object?>;
      if (SecureChannel.isEncrypted(decoded)) {
        final c = channel3;
        if (c == null) return;
        frames3.add(await c.open(decoded));
      } else {
        frames3.add(decoded);
      }
    });

    final master = await deriveSessionSecret(
      identity: phoneIdentity,
      peerPublicKey: Uint8List.fromList(base64DecodeSafe(host.publicKeyBase64)),
    );
    channel3 = SecureChannel.forClient(master);
    socket3.add(jsonEncode(HelloFrame(
      deviceId: host.peer!.deviceId,
      deviceName: '测试手机',
      platform: 'android',
      since: 0,
    ).toJson()));

    await frames3.stream
        .firstWhere((frame) => frame['type'] == 'welcome')
        .timeout(const Duration(seconds: 8));

    final sealed = await channel3.seal(const CallFrame(
      callId: 'call-test',
      signal: CallSignal.offer,
      media: 'audio',
      sdp: 'v=0 fake-sdp',
    ).toJson());
    socket3.add(jsonEncode(sealed));

    final frame = await received.future.timeout(const Duration(seconds: 8));
    expect(frame.signal, CallSignal.offer);
    expect(frame.callId, 'call-test');
    expect(frame.media, 'audio');
    expect(frame.sdp, 'v=0 fake-sdp');

    host.onCallFrame = null;
    await socket3.close();
  });

  test('本地 API 健康检查与 DSH 发送', () async {
    final client = HttpClient();
    final health = await client.getUrl(Uri.parse('http://127.0.0.1:47802/health'));
    final response = await health.close();
    final body = await response.transform(utf8.decoder).join();
    expect(body, contains('"ok":true'));

    final request = await client.postUrl(Uri.parse('http://127.0.0.1:47802/send'));
    request.headers.contentType = ContentType.json;
    request.write(jsonEncode({'text': '这是 DSH 主动发的'}));
    final sendResponse = await request.close();
    expect(sendResponse.statusCode, 200);
    await sendResponse.drain<void>();

    final last = host.messages.last;
    expect(last.sender, MessageSenders.dsh);
    expect(last.payload, TextPayload('这是 DSH 主动发的'));
    client.close();
  });
}
