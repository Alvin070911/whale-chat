import 'package:test/test.dart';
import 'package:whale_protocol/whale_protocol.dart';

void main() {
  group('WhaleMessage', () {
    test('文本消息 JSON 往返', () {
      final message = WhaleMessage(
        id: 'm-1',
        chatId: 'main',
        sender: MessageSenders.mobile,
        ts: 1763000000000,
        seq: 7,
        payload: TextPayload('你好，鲸聊'),
      );

      final json = message.toJson();
      expect(json['type'], 'text');
      expect(json['payload'], {'text': '你好，鲸聊'});
      expect(json.containsKey('replyTo'), isFalse);

      final decoded = WhaleMessage.fromJson(json);
      expect(decoded, message);
      expect(decoded.status, MessageStatus.sent);
    });

    test('图片消息带尺寸与说明', () {
      final message = WhaleMessage(
        id: 'm-2',
        chatId: 'main',
        sender: MessageSenders.pc,
        ts: 1763000000001,
        seq: 8,
        status: MessageStatus.delivered,
        payload: ImagePayload(
          mediaId: 'sha256:abc',
          width: 1080,
          height: 1920,
          size: 233,
          mimeType: 'image/jpeg',
          caption: '海边',
        ),
      );
      final decoded = WhaleMessage.fromJson(message.toJson());
      expect(decoded, message);
      expect((decoded.payload as ImagePayload).caption, '海边');
    });

    test('引用回复与失败状态', () {
      final message = WhaleMessage(
        id: 'm-3',
        chatId: 'main',
        sender: MessageSenders.mobile,
        ts: 1763000000002,
        seq: 9,
        replyTo: 'm-1',
        status: MessageStatus.failed,
        payload: FilePayload(
          mediaId: 'sha256:def',
          name: '鲸聊-交接文档.pdf',
          size: 1024,
        ),
      );
      final decoded = WhaleMessage.fromJson(message.toJson());
      expect(decoded.replyTo, 'm-1');
      expect(decoded.status, MessageStatus.failed);
      expect((decoded.payload as FilePayload).name, '鲸聊-交接文档.pdf');
    });

    test('缺少状态时默认 sent', () {
      final json = {
        'id': 'm-4',
        'chatId': 'main',
        'sender': 'mobile',
        'ts': 1,
        'seq': 0,
        'type': 'text',
        'payload': {'text': 'hi'},
      };
      expect(WhaleMessage.fromJson(json).status, MessageStatus.sent);
    });

    test('未知类型抛 ProtocolException', () {
      final json = {
        'id': 'm-5',
        'chatId': 'main',
        'sender': 'mobile',
        'ts': 1,
        'seq': 0,
        'type': 'hologram',
        'payload': <String, Object?>{},
      };
      expect(() => WhaleMessage.fromJson(json), throwsA(isA<ProtocolException>()));
    });

    test('seq 为负被拒绝', () {
      expect(
        () => WhaleMessage(
          id: 'm-6',
          chatId: 'main',
          sender: 'mobile',
          ts: 1,
          seq: -1,
          payload: TextPayload('x'),
        ),
        throwsA(isA<ProtocolException>()),
      );
    });

    test('copyWith 只改指定字段', () {
      final message = WhaleMessage(
        id: 'm-7',
        chatId: 'main',
        sender: 'pc',
        ts: 5,
        seq: 1,
        payload: TextPayload('a'),
      );
      final updated = message.copyWith(status: MessageStatus.read);
      expect(updated.status, MessageStatus.read);
      expect(updated.payload, message.payload);
      expect(updated.id, message.id);
    });
  });

  group('CallPayload', () {
    test('offer 映射为 call-offer', () {
      final payload = CallPayload(
        callId: 'c-1',
        phase: CallPhase.offer,
        sdp: 'v=0...',
      );
      expect(payload.type, MessageType.callOffer);
      expect(payload.type.isCallSignal, isTrue);
      final decoded = MessagePayload.fromJson(MessageType.callOffer, payload.toJson());
      expect(decoded, payload);
    });

    test('ice 必须带 candidate', () {
      expect(
        () => CallPayload(callId: 'c-2', phase: CallPhase.ice),
        throwsA(isA<ProtocolException>()),
      );
    });
  });

  group('MessageType', () {
    test('线上名称', () {
      expect(MessageType.callAnswer.wireName, 'call-answer');
      expect(MessageType.sticker.wireName, 'sticker');
      expect(MessageType.fromWire('voice'), MessageType.voice);
    });

    test('媒体类型判定', () {
      expect(MessageType.image.isMedia, isTrue);
      expect(MessageType.file.isMedia, isTrue);
      expect(MessageType.text.isMedia, isFalse);
      expect(MessageType.system.isCallSignal, isFalse);
    });
  });
}
