import 'dart:convert';
import 'dart:io';

import 'package:path/path.dart' as p;
import 'package:sqlite3/sqlite3.dart';
import 'package:whale_protocol/whale_protocol.dart';

/// 手机端 SQLite：只存消息本体，媒体按需从 PC 拉。
class MobileStore {
  MobileStore._(this._db);

  final Database _db;

  static MobileStore open(String directory) {
    Directory(directory).createSync(recursive: true);
    final db = sqlite3.open(p.join(directory, 'messages.db'));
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
        reasoning TEXT
      );
    ''');
    try {
      db.execute('ALTER TABLE messages ADD COLUMN reasoning TEXT');
    } catch (_) {}
    try {
      db.execute("UPDATE messages SET chat_id = 'chat' WHERE chat_id = 'main'");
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
    return MobileStore._(db);
  }

  void close() => _db.dispose();

  int maxSeq() {
    final rows = _db.select('SELECT MAX(seq) AS m FROM messages WHERE seq > 0');
    final value = rows.first['m'];
    return value is int ? value : 0;
  }

  void upsert(WhaleMessage message) {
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

  void updateSeqAndStatus(String id, int seq, MessageStatus status) {
    _db.execute('UPDATE messages SET seq = ?, status = ? WHERE id = ?', [
      seq,
      status.wireName,
      id,
    ]);
  }

  void updateStatus(String id, MessageStatus status) {
    _db.execute('UPDATE messages SET status = ? WHERE id = ?', [
      status.wireName,
      id,
    ]);
  }

  void updateMediaMessage(String id, MessagePayload payload) {
    _db.execute('UPDATE messages SET payload = ? WHERE id = ?', [
      jsonEncode(payload.toJson()),
      id,
    ]);
  }

  void delete(String id) => _db.execute('DELETE FROM messages WHERE id = ?', [id]);

  List<WhaleMessage> recent({int limit = 300}) {
    final rows = _db.select(
      'SELECT * FROM messages ORDER BY seq ASC, ts ASC LIMIT ?',
      [limit],
    );
    return rows.map(_row).toList(growable: false);
  }

  List<WhaleMessage> search(String query, {int limit = 100}) {
    final rows = _db.select(
      'SELECT * FROM messages WHERE payload LIKE ? ORDER BY ts DESC LIMIT ?',
      ['%$query%', limit],
    );
    return rows.map(_row).toList(growable: false);
  }

  void saveConversation(ConversationInfo info) {
    _db.execute(
      'INSERT INTO conversations(id, title, kind, role, updated_at) VALUES(?, ?, ?, ?, ?) '
      'ON CONFLICT(id) DO UPDATE SET title = excluded.title, role = excluded.role, updated_at = excluded.updated_at',
      [info.id, info.title, info.kind.wireName, info.role, info.updatedAt],
    );
  }

  void clearConversations() => _db.execute('DELETE FROM conversations');

  List<ConversationInfo> conversations() {
    final rows = _db.select('SELECT * FROM conversations');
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

  WhaleMessage? byId(String id) {
    final rows = _db.select('SELECT * FROM messages WHERE id = ?', [id]);
    return rows.isEmpty ? null : _row(rows.first);
  }

  WhaleMessage _row(Row row) {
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
}
