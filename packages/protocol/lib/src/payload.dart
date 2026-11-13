import 'errors.dart';
import 'json.dart';

/// 消息载荷类型，对应线上 `type` 字段。
enum MessageType {
  text('text'),
  image('image'),
  video('video'),
  voice('voice'),
  file('file'),
  sticker('sticker'),
  system('system'),
  callOffer('call-offer'),
  callAnswer('call-answer'),
  callIce('call-ice');

  const MessageType(this.wireName);

  /// 线上使用的字符串。
  final String wireName;

  static MessageType fromWire(Object? value) {
    if (value is String) {
      for (final type in MessageType.values) {
        if (type.wireName == value) return type;
      }
    }
    throw ProtocolException('未知消息类型: $value', field: 'type');
  }

  /// 通话信令，不进历史列表。
  bool get isCallSignal =>
      this == MessageType.callOffer ||
      this == MessageType.callAnswer ||
      this == MessageType.callIce;

  /// 带媒体文件的类型，媒体本身走 HTTP 传输，消息里只放 [mediaId]。
  bool get isMedia =>
      this == MessageType.image ||
      this == MessageType.video ||
      this == MessageType.voice ||
      this == MessageType.file;
}

/// 单条消息正文。
///
/// 每种类型只带该类型需要的字段，未知字段在解码时忽略（向前兼容）。
sealed class MessagePayload {
  const MessagePayload();

  /// 载荷类型。
  MessageType get type;

  /// 序列化为 JSON（不含 `type`，由外层消息写出）。
  Map<String, Object?> toJson();

  /// 按 [type] 解码载荷。
  static MessagePayload fromJson(MessageType type, Map<String, Object?> json) {
    final payload = switch (type) {
      MessageType.text => TextPayload.fromJson(json),
      MessageType.image => ImagePayload.fromJson(json),
      MessageType.video => VideoPayload.fromJson(json),
      MessageType.voice => VoicePayload.fromJson(json),
      MessageType.file => FilePayload.fromJson(json),
      MessageType.sticker => StickerPayload.fromJson(json),
      MessageType.system => SystemPayload.fromJson(json),
      MessageType.callOffer ||
      MessageType.callAnswer ||
      MessageType.callIce => CallPayload.fromJson(type, json),
    };
    if (payload.type != type) {
      throw ProtocolException(
        '载荷类型与消息 type 不一致（${payload.type.wireName} != ${type.wireName}）',
        field: 'payload',
      );
    }
    return payload;
  }
}

/// 纯文本。上限 [kMaxTextLength] 字符，避免一条消息撑爆通道。
class TextPayload extends MessagePayload {
  TextPayload(this.text) {
    if (text.length > kMaxTextLength) {
      throw ProtocolException('文本超过 $kMaxTextLength 字符', field: 'text');
    }
  }

  factory TextPayload.fromJson(Map<String, Object?> json) =>
      TextPayload(requireString(json, 'text'));

  final String text;

  @override
  MessageType get type => MessageType.text;

  @override
  Map<String, Object?> toJson() => {'text': text};

  @override
  bool operator ==(Object other) => other is TextPayload && other.text == text;

  @override
  int get hashCode => Object.hash(MessageType.text, text);

  @override
  String toString() => 'TextPayload($text)';
}

/// 纯文本长度上限。
const int kMaxTextLength = 100000;

/// 图片：原件走 HTTP 上传，消息只记 [mediaId]。
class ImagePayload extends MessagePayload {
  ImagePayload({
    required this.mediaId,
    this.width,
    this.height,
    this.size,
    this.mimeType,
    this.caption,
  }) {
    if (mediaId.trim().isEmpty) {
      throw ProtocolException('mediaId 不能为空', field: 'mediaId');
    }
  }

  factory ImagePayload.fromJson(Map<String, Object?> json) => ImagePayload(
        mediaId: requireNonEmptyString(json, 'mediaId'),
        width: optionalInt(json, 'width'),
        height: optionalInt(json, 'height'),
        size: optionalInt(json, 'size'),
        mimeType: optionalString(json, 'mimeType'),
        caption: optionalString(json, 'caption'),
      );

  final String mediaId;
  final int? width;
  final int? height;
  final int? size;
  final String? mimeType;
  final String? caption;

  @override
  MessageType get type => MessageType.image;

  @override
  Map<String, Object?> toJson() => {
        'mediaId': mediaId,
        if (width != null) 'width': width,
        if (height != null) 'height': height,
        if (size != null) 'size': size,
        if (mimeType != null) 'mimeType': mimeType,
        if (caption != null) 'caption': caption,
      };

  @override
  bool operator ==(Object other) =>
      other is ImagePayload &&
      other.mediaId == mediaId &&
      other.width == width &&
      other.height == height &&
      other.size == size &&
      other.mimeType == mimeType &&
      other.caption == caption;

  @override
  int get hashCode =>
      Object.hash(MessageType.image, mediaId, width, height, size, mimeType, caption);

  @override
  String toString() => 'ImagePayload($mediaId)';
}

/// 视频。
class VideoPayload extends MessagePayload {
  VideoPayload({
    required this.mediaId,
    required this.durationMs,
    this.width,
    this.height,
    this.size,
    this.mimeType,
    this.thumbMediaId,
  }) {
    if (mediaId.trim().isEmpty) {
      throw ProtocolException('mediaId 不能为空', field: 'mediaId');
    }
    if (durationMs < 0) {
      throw ProtocolException('durationMs 不能为负', field: 'durationMs');
    }
  }

  factory VideoPayload.fromJson(Map<String, Object?> json) => VideoPayload(
        mediaId: requireNonEmptyString(json, 'mediaId'),
        durationMs: requireInt(json, 'durationMs'),
        width: optionalInt(json, 'width'),
        height: optionalInt(json, 'height'),
        size: optionalInt(json, 'size'),
        mimeType: optionalString(json, 'mimeType'),
        thumbMediaId: optionalString(json, 'thumbMediaId'),
      );

  final String mediaId;
  final int durationMs;
  final int? width;
  final int? height;
  final int? size;
  final String? mimeType;

  /// 首帧缩略图，可空。
  final String? thumbMediaId;

  @override
  MessageType get type => MessageType.video;

  @override
  Map<String, Object?> toJson() => {
        'mediaId': mediaId,
        'durationMs': durationMs,
        if (width != null) 'width': width,
        if (height != null) 'height': height,
        if (size != null) 'size': size,
        if (mimeType != null) 'mimeType': mimeType,
        if (thumbMediaId != null) 'thumbMediaId': thumbMediaId,
      };

  @override
  bool operator ==(Object other) =>
      other is VideoPayload &&
      other.mediaId == mediaId &&
      other.durationMs == durationMs &&
      other.width == width &&
      other.height == height &&
      other.size == size &&
      other.mimeType == mimeType &&
      other.thumbMediaId == thumbMediaId;

  @override
  int get hashCode => Object.hash(
        MessageType.video,
        mediaId,
        durationMs,
        width,
        height,
        size,
        mimeType,
        thumbMediaId,
      );

  @override
  String toString() => 'VideoPayload($mediaId, ${durationMs}ms)';
}

/// 语音消息。
class VoicePayload extends MessagePayload {
  VoicePayload({
    required this.mediaId,
    required this.durationMs,
    this.size,
    this.mimeType = 'audio/aac',
  }) {
    if (mediaId.trim().isEmpty) {
      throw ProtocolException('mediaId 不能为空', field: 'mediaId');
    }
    if (durationMs < 0) {
      throw ProtocolException('durationMs 不能为负', field: 'durationMs');
    }
  }

  factory VoicePayload.fromJson(Map<String, Object?> json) => VoicePayload(
        mediaId: requireNonEmptyString(json, 'mediaId'),
        durationMs: requireInt(json, 'durationMs'),
        size: optionalInt(json, 'size'),
        mimeType: optionalString(json, 'mimeType') ?? 'audio/aac',
      );

  final String mediaId;
  final int durationMs;
  final int? size;
  final String mimeType;

  @override
  MessageType get type => MessageType.voice;

  @override
  Map<String, Object?> toJson() => {
        'mediaId': mediaId,
        'durationMs': durationMs,
        if (size != null) 'size': size,
        'mimeType': mimeType,
      };

  @override
  bool operator ==(Object other) =>
      other is VoicePayload &&
      other.mediaId == mediaId &&
      other.durationMs == durationMs &&
      other.size == size &&
      other.mimeType == mimeType;

  @override
  int get hashCode => Object.hash(MessageType.voice, mediaId, durationMs, size, mimeType);

  @override
  String toString() => 'VoicePayload($mediaId, ${durationMs}ms)';
}

/// 任意文件。
class FilePayload extends MessagePayload {
  FilePayload({
    required this.mediaId,
    required this.name,
    required this.size,
    this.mimeType = 'application/octet-stream',
  }) {
    if (mediaId.trim().isEmpty) {
      throw ProtocolException('mediaId 不能为空', field: 'mediaId');
    }
    if (name.trim().isEmpty) {
      throw ProtocolException('文件名不能为空', field: 'name');
    }
    if (size < 0) {
      throw ProtocolException('文件大小不能为负', field: 'size');
    }
  }

  factory FilePayload.fromJson(Map<String, Object?> json) => FilePayload(
        mediaId: requireNonEmptyString(json, 'mediaId'),
        name: requireNonEmptyString(json, 'name'),
        size: requireInt(json, 'size'),
        mimeType: optionalString(json, 'mimeType') ?? 'application/octet-stream',
      );

  final String mediaId;
  final String name;
  final int size;
  final String mimeType;

  @override
  MessageType get type => MessageType.file;

  @override
  Map<String, Object?> toJson() => {
        'mediaId': mediaId,
        'name': name,
        'size': size,
        'mimeType': mimeType,
      };

  @override
  bool operator ==(Object other) =>
      other is FilePayload &&
      other.mediaId == mediaId &&
      other.name == name &&
      other.size == size &&
      other.mimeType == mimeType;

  @override
  int get hashCode => Object.hash(MessageType.file, mediaId, name, size, mimeType);

  @override
  String toString() => 'FilePayload($name, $size bytes)';
}

/// 表情包 / 贴纸。
class StickerPayload extends MessagePayload {
  StickerPayload({required this.stickerId, this.packId}) {
    if (stickerId.trim().isEmpty) {
      throw ProtocolException('stickerId 不能为空', field: 'stickerId');
    }
  }

  factory StickerPayload.fromJson(Map<String, Object?> json) => StickerPayload(
        stickerId: requireNonEmptyString(json, 'stickerId'),
        packId: optionalString(json, 'packId'),
      );

  final String stickerId;
  final String? packId;

  @override
  MessageType get type => MessageType.sticker;

  @override
  Map<String, Object?> toJson() => {
        'stickerId': stickerId,
        if (packId != null) 'packId': packId,
      };

  @override
  bool operator ==(Object other) =>
      other is StickerPayload && other.stickerId == stickerId && other.packId == packId;

  @override
  int get hashCode => Object.hash(MessageType.sticker, stickerId, packId);

  @override
  String toString() => 'StickerPayload($stickerId)';
}

/// 系统提示（配对成功、上线/下线、通话结束等）。
class SystemPayload extends MessagePayload {
  SystemPayload(this.text, {this.code})
      : assert(code == null || code != '');

  factory SystemPayload.fromJson(Map<String, Object?> json) => SystemPayload(
        requireString(json, 'text'),
        code: optionalString(json, 'code'),
      );

  final String text;

  /// 机器可读的原因码，如 `paired`、`peer-offline`。
  final String? code;

  @override
  MessageType get type => MessageType.system;

  @override
  Map<String, Object?> toJson() => {
        'text': text,
        if (code != null) 'code': code,
      };

  @override
  bool operator ==(Object other) =>
      other is SystemPayload && other.text == text && other.code == code;

  @override
  int get hashCode => Object.hash(MessageType.system, text, code);

  @override
  String toString() => 'SystemPayload($text)';
}

/// 通话信令所处的阶段。
enum CallPhase {
  offer('offer'),
  answer('answer'),
  ice('ice');

  const CallPhase(this.wireName);
  final String wireName;

  static CallPhase fromWire(String value) {
    for (final phase in CallPhase.values) {
      if (phase.wireName == value) return phase;
    }
    throw ProtocolException('未知通话阶段: $value', field: 'phase');
  }
}

/// 通话信令载荷：SDP offer/answer 与 ICE candidate。
class CallPayload extends MessagePayload {
  CallPayload({
    required this.callId,
    required this.phase,
    this.sdp,
    this.candidate,
  }) {
    if (callId.trim().isEmpty) {
      throw ProtocolException('callId 不能为空', field: 'callId');
    }
    if (phase != CallPhase.ice && (sdp == null || sdp!.trim().isEmpty)) {
      throw ProtocolException('offer/answer 必须带 sdp', field: 'sdp');
    }
    if (phase == CallPhase.ice && (candidate == null || candidate!.trim().isEmpty)) {
      throw ProtocolException('ice 必须带 candidate', field: 'candidate');
    }
  }

  factory CallPayload.fromJson(MessageType type, Map<String, Object?> json) {
    return CallPayload(
      callId: requireNonEmptyString(json, 'callId'),
      phase: CallPhase.fromWire(requireString(json, 'phase')),
      sdp: optionalString(json, 'sdp'),
      candidate: optionalString(json, 'candidate'),
    );
  }

  final String callId;
  final CallPhase phase;
  final String? sdp;
  final String? candidate;

  @override
  MessageType get type => switch (phase) {
        CallPhase.offer => MessageType.callOffer,
        CallPhase.answer => MessageType.callAnswer,
        CallPhase.ice => MessageType.callIce,
      };

  @override
  Map<String, Object?> toJson() => {
        'callId': callId,
        'phase': phase.wireName,
        if (sdp != null) 'sdp': sdp,
        if (candidate != null) 'candidate': candidate,
      };

  @override
  bool operator ==(Object other) =>
      other is CallPayload &&
      other.callId == callId &&
      other.phase == phase &&
      other.sdp == sdp &&
      other.candidate == candidate;

  @override
  int get hashCode => Object.hash(MessageType.callOffer, callId, phase, sdp, candidate);

  @override
  String toString() => 'CallPayload($callId, ${phase.wireName})';
}
