import 'errors.dart';
import 'json.dart';
import 'payload.dart';

/// 消息状态机：本机已提交 → 已进服务器 → 对端已收 → 对端已读；失败单独标记。
enum MessageStatus {
  sending('sending'),
  sent('sent'),
  delivered('delivered'),
  read('read'),
  failed('failed');

  const MessageStatus(this.wireName);
  final String wireName;

  static MessageStatus fromWire(Object? value) {
    if (value is String) {
      for (final status in MessageStatus.values) {
        if (status.wireName == value) return status;
      }
    }
    throw ProtocolException('未知消息状态: $value', field: 'status');
  }
}

/// 发送方标识约定。PC 侧的 DSH 回复也走 [pc]，需要区分时看 [WhaleMessage.sender] 的具体值。
abstract final class MessageSenders {
  static const String pc = 'pc';
  static const String mobile = 'mobile';
  static const String dsh = 'dsh';
}

/// 一条聊天消息，两端 SQLite 都按这个结构落库。
///
/// [seq] 由 PC 主机统一分配、在单个会话内单调递增，手机靠它做增量同步与去重。
class WhaleMessage {
  WhaleMessage({
    required this.id,
    required this.chatId,
    required this.sender,
    required this.ts,
    required this.seq,
    required this.payload,
    this.replyTo,
    this.status = MessageStatus.sent,
    this.reasoning,
  }) {
    if (id.trim().isEmpty) {
      throw const ProtocolException('消息 id 不能为空', field: 'id');
    }
    if (chatId.trim().isEmpty) {
      throw const ProtocolException('chatId 不能为空', field: 'chatId');
    }
    if (sender.trim().isEmpty) {
      throw const ProtocolException('sender 不能为空', field: 'sender');
    }
    if (ts <= 0) {
      throw const ProtocolException('ts 必须是正数毫秒时间戳', field: 'ts');
    }
    if (seq < 0) {
      throw const ProtocolException('seq 不能为负', field: 'seq');
    }
    if (replyTo != null && replyTo!.trim().isEmpty) {
      throw const ProtocolException('replyTo 不能是空字符串', field: 'replyTo');
    }
  }

  factory WhaleMessage.fromJson(Map<String, Object?> json) {
    final type = MessageType.fromWire(json['type']);
    return WhaleMessage(
      id: requireNonEmptyString(json, 'id'),
      chatId: requireNonEmptyString(json, 'chatId'),
      sender: requireNonEmptyString(json, 'sender'),
      ts: requireInt(json, 'ts'),
      seq: requireInt(json, 'seq'),
      replyTo: optionalString(json, 'replyTo'),
      status: json.containsKey('status')
          ? MessageStatus.fromWire(json['status'])
          : MessageStatus.sent,
      reasoning: optionalString(json, 'reasoning'),
      payload: MessagePayload.fromJson(
        type,
        asJsonObject(json['payload'], field: 'payload'),
      ),
    );
  }

  final String id;

  /// 第一版固定为 `main`（1 对 1），保留字段为后续群聊留口。
  final String chatId;

  /// 见 [MessageSenders]。
  final String sender;

  /// 毫秒时间戳。
  final int ts;

  /// 会话内序号，PC 分配。
  final int seq;

  /// 引用回复的消息 id。
  final String? replyTo;

  final MessageStatus status;

  final MessagePayload payload;

  /// AI 的思考过程（DeepSeek Harness 的 reasoning），可空。
  final String? reasoning;

  /// 消息类型，等同于 `payload.type`。
  MessageType get type => payload.type;

  bool get isCallSignal => type.isCallSignal;

  Map<String, Object?> toJson() => {
        'id': id,
        'chatId': chatId,
        'sender': sender,
        'ts': ts,
        'seq': seq,
        if (replyTo != null) 'replyTo': replyTo,
        'status': status.wireName,
        if (reasoning != null && reasoning!.isNotEmpty) 'reasoning': reasoning,
        'type': type.wireName,
        'payload': payload.toJson(),
      };

  WhaleMessage copyWith({
    String? id,
    String? chatId,
    String? sender,
    int? ts,
    int? seq,
    String? replyTo,
    MessageStatus? status,
    MessagePayload? payload,
    String? reasoning,
  }) {
    return WhaleMessage(
      id: id ?? this.id,
      chatId: chatId ?? this.chatId,
      sender: sender ?? this.sender,
      ts: ts ?? this.ts,
      seq: seq ?? this.seq,
      replyTo: replyTo ?? this.replyTo,
      status: status ?? this.status,
      payload: payload ?? this.payload,
      reasoning: reasoning ?? this.reasoning,
    );
  }

  @override
  bool operator ==(Object other) =>
      other is WhaleMessage &&
      other.id == id &&
      other.chatId == chatId &&
      other.sender == sender &&
      other.ts == ts &&
      other.seq == seq &&
      other.replyTo == replyTo &&
      other.status == status &&
      other.payload == payload &&
      other.reasoning == reasoning;

  @override
  int get hashCode =>
      Object.hash(id, chatId, sender, ts, seq, replyTo, status, payload, reasoning);

  @override
  String toString() =>
      'WhaleMessage(id: $id, seq: $seq, sender: $sender, type: ${type.wireName})';
}
