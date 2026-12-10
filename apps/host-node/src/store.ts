import { createRequire } from "node:module";
import {
  MessageStatus, WhaleMessage, messageFromJson, messageToJson, toMessageStatus,
} from "@whale/protocol";
import { copyFileSync, existsSync, mkdirSync, readdirSync, rmSync, statSync } from "node:fs";
import path from "node:path";

export interface Peer {
  deviceId: string;
  name: string;
  publicKeyBase64: string;
  pairedAt: number;
}

export interface SpaceComment {
  id: string;
  author: string;
  text: string;
  createdAt: number;
}

export interface SpaceMoment {
  id: string;
  author: string;
  text: string;
  images: string[];
  createdAt: number;
  likes: string[];
  comments: SpaceComment[];
}

export interface SpacePhoto {
  id: string;
  mediaId: string;
  caption: string;
  album: string;
  createdAt: number;
}

export interface SpaceNote {
  id: string;
  author: string;
  text: string;
  createdAt: number;
  /** 回复的是哪条留言（可选） */
  replyTo?: string;
}

export interface MediaRecord {
  id: string;
  name: string;
  mime: string;
  size: number;
}

type Row = Record<string, unknown>;

// 用 require 取 node:sqlite：vite/vitest 的内置模块表里还没有它，静态 import 会被当成包去解析。
const nodeRequire = createRequire(import.meta.url);
const { DatabaseSync } = nodeRequire("node:sqlite") as typeof import("node:sqlite");
type DatabaseSync = InstanceType<typeof DatabaseSync>;

/** 用户上传的自定义装饰条目。 */
export interface CustomDecoRow {
  id: string;
  kind: "bubble" | "frame" | "background" | "pendant";
  name: string;
  mediaId: string;
  meta: Record<string, unknown>;
  createdAt: number;
}

/** 日记里的一个附件（图片 / 表情包 / 文件）。 */
export interface DiaryMedia {
  mediaId: string;
  kind: "image" | "sticker" | "file" | "video";
  name?: string;
  size?: number;
}

/** 日记：两个人各写各的，一天可以有多条。 */
export interface DiaryRow {
  id: string;
  date: string;
  author: "dsh" | "pc" | string;
  text: string;
  /** 当天心情：一个短词（开心/平静/累…），空字符串表示没记 */
  mood: string;
  media: DiaryMedia[];
  createdAt: number;
}

/** diaries 表里读出来的原始行。 */
type DiaryRowRaw = {
  id: string;
  date: string;
  author: string;
  text: string;
  media: string;
  mood?: string;
  created_at: number;
};

/** diaries 行 → 对象；media 是 JSON，坏数据当空数组。 */
function diaryRow(row: {
  id: string;
  date: string;
  author: string;
  text: string;
  media: string;
  mood?: string;
  created_at: number;
}): DiaryRow {
  let media: DiaryMedia[] = [];
  try {
    const parsed = JSON.parse(row.media || "[]");
    if (Array.isArray(parsed)) {
      media = parsed.filter((item) => item && typeof item.mediaId === "string");
    }
  } catch {
    media = [];
  }
  return {
    id: row.id,
    date: row.date,
    author: row.author === "pc" ? "pc" : "dsh",
    text: row.text,
    mood: typeof row.mood === "string" ? row.mood : "",
    media,
    createdAt: row.created_at,
  };
}

function parseMembers(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw || "[]");
    return Array.isArray(parsed) ? parsed.filter((item) => typeof item === "string") : [];
  } catch {
    return [];
  }
}

function text(row: Row, key: string): string {
  const value = row[key];
  return typeof value === "string" ? value : "";
}

function nullableText(row: Row, key: string): string | undefined {
  const value = row[key];
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

function int(row: Row, key: string): number {
  const value = row[key];
  if (typeof value === "number") return value;
  if (typeof value === "bigint") return Number(value);
  return 0;
}

function nullableInt(row: Row, key: string): number | undefined {
  const value = row[key];
  if (typeof value === "number" && value > 0) return value;
  if (typeof value === "bigint" && value > 0) return Number(value);
  return undefined;
}

/** 会话里存的 JSON 单元格：解析失败一律当没填。 */
function parseJsonCell(raw: unknown): Record<string, unknown> | null {
  if (typeof raw !== "string" || raw.trim() === "") return null;
  try {
    const value = JSON.parse(raw) as unknown;
    if (!value || typeof value !== "object" || Array.isArray(value)) return null;
    return value as Record<string, unknown>;
  } catch {
    return null;
  }
}

function parseBehaviorCell(raw: unknown): { behavior?: Record<string, number | undefined> } | null {
  const value = parseJsonCell(raw);
  if (!value) return null;
  const numbers: Record<string, number> = {};
  for (const [key, item] of Object.entries(value)) {
    if (typeof item === "number" && Number.isFinite(item)) numbers[key] = item;
  }
  return Object.keys(numbers).length ? { behavior: numbers } : null;
}

function parseVoiceCell(raw: unknown): { voice?: { mode?: "rvc" | "gpt"; id?: string; coverId?: string } } | null {
  const value = parseJsonCell(raw);
  if (!value) return null;
  const voice: { mode?: "rvc" | "gpt"; id?: string; coverId?: string } = {};
  if (value.mode === "rvc" || value.mode === "gpt") voice.mode = value.mode;
  if (typeof value.id === "string" && value.id.trim()) voice.id = value.id.trim();
  if (typeof value.coverId === "string" && value.coverId.trim()) voice.coverId = value.coverId.trim();
  return Object.keys(voice).length ? { voice } : null;
}

/** SQLite 存储：消息、会话、配对设备、媒体索引。表结构与 Flutter 版一致。 */
export class MessageStore {
  private constructor(
    private readonly db: DatabaseSync,
    private readonly dbPath: string,
  ) {}

  static open(dbPath: string): MessageStore {
    mkdirSync(path.dirname(dbPath), { recursive: true });
    const db = new DatabaseSync(dbPath);
    db.exec("PRAGMA journal_mode = WAL;");
    db.exec(`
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
    `);
    db.exec("CREATE UNIQUE INDEX IF NOT EXISTS idx_messages_seq ON messages(seq);");
    try {
      db.exec("UPDATE messages SET chat_id = 'chat' WHERE chat_id = 'main'");
    } catch {
      // 老库可能没有 messages 表
    }
    try {
      db.exec("ALTER TABLE messages ADD COLUMN reasoning TEXT");
    } catch {
      // 已经有了
    }
    db.exec(`
      CREATE TABLE IF NOT EXISTS conversations (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        kind TEXT NOT NULL,
        role TEXT NOT NULL DEFAULT '',
        updated_at INTEGER NOT NULL DEFAULT 0,
        members TEXT NOT NULL DEFAULT '[]',
      announce TEXT NOT NULL DEFAULT ''
      );
    `);
    try {
      db.exec("ALTER TABLE messages ADD COLUMN sender_id TEXT");
    } catch {
      // 已经有了
    }
    try {
      db.exec("ALTER TABLE messages ADD COLUMN edited_at INTEGER");
    } catch {
      // 已经有了
    }
    try {
      try { db.exec("ALTER TABLE guestbook ADD COLUMN reply_to TEXT"); } catch { /* 已有 */ }
    try { db.exec("ALTER TABLE conversations ADD COLUMN announce TEXT NOT NULL DEFAULT ''"); } catch { /* 已有 */ }
    db.exec("ALTER TABLE conversations ADD COLUMN members TEXT NOT NULL DEFAULT '[]'");
    } catch {
      // 老库已经有这一列
    }
    // 本对话自己的设置（拟人行为 / 音色）：空 = 跟随全局
    try {
      db.exec("ALTER TABLE conversations ADD COLUMN behavior TEXT NOT NULL DEFAULT ''");
    } catch {
      // 已有
    }
    try {
      db.exec("ALTER TABLE conversations ADD COLUMN voice TEXT NOT NULL DEFAULT ''");
    } catch {
      // 已有
    }
    db.exec(`
      CREATE TABLE IF NOT EXISTS message_acks (
        message_id TEXT NOT NULL,
        device_id TEXT NOT NULL,
        status TEXT NOT NULL,
        at INTEGER NOT NULL,
        PRIMARY KEY (message_id, device_id)
      );
      CREATE TABLE IF NOT EXISTS peers (
        device_id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        public_key TEXT NOT NULL,
        paired_at INTEGER NOT NULL
      );
    `);
    db.exec(`
      CREATE TABLE IF NOT EXISTS media (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        mime TEXT NOT NULL,
        size INTEGER NOT NULL
      );
    `);
    // ---- 空间：说说 / 相册 / 留言 ----
    db.exec(`
      CREATE TABLE IF NOT EXISTS moments (
        id TEXT PRIMARY KEY,
        author TEXT NOT NULL,
        text TEXT NOT NULL,
        images TEXT NOT NULL DEFAULT '[]',
        created_at INTEGER NOT NULL
      );
    `);
    db.exec("CREATE INDEX IF NOT EXISTS idx_moments_time ON moments(created_at);");
    db.exec(`
      CREATE TABLE IF NOT EXISTS moment_likes (
        moment_id TEXT NOT NULL,
        author TEXT NOT NULL,
        PRIMARY KEY (moment_id, author)
      );
    `);
    db.exec(`
      CREATE TABLE IF NOT EXISTS space_visits (
  id TEXT PRIMARY KEY,
  visitor TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_visits_time ON space_visits(created_at);
CREATE TABLE IF NOT EXISTS moment_comments (
        id TEXT PRIMARY KEY,
        moment_id TEXT NOT NULL,
        author TEXT NOT NULL,
        text TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );
    `);
    db.exec("CREATE INDEX IF NOT EXISTS idx_comments_moment ON moment_comments(moment_id);");
    db.exec(`
      CREATE TABLE IF NOT EXISTS photos (
        id TEXT PRIMARY KEY,
        media_id TEXT NOT NULL,
        caption TEXT NOT NULL DEFAULT '',
        album TEXT NOT NULL DEFAULT '默认',
        created_at INTEGER NOT NULL
      );
    `);
    db.exec(`
      CREATE TABLE IF NOT EXISTS guestbook (
        id TEXT PRIMARY KEY,
        author TEXT NOT NULL,
        text TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );
    `);
    db.exec("CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);");
    db.exec(`
      CREATE TABLE IF NOT EXISTS stickers (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      media_id TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS deco_custom (
      id TEXT PRIMARY KEY,
      kind TEXT NOT NULL,
      name TEXT NOT NULL,
      media_id TEXT NOT NULL,
      meta TEXT NOT NULL DEFAULT '{}',
      created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS avatars (
        owner_id TEXT PRIMARY KEY,
        media_id TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );
    `);
    db.exec(`
      CREATE TABLE IF NOT EXISTS decorations (
        owner_id TEXT PRIMARY KEY,
        selection TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );
    `);
    // 老版本一天只能一篇（date 主键）；新版按作者分开写，先把老表迁过来
    const diaryColumns = (db.prepare("PRAGMA table_info(diaries)").all() as { name: string }[]).map((row) => row.name);
    if (diaryColumns.length > 0 && !diaryColumns.includes("id")) {
      db.exec("ALTER TABLE diaries RENAME TO diaries_legacy;");
      db.exec(`
        CREATE TABLE diaries (
          id TEXT PRIMARY KEY,
          date TEXT NOT NULL,
          author TEXT NOT NULL DEFAULT 'dsh',
          text TEXT NOT NULL,
          media TEXT NOT NULL DEFAULT '[]',
          created_at INTEGER NOT NULL
        );
      `);
      db.exec(
        "INSERT INTO diaries(id, date, author, text, media, created_at) " +
          "SELECT 'diary_' || date, date, 'dsh', text, '[]', created_at FROM diaries_legacy",
      );
      db.exec("DROP TABLE diaries_legacy;");
    }
    db.exec(`
      CREATE TABLE IF NOT EXISTS diaries (
        id TEXT PRIMARY KEY,
        date TEXT NOT NULL,
        author TEXT NOT NULL DEFAULT 'dsh',
        text TEXT NOT NULL,
        media TEXT NOT NULL DEFAULT '[]',
        created_at INTEGER NOT NULL
      );
    `);
    // 每天的心情：老库没有这一列就补上（空 = 没记）
    try {
      db.exec("ALTER TABLE diaries ADD COLUMN mood TEXT NOT NULL DEFAULT ''");
    } catch {
      // 已经有了
    }
    db.exec("CREATE INDEX IF NOT EXISTS idx_diaries_date ON diaries(date);");
    return new MessageStore(db, dbPath);
  }

  /** 完整性自检：返回 "ok" 或 SQLite 给出的原因。 */
  integrityCheck(): string {
    try {
      const rows = this.db.prepare("PRAGMA integrity_check").all() as Row[];
      const first = rows[0];
      return first ? text(first, "integrity_check") || "unknown" : "unknown";
    } catch (error) {
      return "error: " + (error instanceof Error ? error.message : String(error));
    }
  }

  /** 目录里已有的备份，按时间从新到旧。 */
  listBackups(dir: string): { file: string; at: number; bytes: number }[] {
    if (!existsSync(dir)) return [];
    try {
      return readdirSync(dir)
        .filter((name) => name.endsWith(".db"))
        .map((name) => {
          const file = path.join(dir, name);
          const info = statSync(file);
          return { file, at: info.mtimeMs, bytes: info.size };
        })
        .sort((a, b) => b.at - a.at);
    } catch {
      return [];
    }
  }

  /**
   * 备份数据库到 dir，保留最近 keep 份。
   * 刚备份过（默认 6 小时内）就跳过，免得每次启动都写一份。
   */
  backupTo(dir: string, keep = 7, minGapMs = 6 * 3600_000): { file: string; bytes: number } | null {
    try {
      const existing = this.listBackups(dir);
      if (existing[0] && Date.now() - existing[0].at < minGapMs) return null;
      mkdirSync(dir, { recursive: true });
      // 先合并 WAL，保证复制出来的文件是完整的
      this.db.exec("PRAGMA wal_checkpoint(TRUNCATE);");
      const now = new Date();
      const stamp =
        now.getFullYear().toString() +
        String(now.getMonth() + 1).padStart(2, "0") +
        String(now.getDate()).padStart(2, "0") +
        "-" +
        String(now.getHours()).padStart(2, "0") +
        String(now.getMinutes()).padStart(2, "0") +
        String(now.getSeconds()).padStart(2, "0");
      const target = path.join(dir, "whalechat-" + stamp + ".db");
      copyFileSync(this.dbPath, target);
      const bytes = statSync(target).size;
      for (const old of this.listBackups(dir).slice(keep)) rmSync(old.file, { force: true });
      return { file: target, bytes };
    } catch {
      return null;
    }
  }

  close(): void {
    this.db.close();
  }

  getMeta(key: string): string | null {
    const row = this.db.prepare("SELECT value FROM meta WHERE key = ?").get(key) as Row | undefined;
    return row ? text(row, "value") : null;
  }

  setMeta(key: string, value: string): void {
    this.db
      .prepare("INSERT INTO meta(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
      .run(key, value);
  }
  /** 删除过的消息 id（墓碑）：手机端重连后按这个把本地残留清掉。 */
  recordDeletion(id: string): void {
    const current = this.deletedMessageIds();
    if (current.includes(id)) return;
    // 只留最近 500 条，够覆盖对端离线期间删掉的东西
    const next = [id, ...current].slice(0, 500);
    this.setMeta("deleted_ids", JSON.stringify(next));
  }

  /** 撤销删除时要把墓碑也撤掉，不然对端重连还会被删一次。 */
  forgetDeletion(id: string): void {
    const current = this.deletedMessageIds();
    if (!current.includes(id)) return;
    this.setMeta("deleted_ids", JSON.stringify(current.filter((item) => item !== id)));
  }

  deletedMessageIds(): string[] {
    const raw = this.getMeta("deleted_ids");
    if (!raw) return [];
    try {
      const parsed = JSON.parse(raw) as unknown;
      return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === "string") : [];
    } catch {
      return [];
    }
  }

  /** 装扮选择（每个 owner 一行：pc 是本机，其余是设备 id）。 */
  getDecoration(ownerId: string): string | null {
    const row = this.db.prepare("SELECT selection FROM decorations WHERE owner_id = ?").get(ownerId) as
      | { selection: string }
      | undefined;
    return row?.selection ?? null;
  }

  setDecoration(ownerId: string, selection: string): void {
    this.db
      .prepare(
        "INSERT INTO decorations (owner_id, selection, updated_at) VALUES (?, ?, ?) " +
          "ON CONFLICT(owner_id) DO UPDATE SET selection = excluded.selection, updated_at = excluded.updated_at",
      )
      .run(ownerId, selection, Date.now());
  }

  /** 所有媒体 id（含所属会话与创建时间），清理孤儿时用。 */
  listMediaIds(): { id: string; size: number }[] {
    return this.db.prepare("SELECT id, size FROM media").all() as { id: string; size: number }[];
  }

  /** 仍被引用的媒体 id：消息、头像、自定义装饰。 */
  referencedMediaIds(): Set<string> {
    const ids = new Set<string>();
    const messages = this.db.prepare("SELECT payload FROM messages").all() as { payload: string }[];
    for (const row of messages) {
      const payload = row.payload ?? "";
      for (const key of ["mediaId", "thumbMediaId"]) {
        const match = new RegExp('"' + key + '"\\s*:\\s*"([^"]+)"').exec(payload);
        if (match) ids.add(match[1]);
      }
    }
    for (const row of this.db.prepare("SELECT media_id FROM avatars").all() as { media_id: string }[]) {
      ids.add(row.media_id);
    }
    for (const row of this.db.prepare("SELECT media_id FROM deco_custom").all() as { media_id: string }[]) {
      ids.add(row.media_id);
    }
    return ids;
  }

  deleteMediaRows(ids: string[]): void {
    const statement = this.db.prepare("DELETE FROM media WHERE id = ?");
    for (const id of ids) statement.run(id);
  }

  /** 导入用：这条消息是不是已经有了。 */
  messageExists(id: string): boolean {
    return !!this.db.prepare("SELECT 1 FROM messages WHERE id = ?").get(id);
  }

  /** 导入用：按原 id / 时间戳插一条。 */
  insertImported(row: {
    id: string;
    chatId: string;
    sender: string;
    ts: number;
    type: string;
    payload: Record<string, unknown>;
  }): void {
    const seqRow = this.db.prepare("SELECT MAX(seq) AS m FROM messages").get() as { m: number | null } | undefined;
    const seq = Number(seqRow?.m ?? 0) + 1;
    this.db
      .prepare(
        "INSERT OR REPLACE INTO messages(id, chat_id, sender, ts, seq, type, payload, status) VALUES (?, ?, ?, ?, ?, ?, ?, 'sent')",
      )
      .run(row.id, row.chatId, row.sender, row.ts, seq, row.type, JSON.stringify(row.payload));
  }

  /** 表情包：按名字调用。 */
  listStickers(): { id: string; name: string; mediaId: string; createdAt: number }[] {
    const rows = this.db
      .prepare("SELECT id, name, media_id, created_at FROM stickers ORDER BY created_at ASC")
      .all() as { id: string; name: string; media_id: string; created_at: number }[];
    return rows.map((row) => ({ id: row.id, name: row.name, mediaId: row.media_id, createdAt: row.created_at }));
  }

  addSticker(row: { id: string; name: string; mediaId: string; createdAt: number }): void {
    this.db
      .prepare("INSERT INTO stickers (id, name, media_id, created_at) VALUES (?, ?, ?, ?)")
      .run(row.id, row.name, row.mediaId, row.createdAt);
  }

  removeSticker(id: string): void {
    this.db.prepare("DELETE FROM stickers WHERE id = ?").run(id);
  }

  /** 日记：按时间倒序取，两个人写的都在里面。 */
  listDiaries(limit = 200): DiaryRow[] {
    const rows = this.db
      .prepare(
        "SELECT id, date, author, text, media, mood, created_at FROM diaries ORDER BY date DESC, created_at DESC LIMIT ?",
      )
      .all(limit) as DiaryRowRaw[];
    return rows.map(diaryRow);
  }

  /** 某一天的所有日记（两个人的都算）。 */
  diariesOfDate(date: string): DiaryRow[] {
    const rows = this.db
      .prepare(
        "SELECT id, date, author, text, media, mood, created_at FROM diaries WHERE date = ? ORDER BY created_at ASC",
      )
      .all(date) as DiaryRowRaw[];
    return rows.map(diaryRow);
  }

  getDiary(id: string): DiaryRow | null {
    const row = this.db
      .prepare("SELECT id, date, author, text, media, mood, created_at FROM diaries WHERE id = ?")
      .get(id) as DiaryRowRaw | undefined;
    return row ? diaryRow(row) : null;
  }

  addDiary(row: {
    id: string;
    date: string;
    author: string;
    text: string;
    media: DiaryMedia[];
    mood?: string;
    createdAt: number;
  }): DiaryRow {
    this.db
      .prepare("INSERT INTO diaries(id, date, author, text, media, mood, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
      .run(row.id, row.date, row.author, row.text, JSON.stringify(row.media ?? []), row.mood ?? "", row.createdAt);
    return this.getDiary(row.id) as DiaryRow;
  }

  removeDiary(id: string): boolean {
    const info = this.db.prepare("DELETE FROM diaries WHERE id = ?").run(id);
    return Number(info.changes) > 0;
  }

  /** 用户上传的自定义装饰（内置条目之外）。 */
  listCustomDeco(): CustomDecoRow[] {
    const rows = this.db
      .prepare("SELECT id, kind, name, media_id, meta, created_at FROM deco_custom ORDER BY created_at ASC")
      .all() as { id: string; kind: string; name: string; media_id: string; meta: string; created_at: number }[];
    return rows.map((row) => ({
      id: row.id,
      kind: row.kind as CustomDecoRow["kind"],
      name: row.name,
      mediaId: row.media_id,
      meta: (JSON.parse(row.meta || "{}") ?? {}) as Record<string, unknown>,
      createdAt: row.created_at,
    }));
  }

  addCustomDeco(row: CustomDecoRow): void {
    this.db
      .prepare("INSERT INTO deco_custom (id, kind, name, media_id, meta, created_at) VALUES (?, ?, ?, ?, ?, ?)")
      .run(row.id, row.kind, row.name, row.mediaId, JSON.stringify(row.meta ?? {}), row.createdAt);
  }

  removeCustomDeco(id: string): CustomDecoRow | null {
    const found = this.listCustomDeco().find((row) => row.id === id) ?? null;
    if (found) this.db.prepare("DELETE FROM deco_custom WHERE id = ?").run(id);
    return found;
  }

  /** 自定义头像：owner 是 "pc" / "dsh" / 设备 id，值是媒体 id。 */
  getAvatar(ownerId: string): string | null {
    const row = this.db.prepare("SELECT media_id FROM avatars WHERE owner_id = ?").get(ownerId) as
      | { media_id: string }
      | undefined;
    return row?.media_id ?? null;
  }

  listAvatars(): Record<string, string> {
    const rows = this.db.prepare("SELECT owner_id, media_id FROM avatars").all() as {
      owner_id: string;
      media_id: string;
    }[];
    const map: Record<string, string> = {};
    for (const row of rows) map[row.owner_id] = row.media_id;
    return map;
  }

  setAvatar(ownerId: string, mediaId: string): void {
    this.db
      .prepare(
        "INSERT INTO avatars (owner_id, media_id, updated_at) VALUES (?, ?, ?) " +
          "ON CONFLICT(owner_id) DO UPDATE SET media_id = excluded.media_id, updated_at = excluded.updated_at",
      )
      .run(ownerId, mediaId, Date.now());
  }

  clearAvatar(ownerId: string): void {
    this.db.prepare("DELETE FROM avatars WHERE owner_id = ?").run(ownerId);
  }



  maxSeq(): number {
    const row = this.db.prepare("SELECT MAX(seq) AS m FROM messages").get() as Row | undefined;
    if (!row) return 0;
    const value = row["m"];
    return typeof value === "number" ? value : 0;
  }

  insert(message: WhaleMessage): void {
    this.db
      .prepare(
        "INSERT OR REPLACE INTO messages(id, chat_id, sender, ts, seq, type, payload, reply_to, status, reasoning, sender_id, edited_at) " +
          "VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      )
      .run(
        message.id,
        message.chatId,
        message.sender,
        message.ts,
        message.seq,
        message.payload.type,
        JSON.stringify(messageToJson(message)["payload"]),
        message.replyTo ?? null,
        message.status,
        message.reasoning ?? null,
        message.senderId ?? null,
        message.editedAt ?? null,
      );
  }

  /** 编辑一条消息的正文：只改文本，时间戳和顺序都不动。 */
  updateText(id: string, body: string): WhaleMessage | null {
    const row = this.db.prepare("SELECT * FROM messages WHERE id = ?").get(id) as Row | undefined;
    if (!row) return null;
    const payload = JSON.parse(text(row, "payload")) as Record<string, unknown>;
    payload.text = body;
    const editedAt = Date.now();
    this.db
      .prepare("UPDATE messages SET payload = ?, edited_at = ? WHERE id = ?")
      .run(JSON.stringify(payload), editedAt, id);
    const current = rowToMessage(row);
    return { ...current, payload: { ...current.payload, text: body } as typeof current.payload, editedAt };
  }

  recent(limit = 200): WhaleMessage[] {
    const rows = this.db
      .prepare("SELECT * FROM messages ORDER BY seq DESC LIMIT ?")
      .all(limit) as Row[];
    return rows.map(rowToMessage).reverse();
  }

  after(seq: number, limit = 200): WhaleMessage[] {
    const rows = this.db
      .prepare("SELECT * FROM messages WHERE seq > ? ORDER BY seq ASC LIMIT ?")
      .all(seq, limit) as Row[];
    return rows.map(rowToMessage);
  }

  search(query: string, limit = 100): WhaleMessage[] {
    const like = "%" + query.replace(/[%_\\]/g, (ch) => "\\" + ch) + "%";
    const rows = this.db
      .prepare("SELECT * FROM messages WHERE payload LIKE ? ESCAPE '\\' ORDER BY seq DESC LIMIT ?")
      .all(like, limit) as Row[];
    return rows.map(rowToMessage);
  }

  updateStatus(id: string, status: MessageStatus): void {
    this.db.prepare("UPDATE messages SET status = ? WHERE id = ?").run(status, id);
  }

  /** 记一条某台设备的回执，并把聚合状态写回 messages。 */
  recordAck(messageId: string, deviceId: string, status: MessageStatus): MessageStatus {
    this.db
      .prepare("INSERT OR REPLACE INTO message_acks(message_id, device_id, status, at) VALUES(?, ?, ?, ?)")
      .run(messageId, deviceId || "unknown", status, Date.now());
    const rows = this.db
      .prepare("SELECT status FROM message_acks WHERE message_id = ?")
      .all(messageId) as Row[];
    const statuses = rows.map((row) => text(row, "status"));
    const aggregated: MessageStatus = statuses.includes("read")
      ? "read"
      : statuses.includes("delivered")
        ? "delivered"
        : statuses.includes("sent")
          ? "sent"
          : status;
    this.db.prepare("UPDATE messages SET status = ? WHERE id = ?").run(aggregated, messageId);
    return aggregated;
  }

  /** 某条消息在哪些设备上到了什么状态。 */
  acksOf(messageId: string): { deviceId: string; status: string }[] {
    const rows = this.db
      .prepare("SELECT device_id, status FROM message_acks WHERE message_id = ?")
      .all(messageId) as Row[];
    return rows.map((row) => ({ deviceId: text(row, "device_id"), status: text(row, "status") }));
  }

  delete(id: string): void {
    this.db.prepare("DELETE FROM messages WHERE id = ?").run(id);
  }

  messagesOf(chatId: string, limit = 300): WhaleMessage[] {
    const rows = this.db
      .prepare("SELECT * FROM messages WHERE chat_id = ? ORDER BY seq DESC LIMIT ?")
      .all(chatId, limit) as Row[];
    return rows.map(rowToMessage).reverse();
  }

  conversations(): {
    id: string;
    title: string;
    kind: "chat" | "ai" | "group";
    role: string;
    updatedAt: number;
    members: string[];
    behavior?: Record<string, number | undefined>;
    voice?: { mode?: "rvc" | "gpt"; id?: string; coverId?: string };
  }[] {
    const rows = this.db
      .prepare("SELECT * FROM conversations ORDER BY kind DESC, updated_at DESC")
      .all() as Row[];
    return rows.map((row) => ({
      id: text(row, "id"),
      title: text(row, "title"),
      kind: (["ai", "group"].includes(text(row, "kind")) ? text(row, "kind") : "chat") as "chat" | "ai" | "group",
      role: text(row, "role"),
      updatedAt: int(row, "updated_at"),
      members: parseMembers(text(row, "members")),
      announce: (row as { announce?: string }).announce ?? "",
      ...(parseBehaviorCell((row as { behavior?: string }).behavior) ?? {}),
      ...(parseVoiceCell((row as { voice?: string }).voice) ?? {}),
    }));
  }

  saveConversation(info: {
    id: string;
    title: string;
    kind: string;
    role: string;
    updatedAt: number;
    members?: string[];
    announce?: string;
    behavior?: Record<string, number | undefined>;
    voice?: { mode?: "rvc" | "gpt"; id?: string; coverId?: string };
  }): void {
    this.db
      .prepare(
        "INSERT INTO conversations(id, title, kind, role, updated_at, members, announce, behavior, voice) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?) " +
          "ON CONFLICT(id) DO UPDATE SET title = excluded.title, role = excluded.role, updated_at = excluded.updated_at, members = excluded.members, announce = excluded.announce, behavior = excluded.behavior, voice = excluded.voice",
      )
      .run(
        info.id,
        info.title,
        info.kind,
        info.role,
        info.updatedAt,
        JSON.stringify(info.members ?? []),
        info.announce ?? "",
        JSON.stringify(info.behavior ?? {}),
        JSON.stringify(info.voice ?? {}),
      );
  }

  touchConversation(id: string, updatedAt: number): void {
    this.db.prepare("UPDATE conversations SET updated_at = ? WHERE id = ?").run(updatedAt, id);
  }

  deleteConversation(id: string): void {
    this.db.prepare("DELETE FROM messages WHERE chat_id = ?").run(id);
    this.db.prepare("DELETE FROM conversations WHERE id = ?").run(id);
  }

  /** 群聊功能已经删掉了：老库里残留的群会话连同消息一起清掉，返回清掉的会话 id。 */
  purgeGroupConversations(): string[] {
    const rows = this.db.prepare("SELECT id FROM conversations WHERE kind = 'group'").all() as { id: string }[];
    const ids = rows.map((row) => row.id).filter((id) => id !== "chat");
    for (const id of ids) this.deleteConversation(id);
    return ids;
  }

  getPeer(): Peer | null {
    const row = this.db
      .prepare("SELECT * FROM peers ORDER BY paired_at DESC LIMIT 1")
      .get() as Row | undefined;
    if (!row) return null;
    return {
      deviceId: text(row, "device_id"),
      name: text(row, "name"),
      publicKeyBase64: text(row, "public_key"),
      pairedAt: int(row, "paired_at"),
    };
  }

  /** 保存（或更新）一台设备，不再清掉其他设备。 */
  savePeer(peer: Peer): void {
    this.db
      .prepare("INSERT OR REPLACE INTO peers(device_id, name, public_key, paired_at) VALUES(?, ?, ?, ?)")
      .run(peer.deviceId, peer.name, peer.publicKeyBase64, peer.pairedAt);
  }

  /** 所有已配对设备（最新在前）。 */
  listPeers(): Peer[] {
    const rows = this.db
      .prepare("SELECT * FROM peers ORDER BY paired_at DESC")
      .all() as Row[];
    return rows.map((row) => ({
      deviceId: text(row, "device_id"),
      name: text(row, "name"),
      publicKeyBase64: text(row, "public_key"),
      pairedAt: int(row, "paired_at"),
    }));
  }

  findPeer(deviceId: string): Peer | null {
    const row = this.db
      .prepare("SELECT * FROM peers WHERE device_id = ? LIMIT 1")
      .get(deviceId) as Row | undefined;
    if (!row) return null;
    return {
      deviceId: text(row, "device_id"),
      name: text(row, "name"),
      publicKeyBase64: text(row, "public_key"),
      pairedAt: int(row, "paired_at"),
    };
  }

  removePeer(deviceId: string): void {
    this.db.prepare("DELETE FROM peers WHERE device_id = ?").run(deviceId);
  }

  clearPeer(): void {
    this.db.exec("DELETE FROM peers");
  }

  saveMedia(record: MediaRecord): void {
    this.db
      .prepare("INSERT OR REPLACE INTO media(id, name, mime, size) VALUES(?, ?, ?, ?)")
      .run(record.id, record.name, record.mime, record.size);
  }

  // ---------- 空间 ----------

  listMoments(limit = 50): SpaceMoment[] {
    const rows = this.db
      .prepare("SELECT * FROM moments ORDER BY created_at DESC LIMIT ?")
      .all(limit) as Row[];
    return rows.map((row) => this.momentFromRow(row));
  }

  private momentFromRow(row: Row): SpaceMoment {
    const id = text(row, "id");
    const likes = this.db
      .prepare("SELECT author FROM moment_likes WHERE moment_id = ?")
      .all(id) as Row[];
    const comments = this.db
      .prepare("SELECT * FROM moment_comments WHERE moment_id = ? ORDER BY created_at ASC")
      .all(id) as Row[];
    return {
      id,
      author: text(row, "author"),
      text: text(row, "text"),
      images: JSON.parse(text(row, "images") || "[]") as string[],
      createdAt: int(row, "created_at"),
      likes: likes.map((item) => text(item, "author")),
      comments: comments.map((item) => ({
        id: text(item, "id"),
        author: text(item, "author"),
        text: text(item, "text"),
        createdAt: int(item, "created_at"),
      })),
    };
  }

  addMoment(input: { author: string; text: string; images?: string[] }): SpaceMoment {
    const id = "m_" + Date.now().toString(36) + "_" + Math.floor(Math.random() * 1e4).toString(36);
    this.db
      .prepare("INSERT INTO moments(id, author, text, images, created_at) VALUES(?, ?, ?, ?, ?)")
      .run(id, input.author, input.text, JSON.stringify(input.images ?? []), Date.now());
    return this.momentFromRow(this.db.prepare("SELECT * FROM moments WHERE id = ?").get(id) as Row);
  }

  deleteMoment(id: string): void {
    this.db.prepare("DELETE FROM moments WHERE id = ?").run(id);
    this.db.prepare("DELETE FROM moment_likes WHERE moment_id = ?").run(id);
    this.db.prepare("DELETE FROM moment_comments WHERE moment_id = ?").run(id);
  }

  toggleLike(momentId: string, author: string): { liked: boolean } {
    const existing = this.db
      .prepare("SELECT 1 FROM moment_likes WHERE moment_id = ? AND author = ?")
      .get(momentId, author);
    if (existing) {
      this.db.prepare("DELETE FROM moment_likes WHERE moment_id = ? AND author = ?").run(momentId, author);
      return { liked: false };
    }
    this.db.prepare("INSERT INTO moment_likes(moment_id, author) VALUES(?, ?)").run(momentId, author);
    return { liked: true };
  }

  /** 记一次空间访问。 */
  recordVisit(visitor: string): void {
    this.db
      .prepare("INSERT INTO space_visits(id, visitor, created_at) VALUES(?, ?, ?)")
      .run("v_" + Math.random().toString(36).slice(2, 10) + Date.now().toString(36), visitor, Date.now());
  }

  /** 最近访客：按人取最近一次，最多 limit 个。 */
  listVisits(limit = 8): { visitor: string; at: number }[] {
    const rows = this.db
      .prepare("SELECT visitor, MAX(created_at) AS at FROM space_visits GROUP BY visitor ORDER BY at DESC LIMIT ?")
      .all(limit) as { visitor: string; at: number }[];
    return rows.map((row) => ({ visitor: row.visitor, at: row.at }));
  }

  /** 删一条评论（只能删自己发的，由调用方判断）。 */
  deleteComment(commentId: string): boolean {
    const result = this.db.prepare("DELETE FROM moment_comments WHERE id = ?").run(commentId);
    return Number(result.changes) > 0;
  }

  /** 按 id 取一条评论，用来校验作者。 */
  findComment(commentId: string): { id: string; momentId: string; author: string } | null {
    const row = this.db
      .prepare("SELECT id, moment_id, author FROM moment_comments WHERE id = ?")
      .get(commentId) as { id: string; moment_id: string; author: string } | undefined;
    return row ? { id: row.id, momentId: row.moment_id, author: row.author } : null;
  }

  addComment(momentId: string, author: string, text: string): SpaceComment {
    const id = "c_" + Date.now().toString(36) + "_" + Math.floor(Math.random() * 1e4).toString(36);
    const createdAt = Date.now();
    this.db
      .prepare("INSERT INTO moment_comments(id, moment_id, author, text, created_at) VALUES(?, ?, ?, ?, ?)")
      .run(id, momentId, author, text, createdAt);
    return { id, author, text, createdAt };
  }

  listPhotos(album = ""): SpacePhoto[] {
    const rows = album
      ? (this.db.prepare("SELECT * FROM photos WHERE album = ? ORDER BY created_at DESC").all(album) as Row[])
      : (this.db.prepare("SELECT * FROM photos ORDER BY created_at DESC").all() as Row[]);
    return rows.map((row) => ({
      id: text(row, "id"),
      mediaId: text(row, "media_id"),
      caption: text(row, "caption"),
      album: text(row, "album"),
      createdAt: int(row, "created_at"),
    }));
  }

  addPhoto(input: { mediaId: string; caption?: string; album?: string }): SpacePhoto {
    const id = "p_" + Date.now().toString(36) + "_" + Math.floor(Math.random() * 1e4).toString(36);
    const createdAt = Date.now();
    this.db
      .prepare("INSERT INTO photos(id, media_id, caption, album, created_at) VALUES(?, ?, ?, ?, ?)")
      .run(id, input.mediaId, input.caption ?? "", input.album ?? "默认", createdAt);
    return { id, mediaId: input.mediaId, caption: input.caption ?? "", album: input.album ?? "默认", createdAt };
  }

  deletePhoto(id: string): void {
    this.db.prepare("DELETE FROM photos WHERE id = ?").run(id);
  }

  listGuestbook(limit = 100): SpaceNote[] {
    const rows = this.db
      .prepare("SELECT * FROM guestbook ORDER BY created_at DESC LIMIT ?")
      .all(limit) as Row[];
    return rows.map((row) => {
      const replyTo = text(row, "reply_to");
      return {
        id: text(row, "id"),
        author: text(row, "author"),
        text: text(row, "text"),
        createdAt: int(row, "created_at"),
        ...(replyTo ? { replyTo } : {}),
      };
    });
  }

  addGuestbookNote(author: string, text: string, replyTo?: string): SpaceNote {
    const id = "g_" + Date.now().toString(36) + "_" + Math.floor(Math.random() * 1e4).toString(36);
    const createdAt = Date.now();
    this.db
      .prepare("INSERT INTO guestbook(id, author, text, created_at, reply_to) VALUES(?, ?, ?, ?, ?)")
      .run(id, author, text, createdAt, replyTo ?? null);
    return { id, author, text, createdAt, ...(replyTo ? { replyTo } : {}) };
  }

  deleteGuestbookNote(id: string): void {
    this.db.prepare("DELETE FROM guestbook WHERE id = ?").run(id);
  }

  getMedia(id: string): MediaRecord | null {
    const row = this.db.prepare("SELECT * FROM media WHERE id = ?").get(id) as Row | undefined;
    if (!row) return null;
    return {
      id: text(row, "id"),
      name: text(row, "name"),
      mime: text(row, "mime"),
      size: int(row, "size"),
    };
  }
}

function rowToMessage(row: Row): WhaleMessage {
  const json = {
    id: text(row, "id"),
    chatId: text(row, "chat_id"),
    sender: text(row, "sender"),
    ts: int(row, "ts"),
    seq: int(row, "seq"),
    replyTo: nullableText(row, "reply_to"),
    status: text(row, "status") || "sent",
    reasoning: nullableText(row, "reasoning"),
    senderId: nullableText(row, "sender_id") ?? undefined,
    editedAt: nullableInt(row, "edited_at"),
    type: text(row, "type"),
    payload: JSON.parse(text(row, "payload")) as Record<string, unknown>,
  };
  return messageFromJson(json);
}

export function messageStatus(value: unknown): MessageStatus {
  return toMessageStatus(value);
}
