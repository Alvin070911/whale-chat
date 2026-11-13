import 'json.dart';

/// 会话类型：普通聊天（人和人/跨设备传文件）和 AI 对话。
enum ConversationKind {
  chat('chat'),
  ai('ai');

  const ConversationKind(this.wireName);
  final String wireName;

  static ConversationKind fromWire(Object? value) {
    if (value is String) {
      for (final kind in ConversationKind.values) {
        if (kind.wireName == value) return kind;
      }
    }
    throw ArgumentError('未知会话类型: $value');
  }
}

/// 一个会话（聊天 or 某个 AI 角色）。
class ConversationInfo {
  const ConversationInfo({
    required this.id,
    required this.title,
    required this.kind,
    this.role = '',
    this.updatedAt = 0,
  });

  final String id;
  final String title;
  final ConversationKind kind;

  /// AI 会话的角色/任务说明（朋友、老婆这种），普通聊天为空。
  final String role;

  /// 最近一条消息的时间戳，用来排序。
  final int updatedAt;

  factory ConversationInfo.fromJson(Map<String, Object?> json) {
    return ConversationInfo(
      id: requireNonEmptyString(json, 'id'),
      title: requireString(json, 'title'),
      kind: ConversationKind.fromWire(json['kind']),
      role: optionalString(json, 'role') ?? '',
      updatedAt: optionalInt(json, 'updatedAt') ?? 0,
    );
  }

  Map<String, Object?> toJson() => {
        'id': id,
        'title': title,
        'kind': kind.wireName,
        if (role.isNotEmpty) 'role': role,
        'updatedAt': updatedAt,
      };

  ConversationInfo copyWith({String? title, String? role, int? updatedAt}) {
    return ConversationInfo(
      id: id,
      title: title ?? this.title,
      kind: kind,
      role: role ?? this.role,
      updatedAt: updatedAt ?? this.updatedAt,
    );
  }

  @override
  bool operator ==(Object other) =>
      other is ConversationInfo &&
      other.id == id &&
      other.title == title &&
      other.kind == kind &&
      other.role == role &&
      other.updatedAt == updatedAt;

  @override
  int get hashCode => Object.hash(id, title, kind, role, updatedAt);

  @override
  String toString() => 'ConversationInfo($id, $title, ${kind.wireName})';
}
