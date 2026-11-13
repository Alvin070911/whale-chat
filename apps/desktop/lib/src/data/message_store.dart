import 'dart:convert';
import 'dart:io';

import 'package:sqlite3/sqlite3.dart';
import 'package:whale_protocol/whale_protocol.dart';

/// 一对一的已配对设备。
class Peer {
  const Peer({
    required this.deviceId,
    required this.name,
    required this.publicKeyBase64,
    required this.pairedAt,
  });

  final String deviceId;
  final String name;
  final String publicKeyBase64;
  final int pairedAt;

  Map<String, Object?> toJson() => {
        'deviceId': deviceId,
        'name': name,
        'publicKey': publicKeyBase64,
        'pairedAt': pairedAt,
      };
}

/// 媒体索引（文件本体按 id 存在 media 目录）。
class MediaRecord {
  const MediaRecord({
    required this.id,
    required this.name,
    required this.mime,
    required this.size,
  });

  final String id;
  final String name;
  final String mime;
  final int size;
}

/// 桌面端的 SQLite 存储：消息、配对设备、媒体索引。
class MessageStore {
  MessageStore._(this._db);

  final Database _db;

  static MessageStore open(String path) {
    Directory(File(path).parent.path).createSync(recursive: true);
    final db = sqlite3.open(path);
    db.execute('PRAGMA journal_mode = WAL;');
    db.execute(r'''
      CREATE TABLE IF NOT EXISTS messages (
        id TEXT PRIMARY KEY,
        chat_id TEXT NOT NULL,
        sender TEXT NOT NULL,
        ts INTEGER NOT NULL,
        seq INTEGER NOT NULL,
        type TEXT NOT NULL,
        payload TEXT NOT NULL,
        reply_to TEXT,
        status TEXT NOT NULL,
        local_path TEXT
      );
    ''');
    db.execute('CREATE UNIQUE INDEX IF NOT EXISTS idx_messages_seq ON messages(seq);');
    // 老库里聊天会话叫 'main'，现在统一成 'chat'（会话拆分之前的历史消息）。
    try {
      db.execute("UPDATE messages SET chat_id = 'chat' WHERE chat_id = 'main'");
    } catch (_) {}
    // 老库补 reasoning 列（失败说明已经加过了）
    try {
      db.execute('ALTER TABLE messages ADD COLUMN reasoning TEXT');
    } catch (_) {}
    db.execute(r'''
      CREATE TABLE IF NOT EXISTS conversations (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        kind TEXT NOT NULL,
        role TEXT NOT NULL DEFAULT '',
        updated_at INTEGER NOT NULL DEFAULT 0
      );
    ''');
    db.execute(r'''
      CREATE TABLE IF NOT EXISTS peers (
        device_id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        public_key TEXT NOT NULL,
        paired_at INTEGER NOT NULL
      );
    ''');
    db.execute(r'''
      CREATE TABLE IF NOT EXISTS media (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        mime TEXT NOT NULL,
        size INTEGER NOT NULL
      );
    ''');
    db.execute(r'''
      CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    ''');
    return MessageStore._(db);
  }

  void close() => _db.close();

  // ---------- meta ----------

  String? getMeta(String key) {
    final rows = _db.select('SELECT value FROM meta WHERE key = ?', [key]);
    return rows.isEmpty ? null : rows.first['value'] as String;
  }

  void setMeta(String key, String value) {
    _db.execute(
      'INSERT INTO meta(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
      [key, value],
    );
  }

  // ---------- messages ----------

  int maxSeq() {
    final rows = _db.select('SELECT MAX(seq) AS m FROM messages');
    final value = rows.first['m'];
    return value is int ? value : 0;
  }

  void insert(WhaleMessage message) {
    _db.execute(
      'INSERT OR REPLACE INTO messages(id, chat_id, sender, ts, seq, type, payload, reply_to, status, reasoning) '
      'VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [
        message.id,
        message.chatId,
        message.sender,
        message.ts,
        message.seq,
        message.type.wireName,
        jsonEncode(message.payload.toJson()),
        message.replyTo,
        message.status.wireName,
        message.reasoning,
      ],
    );
  }

  List<WhaleMessage> recent({int limit = 200}) {
    final rows = _db.select(
      'SELECT * FROM messages ORDER BY seq DESC LIMIT ?',
      [limit],
    );
    return rows.map(_rowToMessage).toList().reversed.toList(growable: false);
  }

  List<WhaleMessage> after(int seq, {int limit = 200}) {
    final rows = _db.select(
      'SELECT * FROM messages WHERE seq > ? ORDER BY seq ASC LIMIT ?',
      [seq, limit],
    );
    return rows.map(_rowToMessage).toList(growable: false);
  }

  List<WhaleMessage> search(String query, {int limit = 100}) {
    final like = '%${query.replaceAll('%', r'\%').replaceAll('_', r'\_')}%';
    final rows = _db.select(
      "SELECT * FROM messages WHERE payload LIKE ? ESCAPE '\\' ORDER BY seq DESC LIMIT ?",
      [like, limit],
    );
    return rows.map(_rowToMessage).toList(growable: false);
  }

  void updateStatus(String id, MessageStatus status) {
    _db.execute('UPDATE messages SET status = ? WHERE id = ?', [status.wireName, id]);
  }

  void markAllRead() {
    _db.execute("UPDATE messages SET status = 'read' WHERE sender = 'mobile' AND status != 'read'");
  }

  void delete(String id) {
    _db.execute('DELETE FROM messages WHERE id = ?', [id]);
  }

  WhaleMessage _rowToMessage(Row row) {
    final type = MessageType.fromWire(row['type']);
    return WhaleMessage(
      id: row['id'] as String,
      chatId: row['chat_id'] as String,
      sender: row['sender'] as String,
      ts: row['ts'] as int,
      seq: row['seq'] as int,
      replyTo: row['reply_to'] as String?,
      status: MessageStatus.fromWire(row['status']),
      reasoning: row['reasoning'] as String?,
      payload: MessagePayload.fromJson(
        type,
        jsonDecode(row['payload'] as String) as Map<String, Object?>,
      ),
    );
  }

  // ---------- conversations ----------

  List<ConversationInfo> conversations() {
    final rows = _db.select('SELECT * FROM conversations ORDER BY kind DESC, updated_at DESC');
    return rows
        .map((row) => ConversationInfo(
              id: row['id'] as String,
              title: row['title'] as String,
              kind: ConversationKind.fromWire(row['kind']),
              role: row['role'] as String,
              updatedAt: row['updated_at'] as int,
            ))
        .toList(growable: false);
  }

  void saveConversation(ConversationInfo info) {
    _db.execute(
      'INSERT INTO conversations(id, title, kind, role, updated_at) VALUES(?, ?, ?, ?, ?) '
      'ON CONFLICT(id) DO UPDATE SET title = excluded.title, role = excluded.role, updated_at = excluded.updated_at',
      [info.id, info.title, info.kind.wireName, info.role, info.updatedAt],
    );
  }

  void touchConversation(String id, int updatedAt) {
    _db.execute('UPDATE conversations SET updated_at = ? WHERE id = ?', [updatedAt, id]);
  }

  void deleteConversation(String id) {
    _db.execute('DELETE FROM messages WHERE chat_id = ?', [id]);
    _db.execute('DELETE FROM conversations WHERE id = ?', [id]);
  }

  List<WhaleMessage> messagesOf(String chatId, {int limit = 300}) {
    final rows = _db.select(
      'SELECT * FROM messages WHERE chat_id = ? ORDER BY seq DESC LIMIT ?',
      [chatId, limit],
    );
    return rows.map(_rowToMessage).toList().reversed.toList(growable: false);
  }

  // ---------- peers ----------

  Peer? getPeer() {
    final rows = _db.select('SELECT * FROM peers ORDER BY paired_at DESC LIMIT 1');
    if (rows.isEmpty) return null;
    final row = rows.first;
    return Peer(
      deviceId: row['device_id'] as String,
      name: row['name'] as String,
      publicKeyBase64: row['public_key'] as String,
      pairedAt: row['paired_at'] as int,
    );
  }

  void savePeer(Peer peer) {
    _db.execute('DELETE FROM peers');
    _db.execute(
      'INSERT INTO peers(device_id, name, public_key, paired_at) VALUES(?, ?, ?, ?)',
      [peer.deviceId, peer.name, peer.publicKeyBase64, peer.pairedAt],
    );
  }

  void clearPeer() => _db.execute('DELETE FROM peers');

  // ---------- media ----------

  void saveMedia(MediaRecord record) {
    _db.execute(
      'INSERT OR REPLACE INTO media(id, name, mime, size) VALUES(?, ?, ?, ?)',
      [record.id, record.name, record.mime, record.size],
    );
  }

  MediaRecord? getMedia(String id) {
    final rows = _db.select('SELECT * FROM media WHERE id = ?', [id]);
    if (rows.isEmpty) return null;
    final row = rows.first;
    return MediaRecord(
      id: row['id'] as String,
      name: row['name'] as String,
      mime: row['mime'] as String,
      size: row['size'] as int,
    );
  }
}
