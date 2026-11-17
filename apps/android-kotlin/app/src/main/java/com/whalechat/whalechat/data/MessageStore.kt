package com.whalechat.whalechat.data

import android.content.ContentValues
import android.content.Context
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteOpenHelper
import com.whalechat.whalechat.protocol.ChatMessage
import com.whalechat.whalechat.protocol.ConversationInfo
import com.whalechat.whalechat.protocol.Wire
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonObject

/** 手机本地 SQLite：聊过的消息和会话列表，断网也能看。 */
class MessageStore(context: Context) : SQLiteOpenHelper(context, "whalechat.db", null, 2) {

    override fun onCreate(db: SQLiteDatabase) {
        db.execSQL(
            """
            CREATE TABLE IF NOT EXISTS messages (
                id TEXT PRIMARY KEY,
                chat_id TEXT NOT NULL,
                sender TEXT NOT NULL,
                ts INTEGER NOT NULL,
                seq INTEGER NOT NULL,
                type TEXT NOT NULL,
                payload TEXT NOT NULL,
                status TEXT NOT NULL,
                reasoning TEXT,
                reply_to TEXT,
                sender_id TEXT
            )
            """.trimIndent(),
        )
        runCatching { db.execSQL("ALTER TABLE messages ADD COLUMN sender_id TEXT") }
        db.execSQL("CREATE INDEX IF NOT EXISTS idx_messages_seq ON messages(seq)")
        db.execSQL(
            """
            CREATE TABLE IF NOT EXISTS conversations (
                id TEXT PRIMARY KEY,
                title TEXT NOT NULL,
                kind TEXT NOT NULL,
                role TEXT NOT NULL DEFAULT '',
                updated_at INTEGER NOT NULL DEFAULT 0
            )
            """.trimIndent(),
        )
    }

    override fun onUpgrade(db: SQLiteDatabase, oldVersion: Int, newVersion: Int) {
        // v1 → v2：消息加 sender_id（装扮要按发送者归因）
        if (oldVersion < 2) {
            runCatching { db.execSQL("ALTER TABLE messages ADD COLUMN sender_id TEXT") }
        }
    }

    fun upsert(message: ChatMessage) {
        val values = ContentValues().apply {
            put("id", message.id)
            put("chat_id", message.chatId)
            put("sender", message.sender)
            put("ts", message.ts)
            put("seq", message.seq)
            put("type", message.type)
            put("payload", message.payload.toString())
            put("status", message.status)
            put("reasoning", message.reasoning)
            put("reply_to", message.replyTo)
            put("sender_id", message.senderId)
        }
        writableDatabase.insertWithOnConflict("messages", null, values, SQLiteDatabase.CONFLICT_REPLACE)
    }

    fun updateStatus(id: String, status: String) {
        val values = ContentValues().apply { put("status", status) }
        writableDatabase.update("messages", values, "id = ?", arrayOf(id))
    }

    fun delete(id: String) {
        writableDatabase.delete("messages", "id = ?", arrayOf(id))
    }

    fun recent(limit: Int = 500): List<ChatMessage> = query(
        "SELECT * FROM messages ORDER BY seq DESC LIMIT $limit",
    ).reversed()

    fun messagesOf(chatId: String, limit: Int = 500): List<ChatMessage> = query(
        "SELECT * FROM messages WHERE chat_id = ? ORDER BY seq ASC LIMIT $limit",
        arrayOf(chatId),
    )

    fun search(query: String, limit: Int = 100): List<ChatMessage> {
        val like = "%" + query.replace("%", "\\%").replace("_", "\\_") + "%"
        return query("SELECT * FROM messages WHERE payload LIKE ? ORDER BY seq DESC LIMIT $limit", arrayOf(like))
    }

    fun maxSeq(): Long {
        readableDatabase.rawQuery("SELECT MAX(seq) AS m FROM messages", null).use { cursor ->
            if (cursor.moveToFirst() && !cursor.isNull(0)) return cursor.getLong(0)
        }
        return 0L
    }

    private fun query(sql: String, args: Array<String>? = null): List<ChatMessage> {
        val list = mutableListOf<ChatMessage>()
        readableDatabase.rawQuery(sql, args).use { cursor ->
            while (cursor.moveToNext()) {
                try {
                    list.add(rowToMessage(cursor))
                } catch (error: Exception) {
                    // 坏行跳过
                }
            }
        }
        return list
    }

    private fun rowToMessage(cursor: android.database.Cursor): ChatMessage {
        val payload = Wire.json.parseToJsonElement(cursor.getString(cursor.getColumnIndexOrThrow("payload")))
        return ChatMessage(
            id = cursor.getString(cursor.getColumnIndexOrThrow("id")),
            chatId = cursor.getString(cursor.getColumnIndexOrThrow("chat_id")),
            sender = cursor.getString(cursor.getColumnIndexOrThrow("sender")),
            ts = cursor.getLong(cursor.getColumnIndexOrThrow("ts")),
            seq = cursor.getLong(cursor.getColumnIndexOrThrow("seq")),
            type = cursor.getString(cursor.getColumnIndexOrThrow("type")),
            payload = payload.jsonObject as JsonObject,
            status = cursor.getString(cursor.getColumnIndexOrThrow("status")),
            reasoning = cursor.getStringOrNull("reasoning"),
            replyTo = cursor.getStringOrNull("reply_to"),
            senderId = cursor.getStringOrNull("sender_id"),
        )
    }

    private fun android.database.Cursor.getStringOrNull(column: String): String? {
        val index = getColumnIndexOrThrow(column)
        return if (isNull(index)) null else getString(index)
    }

    fun conversations(): List<ConversationInfo> {
        val list = mutableListOf<ConversationInfo>()
        readableDatabase.rawQuery("SELECT * FROM conversations ORDER BY updated_at DESC", null).use { cursor ->
            while (cursor.moveToNext()) {
                list.add(
                    ConversationInfo(
                        id = cursor.getString(cursor.getColumnIndexOrThrow("id")),
                        title = cursor.getString(cursor.getColumnIndexOrThrow("title")),
                        kind = cursor.getString(cursor.getColumnIndexOrThrow("kind")),
                        role = cursor.getString(cursor.getColumnIndexOrThrow("role")),
                        updatedAt = cursor.getLong(cursor.getColumnIndexOrThrow("updated_at")),
                    ),
                )
            }
        }
        return list
    }

    fun saveConversation(info: ConversationInfo) {
        val values = ContentValues().apply {
            put("id", info.id)
            put("title", info.title)
            put("kind", info.kind)
            put("role", info.role)
            put("updated_at", info.updatedAt)
        }
        writableDatabase.insertWithOnConflict("conversations", null, values, SQLiteDatabase.CONFLICT_REPLACE)
    }

    fun clearConversations() {
        writableDatabase.delete("conversations", null, null)
    }
}
