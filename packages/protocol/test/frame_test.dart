import 'package:test/test.dart';
import 'package:whale_protocol/whale_protocol.dart';

WhaleMessage _msg({int seq = 1, String id = 'm-1'}) => WhaleMessage(
      id: id,
      chatId: 'main',
      sender: MessageSenders.mobile,
      ts: 1763000000000 + seq,
      seq: seq,
      payload: TextPayload('第 $seq 条'),
    );

void main() {
  group('WireFrame 往返', () {
    test('hello', () {
      final frame = HelloFrame(
        deviceId: 'dev-1',
        deviceName: 'Alvin 的手机',
        platform: 'android',
        appVersion: '0.1.0',
        since: 42,
        frameId: 'f-1',
      );
      final decoded = WireFrame.decode(frame.encode());
      expect(decoded, isA<HelloFrame>());
      final hello = decoded as HelloFrame;
      expect(hello.deviceId, 'dev-1');
      expect(hello.since, 42);
      expect(hello.frameId, 'f-1');
    });

    test('welcome 带游标', () {
      const frame = WelcomeFrame(serverName: 'ALVIN-PC', cursor: 128);
      final decoded = WireFrame.fromJson(frame.toJson()) as WelcomeFrame;
      expect(decoded.cursor, 128);
      expect(decoded.paired, isTrue);
    });

    test('pair 请求与应答', () {
      const request = PairRequestFrame(
        token: 'tok-1',
        deviceName: '手机',
        devicePublicKey: 'base64pub',
      );
      final req = WireFrame.decode(request.encode()) as PairRequestFrame;
      expect(req.token, 'tok-1');

      const ok = PairOkFrame(
        deviceId: 'dev-1',
        serverPublicKey: 'base64srv',
        pairedAt: 1763000000000,
      );
      final resp = WireFrame.decode(ok.encode()) as PairOkFrame;
      expect(resp.serverPublicKey, 'base64srv');
    });

    test('消息帧', () {
      final frame = MessageFrame(_msg(seq: 3, id: 'm-3'));
      final decoded = WireFrame.decode(frame.encode()) as MessageFrame;
      expect(decoded.message.seq, 3);
      expect(decoded.message.payload, TextPayload('第 3 条'));
    });

    test('ack 只接受 delivered/read', () {
      final decoded = WireFrame.fromJson(
        const AckFrame(messageId: 'm-1', status: MessageStatus.read).toJson(),
      ) as AckFrame;
      expect(decoded.status, MessageStatus.read);

      expect(
        () => WireFrame.fromJson({
          'v': 1,
          'type': 'ack',
          'body': {'messageId': 'm-1', 'status': 'sent'},
        }),
        throwsA(isA<ProtocolException>()),
      );
    });

    test('typing', () {
      const frame = TypingFrame(chatId: 'main', typing: true);
      expect((WireFrame.decode(frame.encode()) as TypingFrame).typing, isTrue);
    });

    test('同步请求与响应', () {
      const request = SyncRequestFrame(after: 5);
      expect((WireFrame.decode(request.encode()) as SyncRequestFrame).limit, 200);

      final response = SyncResponseFrame(
        messages: [_msg(seq: 6), _msg(seq: 7, id: 'm-7')],
        cursor: 7,
        hasMore: true,
      );
      final decoded = WireFrame.decode(response.encode()) as SyncResponseFrame;
      expect(decoded.messages, hasLength(2));
      expect(decoded.messages.last.seq, 7);
      expect(decoded.hasMore, isTrue);
    });

    test('通话信令帧', () {
      const frame = CallFrame(
        callId: 'c-1',
        signal: CallSignal.offer,
        media: 'video',
        sdp: 'v=0...',
      );
      final decoded = WireFrame.decode(frame.encode()) as CallFrame;
      expect(decoded.signal, CallSignal.offer);
      expect(decoded.media, 'video');
      expect(decoded.sdp, 'v=0...');
    });

    test('心跳与错误帧', () {
      expect(WireFrame.decode(const PingFrame().encode()), isA<PingFrame>());
      expect(WireFrame.decode(const PongFrame().encode()), isA<PongFrame>());
      const error = ErrorFrame(code: 'unpaired', message: '设备未配对');
      final decoded = WireFrame.decode(error.encode()) as ErrorFrame;
      expect(decoded.code, 'unpaired');
    });
  });

  group('WireFrame 容错', () {
    test('空帧体默认为对象', () {
      final decoded = WireFrame.fromJson({'v': 1, 'type': 'ping'});
      expect(decoded, isA<PingFrame>());
    });

    test('版本不兼容直接拒绝', () {
      expect(
        () => WireFrame.fromJson({'v': 99, 'type': 'ping', 'body': <String, Object?>{}}),
        throwsA(isA<ProtocolException>()),
      );
    });

    test('未知帧类型', () {
      expect(
        () => WireFrame.fromJson({'v': 1, 'type': 'telepathy', 'body': <String, Object?>{}}),
        throwsA(isA<ProtocolException>()),
      );
    });

    test('非法 JSON', () {
      expect(() => WireFrame.decode('{not json'), throwsA(isA<ProtocolException>()));
      expect(() => WireFrame.decode('[]'), throwsA(isA<ProtocolException>()));
    });
  });
}
