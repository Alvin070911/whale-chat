import 'dart:convert';

import 'conversation.dart';
import 'errors.dart';
import 'json.dart';
import 'message.dart';
import 'payload.dart';

/// 当前协议版本。改动不兼容字段时 +1，并在两端同时升级。
const int kProtocolVersion = 1;

/// WebSocket 上的一个 JSON 控制帧。
///
/// 线上形态：`{"v":1,"type":"msg","id":"f-1","body":{...}}`。
sealed class WireFrame {
  const WireFrame({this.frameId});

  /// 可选的帧 id，用于回执关联（不是消息 id）。
  final String? frameId;

  /// 帧类型字符串。
  String get type;

  /// 帧体。
  Map<String, Object?> bodyToJson();

  Map<String, Object?> toJson() => {
        'v': kProtocolVersion,
        'type': type,
        if (frameId != null) 'id': frameId,
        'body': bodyToJson(),
      };

  /// 编码成可直接写进 WebSocket 的字符串。
  String encode() => jsonEncode(toJson());

  /// 从 JSON 字符串解码。
  static WireFrame decode(String raw) {
    final Object? decoded;
    try {
      decoded = jsonDecode(raw);
    } on FormatException catch (error) {
      throw ProtocolException('JSON 解析失败: ${error.message}', field: 'frame');
    }
    return fromJson(asJsonObject(decoded, field: 'frame'));
  }

  /// 从 JSON 对象解码。
  static WireFrame fromJson(Map<String, Object?> json) {
    final version = requireInt(json, 'v');
    if (version != kProtocolVersion) {
      throw ProtocolException(
        '协议版本不兼容：本端 $kProtocolVersion，对端 $version',
        field: 'v',
      );
    }
    final type = requireString(json, 'type');
    final body = json.containsKey('body')
        ? asJsonObject(json['body'], field: 'body')
        : <String, Object?>{};
    final frameId = optionalString(json, 'id');
    return switch (type) {
      HelloFrame.typeName => HelloFrame.fromBody(body, frameId: frameId),
      WelcomeFrame.typeName => WelcomeFrame.fromBody(body, frameId: frameId),
      PairRequestFrame.typeName => PairRequestFrame.fromBody(body, frameId: frameId),
      PairOkFrame.typeName => PairOkFrame.fromBody(body, frameId: frameId),
      MessageFrame.typeName => MessageFrame.fromBody(body, frameId: frameId),
      AckFrame.typeName => AckFrame.fromBody(body, frameId: frameId),
      TypingFrame.typeName => TypingFrame.fromBody(body, frameId: frameId),
      SyncRequestFrame.typeName => SyncRequestFrame.fromBody(body, frameId: frameId),
      SyncResponseFrame.typeName => SyncResponseFrame.fromBody(body, frameId: frameId),
      ConversationsFrame.typeName => ConversationsFrame.fromBody(body, frameId: frameId),
      CallFrame.typeName => CallFrame.fromBody(body, frameId: frameId),
      PingFrame.typeName => PingFrame.fromBody(body, frameId: frameId),
      PongFrame.typeName => PongFrame.fromBody(body, frameId: frameId),
      ErrorFrame.typeName => ErrorFrame.fromBody(body, frameId: frameId),
      _ => throw ProtocolException('未知帧类型: $type', field: 'type'),
    };
  }
}

/// 手机连上 PC 后发的自我介绍。
class HelloFrame extends WireFrame {
  const HelloFrame({
    required this.deviceId,
    required this.deviceName,
    required this.platform,
    this.appVersion = '',
    this.since = 0,
    super.frameId,
  });

  static const String typeName = 'hello';

  factory HelloFrame.fromBody(Map<String, Object?> body, {String? frameId}) {
    return HelloFrame(
      deviceId: requireNonEmptyString(body, 'deviceId'),
      deviceName: requireString(body, 'deviceName'),
      platform: requireString(body, 'platform'),
      appVersion: optionalString(body, 'appVersion') ?? '',
      since: optionalInt(body, 'since') ?? 0,
      frameId: frameId,
    );
  }

  final String deviceId;
  final String deviceName;

  /// `android` / `windows` / `dsh`。
  final String platform;
  final String appVersion;

  /// 本机已有的最大 seq，用于补发。
  final int since;

  @override
  String get type => typeName;

  @override
  Map<String, Object?> bodyToJson() => {
        'deviceId': deviceId,
        'deviceName': deviceName,
        'platform': platform,
        'appVersion': appVersion,
        'since': since,
      };
}

/// PC 的应答，带上当前游标。
class WelcomeFrame extends WireFrame {
  const WelcomeFrame({
    required this.serverName,
    required this.cursor,
    this.paired = true,
    super.frameId,
  });

  static const String typeName = 'welcome';

  factory WelcomeFrame.fromBody(Map<String, Object?> body, {String? frameId}) {
    return WelcomeFrame(
      serverName: requireString(body, 'serverName'),
      cursor: requireInt(body, 'cursor'),
      paired: optionalBool(body, 'paired') ?? true,
      frameId: frameId,
    );
  }

  final String serverName;

  /// 服务端当前最大 seq。
  final int cursor;
  final bool paired;

  @override
  String get type => typeName;

  @override
  Map<String, Object?> bodyToJson() => {
        'serverName': serverName,
        'cursor': cursor,
        'paired': paired,
      };
}

/// 手机请求配对：带二维码里那次性 token 与设备公钥。
class PairRequestFrame extends WireFrame {
  const PairRequestFrame({
    required this.token,
    required this.deviceName,
    required this.devicePublicKey,
    super.frameId,
  });

  static const String typeName = 'pair.request';

  factory PairRequestFrame.fromBody(Map<String, Object?> body, {String? frameId}) {
    return PairRequestFrame(
      token: requireNonEmptyString(body, 'token'),
      deviceName: requireString(body, 'deviceName'),
      devicePublicKey: requireNonEmptyString(body, 'devicePublicKey'),
      frameId: frameId,
    );
  }

  final String token;
  final String deviceName;

  /// base64(X25519 公钥)。
  final String devicePublicKey;

  @override
  String get type => typeName;

  @override
  Map<String, Object?> bodyToJson() => {
        'token': token,
        'deviceName': deviceName,
        'devicePublicKey': devicePublicKey,
      };
}

/// 配对成功。
class PairOkFrame extends WireFrame {
  const PairOkFrame({
    required this.deviceId,
    required this.serverPublicKey,
    required this.pairedAt,
    super.frameId,
  });

  static const String typeName = 'pair.ok';

  factory PairOkFrame.fromBody(Map<String, Object?> body, {String? frameId}) {
    return PairOkFrame(
      deviceId: requireNonEmptyString(body, 'deviceId'),
      serverPublicKey: requireNonEmptyString(body, 'serverPublicKey'),
      pairedAt: requireInt(body, 'pairedAt'),
      frameId: frameId,
    );
  }

  final String deviceId;
  final String serverPublicKey;
  final int pairedAt;

  @override
  String get type => typeName;

  @override
  Map<String, Object?> bodyToJson() => {
        'deviceId': deviceId,
        'serverPublicKey': serverPublicKey,
        'pairedAt': pairedAt,
      };
}

/// 一条聊天消息。
class MessageFrame extends WireFrame {
  const MessageFrame(this.message, {super.frameId});

  static const String typeName = 'msg';

  factory MessageFrame.fromBody(Map<String, Object?> body, {String? frameId}) =>
      MessageFrame(WhaleMessage.fromJson(body), frameId: frameId);

  final WhaleMessage message;

  @override
  String get type => typeName;

  @override
  Map<String, Object?> bodyToJson() => message.toJson();
}

/// 回执：送达 / 已读。
class AckFrame extends WireFrame {
  const AckFrame({
    required this.messageId,
    required this.status,
    super.frameId,
  });

  static const String typeName = 'ack';

  factory AckFrame.fromBody(Map<String, Object?> body, {String? frameId}) {
    final status = MessageStatus.fromWire(requireString(body, 'status'));
    if (status != MessageStatus.delivered && status != MessageStatus.read) {
      throw ProtocolException('ack 只允许 delivered/read', field: 'status');
    }
    return AckFrame(
      messageId: requireNonEmptyString(body, 'messageId'),
      status: status,
      frameId: frameId,
    );
  }

  final String messageId;
  final MessageStatus status;

  @override
  String get type => typeName;

  @override
  Map<String, Object?> bodyToJson() => {
        'messageId': messageId,
        'status': status.wireName,
      };
}

/// 对方正在输入。
class TypingFrame extends WireFrame {
  const TypingFrame({
    required this.chatId,
    required this.typing,
    super.frameId,
  });

  static const String typeName = 'typing';

  factory TypingFrame.fromBody(Map<String, Object?> body, {String? frameId}) {
    return TypingFrame(
      chatId: requireNonEmptyString(body, 'chatId'),
      typing: requireBool(body, 'typing'),
      frameId: frameId,
    );
  }

  final String chatId;
  final bool typing;

  @override
  String get type => typeName;

  @override
  Map<String, Object?> bodyToJson() => {'chatId': chatId, 'typing': typing};
}

/// 断线重连后拉增量。
class SyncRequestFrame extends WireFrame {
  const SyncRequestFrame({required this.after, this.limit = 200, super.frameId});

  static const String typeName = 'sync.req';

  factory SyncRequestFrame.fromBody(Map<String, Object?> body, {String? frameId}) {
    return SyncRequestFrame(
      after: requireInt(body, 'after'),
      limit: optionalInt(body, 'limit') ?? 200,
      frameId: frameId,
    );
  }

  /// 本机已有的最大 seq，只拉比它大的。
  final int after;
  final int limit;

  @override
  String get type => typeName;

  @override
  Map<String, Object?> bodyToJson() => {'after': after, 'limit': limit};
}

/// 增量同步结果。
class SyncResponseFrame extends WireFrame {
  const SyncResponseFrame({
    required this.messages,
    required this.cursor,
    this.hasMore = false,
    super.frameId,
  });

  static const String typeName = 'sync.res';

  factory SyncResponseFrame.fromBody(Map<String, Object?> body, {String? frameId}) {
    final raw = body['messages'];
    if (raw is! List) {
      throw const ProtocolException('messages 应为数组', field: 'messages');
    }
    return SyncResponseFrame(
      messages: raw
          .map((item) => WhaleMessage.fromJson(asJsonObject(item, field: 'messages[]')))
          .toList(growable: false),
      cursor: requireInt(body, 'cursor'),
      hasMore: optionalBool(body, 'hasMore') ?? false,
      frameId: frameId,
    );
  }

  final List<WhaleMessage> messages;
  final int cursor;
  final bool hasMore;

  @override
  String get type => typeName;

  @override
  Map<String, Object?> bodyToJson() => {
        'messages': messages.map((m) => m.toJson()).toList(growable: false),
        'cursor': cursor,
        'hasMore': hasMore,
      };
}

/// 会话列表：主机有哪些会话（普通聊天 + 各个 AI 角色）。
class ConversationsFrame extends WireFrame {
  const ConversationsFrame({required this.conversations, super.frameId});

  static const String typeName = 'conversations';

  factory ConversationsFrame.fromBody(
    Map<String, Object?> body,
    {String? frameId}) {
    final raw = body['conversations'];
    if (raw is! List) {
      throw const ProtocolException('conversations 应为数组', field: 'conversations');
    }
    return ConversationsFrame(
      conversations: raw
          .map((item) => ConversationInfo.fromJson(
                asJsonObject(item, field: 'conversations[]'),
              ))
          .toList(growable: false),
      frameId: frameId,
    );
  }

  final List<ConversationInfo> conversations;

  @override
  String get type => typeName;

  @override
  Map<String, Object?> bodyToJson() => {
        'conversations':
            conversations.map((c) => c.toJson()).toList(growable: false),
      };
}

/// 通话信令阶段（帧级，与消息级的 [CallPhase] 分开：这里多一个 `bye`）。
enum CallSignal {
  offer('offer'),
  answer('answer'),
  ice('ice'),
  bye('bye');

  const CallSignal(this.wireName);
  final String wireName;

  static CallSignal fromWire(String value) {
    for (final signal in CallSignal.values) {
      if (signal.wireName == value) return signal;
    }
    throw ProtocolException('未知通话信令: $value', field: 'signal');
  }
}

/// WebRTC 信令帧，走控制通道，不落库。
class CallFrame extends WireFrame {
  const CallFrame({
    required this.callId,
    required this.signal,
    this.media = 'audio',
    this.sdp,
    this.candidate,
    super.frameId,
  });

  static const String typeName = 'call';

  factory CallFrame.fromBody(Map<String, Object?> body, {String? frameId}) {
    return CallFrame(
      callId: requireNonEmptyString(body, 'callId'),
      signal: CallSignal.fromWire(requireString(body, 'signal')),
      media: optionalString(body, 'media') ?? 'audio',
      sdp: optionalString(body, 'sdp'),
      candidate: optionalString(body, 'candidate'),
      frameId: frameId,
    );
  }

  final String callId;
  final CallSignal signal;

  /// `audio` / `video`。
  final String media;
  final String? sdp;
  final String? candidate;

  @override
  String get type => typeName;

  @override
  Map<String, Object?> bodyToJson() => {
        'callId': callId,
        'signal': signal.wireName,
        'media': media,
        if (sdp != null) 'sdp': sdp,
        if (candidate != null) 'candidate': candidate,
      };
}

/// 心跳。
class PingFrame extends WireFrame {
  const PingFrame({super.frameId});

  static const String typeName = 'ping';

  factory PingFrame.fromBody(Map<String, Object?> body, {String? frameId}) =>
      PingFrame(frameId: frameId);

  @override
  String get type => typeName;

  @override
  Map<String, Object?> bodyToJson() => const {};
}

/// 心跳应答。
class PongFrame extends WireFrame {
  const PongFrame({super.frameId});

  static const String typeName = 'pong';

  factory PongFrame.fromBody(Map<String, Object?> body, {String? frameId}) =>
      PongFrame(frameId: frameId);

  @override
  String get type => typeName;

  @override
  Map<String, Object?> bodyToJson() => const {};
}

/// 协议级错误。
class ErrorFrame extends WireFrame {
  const ErrorFrame({
    required this.code,
    required this.message,
    super.frameId,
  });

  static const String typeName = 'error';

  factory ErrorFrame.fromBody(Map<String, Object?> body, {String? frameId}) {
    return ErrorFrame(
      code: requireNonEmptyString(body, 'code'),
      message: requireString(body, 'message'),
      frameId: frameId,
    );
  }

  final String code;
  final String message;

  @override
  String get type => typeName;

  @override
  Map<String, Object?> bodyToJson() => {'code': code, 'message': message};
}
