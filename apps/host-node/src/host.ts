import { EventEmitter } from "node:events";
import { createServer, IncomingMessage, Server, ServerResponse } from "node:http";
import { WebSocket, WebSocketServer } from "ws";
import { randomBytes, createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { networkInterfaces } from "node:os";
import path from "node:path";

import {
  AckFrame,
  Json,
  ConversationInfo,
  HelloFrame,
  MessagePayload,
  PairRequestFrame,
  SealedFrame,
  SecureChannel,
  WhaleIdentity,
  WhaleMessage,
  WireFrame,
  b64,
  deriveSessionSecret,
  frameFromJson,
  frameToJson,
  fromB64,
  messageToJson,
  pairingUri,
} from "@whale/protocol";

import { HostPaths, log } from "./paths.js";
import { MessageStore, MediaRecord, Peer } from "./store.js";
import { handleSpace } from "./space-service.js";
import { handleDeco } from "./deco-service.js";
import { checkHello, checkPairRequest, createPairingSession, pairingUriOf, randomToken } from "./pairing-service.js";
import { applyAck, type ReceiptDeps } from "./receipts-service.js";
import {
  DecoCatalog,
  DecoSelection,
  DecorationDoc,
  DEFAULT_SELECTION,
  buildCustomCatalogEntry,
  buildDecorationDoc,
  loadCatalog,
  makeCustomId,
  normalizeSelection,
  resolveDecoDir,
} from "./deco-catalog.js";
import type { CustomDecoRow, DiaryMedia } from "./store.js";

/** 本地日期 YYYY-MM-DD（日记按天存）。 */
function localDate(): string {
  const now = new Date();
  const pad = (value: number) => String(value).padStart(2, "0");
  return now.getFullYear() + "-" + pad(now.getMonth() + 1) + "-" + pad(now.getDate());
}
import { loadIdentity } from "./identity.js";
import { MediaHttpServer } from "./media-server.js";
import { LocalApiServer } from "./api-server.js";

export type HostState = "stopped" | "starting" | "running" | "failed";

namespace HostServiceDefaultPorts {
  export const ws = 47800;
  export const media = 47801;
  export const api = 47802;
}

export interface PairingSession {
  token: string;
  expiresAt: number;
  hostAddress: string;
  port: number;
  publicKeyBase64: string;
  deviceName: string;
}

export interface HostPrefs {
  deviceName?: string;
  closeToTray?: boolean;
  [key: string]: unknown;
}

export const SETTINGS_DEFAULT = {
  deviceName: "这台电脑",
  closeToTray: true,
  /** 装扮总开关（对应协议 enable_decoration）。 */
  decoEnabled: true,
  /** 动效强度：auto 跟随系统，full 全开，reduced 减弱。 */
  motion: "auto" as "auto" | "full" | "reduced",
};

export function newMessageId(): string {
  return "m_" + Date.now().toString(36) + "_" + randomBytes(3).toString("hex");
}

export { randomToken } from "./pairing-service.js";

export function sha256Hex(input: Buffer | string): string {
  return createHash("sha256").update(input).digest("hex");
}

export function guessMime(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  const table: Record<string, string> = {
    ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png",
    ".gif": "image/gif", ".webp": "image/webp", ".heic": "image/heic",
    ".pdf": "application/pdf", ".txt": "text/plain", ".md": "text/markdown",
    ".mp4": "video/mp4", ".mov": "video/quicktime", ".webm": "video/webm",
    ".m4a": "audio/mp4", ".wav": "audio/wav", ".mp3": "audio/mpeg",
    ".aac": "audio/aac", ".ogg": "audio/ogg", ".zip": "application/zip",
  };
  return table[ext] ?? "application/octet-stream";
}

/** 一次通话的临时状态（UI 侧也维护，这里只做信令中转）。 */
export interface HostEvents {
  event: { type: string; data?: unknown };
}

export class HostService extends EventEmitter {
  static readonly defaultWsPort = 47800;
  static readonly defaultMediaPort = 47801;
  static readonly defaultApiPort = 47802;

  /** 实际监听端口（配 0 时由系统分配，测试用）。 */
  wsPort = Number(process.env.WHALE_WS_PORT ?? HostServiceDefaultPorts.ws);
  mediaPort = Number(process.env.WHALE_MEDIA_PORT ?? HostServiceDefaultPorts.media);
  apiPort = Number(process.env.WHALE_API_PORT ?? HostServiceDefaultPorts.api);

  readonly paths: HostPaths;
  readonly store: MessageStore;
  identity: WhaleIdentity;

  state: HostState = "stopped";
  lastError: string | null = null;
  lanIp: string | null = null;

  /** DSH 插件是否在线（它连着 /plugin/events 就算在线）。 */
  pluginOnline = false;
  pluginName = "";
  private pluginClients = 0;

  peer: Peer | null = null;
  phoneOnline = false;
  peerTyping = false;
  unread = 0;
  unreadByChat: Record<string, number> = {};

  messages: WhaleMessage[] = [];
  conversations: ConversationInfo[] = [];
  activeChatId = "chat";

  prefs: HostPrefs = {};

  /** 装扮目录（随安装包发布的静态资源清单）。 */
  catalog: DecoCatalog;
  decoDir: string;
  private customRows: CustomDecoRow[] = [];

  private pairing: PairingSession | null = null;
  private socket: WebSocket | null = null;
  /** 多设备：每条连接一个通道（密钥按各自公钥推导）。 */
  private connections = new Map<WebSocket, { peer: Peer; channel: SecureChannel }>();
  private channel: SecureChannel | null = null;
  private sessionSecret: Buffer | null = null;
  private maxSeq = 0;
  /** 对端 App 版本，决定能不能发新帧（老 Flutter 客户端不认识 delete）。 */
  private peerAppVersion = "";
  private frameQueue: Promise<void> = Promise.resolve();

  private wsServer: Server | null = null;
  private wss: WebSocketServer | null = null;
  private mediaServer: MediaHttpServer | null = null;
  private apiServer: LocalApiServer | null = null;

  constructor(paths: HostPaths) {
    super();
    this.paths = paths;
    this.store = MessageStore.open(paths.dbPath);
    this.loadApiToken();
    this.identity = loadIdentity(paths);
    this.decoDir = resolveDecoDir();
    this.catalog = loadCatalog(this.decoDir);
    this.loadCustomDeco();
    this.loadPrefs();
    this.runStartupChecks();
  }

  /** 数据库自检 + 定期备份：静默丢数据是最难被发现的故障，启动时先兜一层。 */
  private dbIntegrity = "unknown";
  private lastBackup: { file: string; bytes: number; at: number } | null = null;

  private runStartupChecks(): void {
    this.dbIntegrity = this.store.integrityCheck();
    if (this.dbIntegrity !== "ok") {
      log(this.paths, "数据库自检没通过：" + this.dbIntegrity);
    }
    const dir = path.join(this.paths.root, "backups");
    const backup = this.store.backupTo(dir);
    if (backup) {
      this.lastBackup = { ...backup, at: Date.now() };
      log(this.paths, "已备份数据库 " + path.basename(backup.file) + "（" + Math.round(backup.bytes / 1024) + " KB）");
    } else {
      const existing = this.store.listBackups(dir);
      if (existing[0]) this.lastBackup = { ...existing[0] };
    }
  }

  /** 给 /health 和控制面板看的数据健康状况 */
  dataHealth(): { integrity: string; lastBackupAt: number | null; lastBackupFile: string | null; backups: number } {
    const backups = this.store.listBackups(path.join(this.paths.root, "backups")).length;
    return {
      integrity: this.dbIntegrity,
      lastBackupAt: this.lastBackup?.at ?? null,
      lastBackupFile: this.lastBackup?.file ?? null,
      backups,
    };
  }

  // ---------------- 装扮 ----------------

  get decoEnabled(): boolean {
    return this.prefs.decoEnabled !== false;
  }

  /** ownerId：本机是 "pc"，手机是自己的 deviceId。 */
  decorationSelection(ownerId: string): DecoSelection {
    const raw = this.store.getDecoration(ownerId);
    if (!raw) return { ...DEFAULT_SELECTION, pendants: [] };
    try {
      return normalizeSelection(JSON.parse(raw));
    } catch {
      return { ...DEFAULT_SELECTION, pendants: [] };
    }
  }

  saveDecorationSelection(ownerId: string, input: unknown): DecoSelection {
    const next = normalizeSelection(input);
    this.store.setDecoration(ownerId, JSON.stringify(next));
    return next;
  }

  decorationDoc(ownerId: string): DecorationDoc {
    return buildDecorationDoc(this.catalog, this.decorationSelection(ownerId), ownerId, Date.now(), this.decoEnabled);
  }

  /**
   * viewer 视角：self 是这台设备，peer 是电脑（或反过来）。
   * byUser 是「每条消息按发送者自己的装扮渲染」用的映射，群聊/多设备时只有它是对的。
   */
  /** 把用户上传的装饰并进 catalog，两端从 /deco 就能看到。 */
  private loadCustomDeco(): void {
    this.customRows = this.store.listCustomDeco();
        for (const row of this.customRows) {
      const entry = buildCustomCatalogEntry(row, "bundled://media/" + row.mediaId);
      if (row.kind === "bubble") this.catalog.bubbles.push(entry as never);
      else if (row.kind === "frame") this.catalog.frames.push(entry as never);
      else if (row.kind === "pendant") this.catalog.pendants.push(entry as never);
      else this.catalog.backgrounds.push(entry as never);
    }
  }

  /** 本地 API 的令牌：写文件给插件和界面读，改状态的请求要带它。 */
  apiToken: string = "";

  private loadApiToken(): void {
    const file = path.join(this.paths.root, "api-token");
    try {
      if (existsSync(file)) {
        this.apiToken = readFileSync(file, "utf8").trim();
      }
    } catch {
      this.apiToken = "";
    }
    if (!this.apiToken) {
      this.apiToken = randomBytes(24).toString("hex");
      try {
        writeFileSync(file, this.apiToken, "utf8");
      } catch {
        // 写不了就只在内存里用
      }
    }
  }

  /** 校验请求头里的令牌；只对会改状态的请求要求。 */
  checkToken(headers: Record<string, string | string[] | undefined>): boolean {
    const raw = headers["x-whale-token"];
    const token = Array.isArray(raw) ? raw[0] : raw;
    return !!token && token === this.apiToken;
  }

  /** 表情包：AI 按名字发。 */
  stickers(): { id: string; name: string; mediaId: string }[] {
    return this.store.listStickers();
  }

  addSticker(name: string, mediaId: string): { id: string; name: string; mediaId: string } {
    const row = {
      id: "stk_" + Math.random().toString(36).slice(2, 10),
      name: name.slice(0, 16),
      mediaId,
      createdAt: Date.now(),
    };
    this.store.addSticker(row);
    return { id: row.id, name: row.name, mediaId: row.mediaId };
  }

  removeSticker(id: string): boolean {
    const exists = this.store.listStickers().some((item) => item.id === id);
    if (exists) this.store.removeSticker(id);
    return exists;
  }

  /** 日记：两个人各写各的，桌面「日记」页读写，插件也能写。 */
  listDiaries(limit = 200) {
    return this.store.listDiaries(limit);
  }

  diariesOfDate(date: string) {
    return this.store.diariesOfDate(date);
  }

  addDiary(input: { date?: string; author?: string; text: string; media?: DiaryMedia[]; mood?: string }) {
    const date = /^\d{4}-\d{2}-\d{2}$/.test(input.date ?? "") ? (input.date as string) : localDate();
    const author = input.author === "pc" ? "pc" : "dsh";
    // 心情只存一个短词（开心/平静/累…），太长或带换行就当没填
    const mood = String(input.mood ?? "").replace(/\s+/g, "").slice(0, 8);
    const diary = this.store.addDiary({
      id: "d_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 6),
      date,
      author,
      mood,
      text: input.text,
      media: input.media ?? [],
      createdAt: Date.now(),
    });
    this.publish("diary");
    log(this.paths, "日记 +1 " + date + " by " + author + "（" + input.text.length + " 字/" + (input.media?.length ?? 0) + " 个附件）");
    return diary;
  }

  removeDiary(id: string): boolean {
    const ok = this.store.removeDiary(id);
    if (ok) this.publish("diary");
    return ok;
  }

  // ---------------- 声音插件的音色列表 ----------------
  /** 解析上报的音色列表：只认 rvc / gpt 两种引擎，字段不全的条目丢掉 */
  private parseVoiceOptions(raw: string): {
    voices: { id: string; engine: "rvc" | "gpt"; name: string; available: boolean }[];
    defaults: { rvc: string | null; gpt: string | null };
    updatedAt: number;
  } {
    try {
      const parsed = JSON.parse(raw) as { voices?: unknown; defaults?: unknown; updatedAt?: number };
      const voices: { id: string; engine: "rvc" | "gpt"; name: string; available: boolean }[] = [];
      const seen = new Set<string>();
      if (Array.isArray(parsed.voices)) {
        for (const item of parsed.voices) {
          if (!item || typeof item !== "object") continue;
          const record = item as Record<string, unknown>;
          const id = typeof record.id === "string" ? record.id.trim() : "";
          const engine = record.engine === "gpt" ? "gpt" : record.engine === "rvc" ? "rvc" : "";
          if (!id || !engine) continue;
          const key = engine + ":" + id;
          if (seen.has(key)) continue;
          seen.add(key);
          voices.push({
            id,
            engine,
            name: typeof record.name === "string" && record.name.trim() ? record.name.trim() : id,
            available: record.available !== false,
          });
        }
      }
      const defaults = (parsed.defaults ?? {}) as Record<string, unknown>;
      return {
        voices,
        defaults: {
          rvc: typeof defaults.rvc === "string" ? defaults.rvc : null,
          gpt: typeof defaults.gpt === "string" ? defaults.gpt : null,
        },
        updatedAt: typeof parsed.updatedAt === "number" ? parsed.updatedAt : 0,
      };
    } catch {
      return { voices: [], defaults: { rvc: null, gpt: null }, updatedAt: 0 };
    }
  }

  /** 桌面端「本对话设置」的音色下拉：只列本机声音插件真实有的音色（音色模型不会上传） */
  voiceOptions() {
    const raw = this.store.getMeta("voice_options");
    return raw ? this.parseVoiceOptions(raw) : { voices: [], defaults: { rvc: null, gpt: null }, updatedAt: 0 };
  }

  /** 声音插件（dsh-voice-studio）读到的音色列表上报到这里；桌面端下拉框跟着更新 */
  setVoiceOptions(input: { voices?: unknown; defaults?: unknown }): void {
    const payload = this.parseVoiceOptions(JSON.stringify({ voices: input.voices, defaults: input.defaults }));
    const stored = { ...payload, updatedAt: Date.now() };
    this.store.setMeta("voice_options", JSON.stringify(stored));
    this.publish("voice-options", stored);
    log(this.paths, "音色列表已更新：" + payload.voices.map((item) => item.engine + "/" + item.id).join(", "));
  }

  /** 行为层旋钮：设置页里的滑块存这儿，插件通过 GET /behavior 读。 */
  behaviorPrefs(): Record<string, number> {
    const ai = (this.prefs.ai ?? {}) as Record<string, unknown>;
    const raw = (ai.behavior ?? {}) as Record<string, number>;
    const defaults: Record<string, number> = {
      ignoreRate: 0.05,
      observeMinMs: 8000,
      observeMaxMs: 25000,
      typoRate: 0.03,
      recallRate: 0.02,
      proactiveMaxPerDay: 2,
      proactiveMinGapMs: 3600000,
      proactiveIdleMs: 2700000,
      maxBubbles: 3,
      maxChars: 30,
      gapMinMs: 1200,
      gapMaxMs: 3000,
    };
    for (const [key, value] of Object.entries(raw)) {
      if (typeof value === "number" && Number.isFinite(value)) defaults[key] = value;
    }
    return defaults;
  }

  saveBehaviorPrefs(patch: Record<string, number>): Record<string, number> {
    const ai = { ...((this.prefs.ai ?? {}) as Record<string, unknown>) };
    const current = { ...this.behaviorPrefs() };
    for (const [key, value] of Object.entries(patch)) {
      if (typeof value === "number" && Number.isFinite(value)) {
        current[key] = Math.max(0, Math.min(86400000, value));
      }
    }
    ai.behavior = current;
    this.savePrefs({ ai } as never);
    return current;
  }

  /** AI 的人格（系统提示）。空字符串表示用插件自带的那份。 */
  personaMarkdown(): string {
    const ai = (this.prefs.ai ?? {}) as Record<string, unknown>;
    return typeof ai.persona === "string" ? ai.persona : "";
  }

  savePersona(markdown: string): void {
    const ai = { ...((this.prefs.ai ?? {}) as Record<string, unknown>) };
    // 限个长度，避免有人把整本书贴进来
    ai.persona = markdown.slice(0, 20000);
    this.savePrefs({ ai } as never);
    log(this.paths, "人格已更新，长度 " + String(ai.persona).length);
  }

  /** 导入导出的 JSON：按会话合并，跳过已存在的消息 id。 */
  importChats(payload: { conversations?: { id?: string; title?: string; kind?: string; messages?: unknown[] }[] }): {
    conversations: number;
    messages: number;
    skipped: number;
  } {
    let conversations = 0;
    let messages = 0;
    let skipped = 0;
    for (const chat of payload.conversations ?? []) {
      const id = typeof chat.id === "string" ? chat.id : "";
      if (!id) continue;
      const existing = this.store.conversations().find((item) => item.id === id);
      if (!existing) {
        // 群聊没有了：老导出文件里的群聊按普通聊天导入，免得导入完打不开
        this.store.saveConversation({
          id,
          title: chat.title || "导入的会话",
          kind: chat.kind === "ai" ? "ai" : "chat",
          role: "",
          updatedAt: Date.now(),
        });
        conversations += 1;
      }
      for (const raw of chat.messages ?? []) {
        const message = raw as { id?: string; sender?: string; ts?: number; payload?: unknown; type?: string };
        if (!message?.id || !message.ts) {
          skipped += 1;
          continue;
        }
        if (this.store.messageExists(message.id)) {
          skipped += 1;
          continue;
        }
        this.store.insertImported({
          id: message.id,
          chatId: id,
          sender: message.sender || "pc",
          ts: Number(message.ts),
          type: message.type || "text",
          payload: (message.payload ?? {}) as Record<string, unknown>,
        });
        messages += 1;
      }
    }
    log(this.paths, "导入完成：会话 +" + conversations + " 消息 +" + messages + " 跳过 " + skipped);
    return { conversations, messages, skipped };
  }

  /** 导出聊天记录：json 给机器，html 给人看。 */
  exportChats(chatId: string | null, format: "json" | "html"): unknown {
    const conversations = this.store.conversations();
    const picked = chatId ? conversations.filter((item) => item.id === chatId) : conversations;
    const payload = picked.map((conversation) => ({
      id: conversation.id,
      title: conversation.title,
      kind: conversation.kind,
      messages: this.store.messagesOf(conversation.id, 100000).map((message) => ({
        id: message.id,
        sender: message.sender,
        type: (message as unknown as { type?: string }).type ?? "text",
        ts: message.ts,
        text:
          typeof (message.payload as { text?: string })?.text === "string"
            ? (message.payload as { text?: string }).text
            : "",
        payload: message.payload,
      })),
    }));
    if (format === "json") return { version: 1, exportedAt: Date.now(), conversations: payload };
    const escape = (value: string) =>
      value.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] as string);
    const body = payload
      .map(
        (conversation) =>
          "<h2>" +
          escape(conversation.title) +
          "</h2>" +
          conversation.messages
            .map((message) => {
              const time = new Date(message.ts).toLocaleString("zh-CN");
              const text = message.text || "[" + message.type + "]";
              return (
                '<div class="m ' + message.sender + '"><div class="meta">' +
                escape(time) + " · " + escape(message.sender) +
                '</div><div class="t">' + escape(text) + "</div></div>"
              );
            })
            .join(""),
      )
      .join("");
    return (
      "<!doctype html><meta charset=utf-8><title>鲸聊聊天记录</title>" +
      "<style>body{font:15px/1.7 system-ui;background:#f6f8fb;margin:0;padding:24px;color:#1b2430}" +
      "h2{font-size:16px;margin:28px 0 10px}.m{background:#fff;border-radius:10px;padding:10px 14px;margin:8px 0;max-width:70%}" +
      ".m.pc{margin-left:auto;background:#dbeafe}.m.mobile{background:#d1fae5}.m.dsh{background:#ede9fe}" +
      ".meta{font-size:12px;color:#64748b;margin-bottom:2px}.t{white-space:pre-wrap}</style>" + body
    );
  }

  /** 存储占用：媒体表、真实文件、数据库。 */
  storageStats(): {
    mediaCount: number;
    mediaBytes: number;
    dirBytes: number;
    dbBytes: number;
    orphanCount: number;
    orphanBytes: number;
  } {
    const rows = this.store.listMediaIds();
    const referenced = this.store.referencedMediaIds();
    let mediaBytes = 0;
    let orphanCount = 0;
    let orphanBytes = 0;
    for (const row of rows) {
      mediaBytes += row.size;
      if (!referenced.has(row.id)) {
        orphanCount++;
        orphanBytes += row.size;
      }
    }
    let dirBytes = 0;
    try {
      for (const file of readdirSync(this.paths.mediaDir)) {
        const stat = statSync(path.join(this.paths.mediaDir, file));
        if (stat.isFile()) dirBytes += stat.size;
      }
    } catch {
      dirBytes = mediaBytes;
    }
    let dbBytes = 0;
    try {
      dbBytes = statSync(this.paths.dbPath).size;
    } catch {
      dbBytes = 0;
    }
    return { mediaCount: rows.length, mediaBytes, dirBytes, dbBytes, orphanCount, orphanBytes };
  }

  /** 清掉没有任何消息/头像/装饰引用的媒体（文件 + 记录）。 */
  cleanOrphans(): { removed: number; freedBytes: number } {
    const referenced = this.store.referencedMediaIds();
    const rows = this.store.listMediaIds().filter((row) => !referenced.has(row.id));
    let freedBytes = 0;
    const drop: string[] = [];
    for (const row of rows) {
      const file = path.join(this.paths.mediaDir, row.id);
      try {
        if (existsSync(file)) {
          freedBytes += statSync(file).size;
          unlinkSync(file);
        }
      } catch {
        // 删不掉就留着记录，下次再说
        continue;
      }
      drop.push(row.id);
    }
    if (drop.length) this.store.deleteMediaRows(drop);
    log(this.paths, "清理孤儿媒体 " + drop.length + " 个，释放 " + (freedBytes / 1048576).toFixed(1) + " MB");
    return { removed: drop.length, freedBytes };
  }

  /** 上传的媒体是否真的存在（用于校验自定义装饰）。 */
  hasMedia(mediaId: string): boolean {
    try {
      return this.mediaServer?.has(mediaId) ?? false;
    } catch {
      return false;
    }
  }

  listCustom(): CustomDecoRow[] {
    return this.customRows;
  }

  addCustom(input: {
    kind: "bubble" | "frame" | "background" | "pendant";
    name: string;
    mediaId: string;
    meta?: Record<string, unknown>;
  }): CustomDecoRow {
    const row: CustomDecoRow = {
      id: makeCustomId(input.kind),
      kind: input.kind,
      name: input.name,
      mediaId: input.mediaId,
      meta: input.meta ?? {},
      createdAt: Date.now(),
    };
    this.store.addCustomDeco(row);
    this.customRows.push(row);
    const entry = buildCustomCatalogEntry(row, "bundled://media/" + row.mediaId);
    if (row.kind === "bubble") this.catalog.bubbles.push(entry as never);
    else if (row.kind === "frame") this.catalog.frames.push(entry as never);
    else if (row.kind === "pendant") this.catalog.pendants.push(entry as never);
    else this.catalog.backgrounds.push(entry as never);
    return row;
  }

  removeCustom(id: string): boolean {
    const row = this.store.removeCustomDeco(id);
    if (!row) return false;
    this.customRows = this.customRows.filter((item) => item.id !== id);
    const drop = (list: { id: string }[]) => {
      const index = list.findIndex((item) => item.id === id);
      if (index >= 0) list.splice(index, 1);
    };
    if (row.kind === "bubble") drop(this.catalog.bubbles as never);
    else if (row.kind === "frame") drop(this.catalog.frames as never);
    else if (row.kind === "pendant") drop(this.catalog.pendants as never);
    else drop(this.catalog.backgrounds as never);
    return true;
  }

  decoStateFor(viewerId: string): {
    self: DecorationDoc;
    peer: DecorationDoc;
    byUser: Record<string, DecorationDoc>;
    avatars: Record<string, string>;
  } {
    const otherId = viewerId === "pc" ? (this.peer?.deviceId ?? "mobile") : "pc";
    return {
      self: this.decorationDoc(viewerId),
      peer: this.decorationDoc(otherId),
      byUser: this.decorationByUser(),
      avatars: this.avatars(),
    };
  }

  /** 自定义头像：owner → mediaId。没设置就不返回。 */
  avatars(): Record<string, string> {
    return this.store.listAvatars();
  }

  setAvatar(ownerId: string, mediaId: string): void {
    if (!mediaId) {
      this.store.clearAvatar(ownerId);
    } else {
      this.store.setAvatar(ownerId, mediaId);
    }
    this.pushDecoState();
    this.publish("deco");
    log(this.paths, "头像已更新 owner=" + ownerId + " media=" + (mediaId || "-"));
  }

  /** 所有会说话的实体 → 各自的装扮文档（没有选择也给一份空文档）。 */
  decorationByUser(): Record<string, DecorationDoc> {
    // dsh 是 AI，也给它一份装扮（可以在设置里单独配）
    const map: Record<string, DecorationDoc> = { pc: this.decorationDoc("pc"), dsh: this.decorationDoc("dsh") };
    for (const peer of this.store.listPeers()) {
      map[peer.deviceId] = this.decorationDoc(peer.deviceId);
    }
    // 老消息没有 senderId 时按 "mobile" 兜底，映射到当前手机
    if (this.peer) map.mobile = map[this.peer.deviceId] ?? this.decorationDoc("mobile");
    return map;
  }

  /** 给每条连接推各自的 self/peer 文档。 */
  pushDecoState(): void {
    this.publish("deco");
    for (const [socket, entry] of this.connections) {
      const state = this.decoStateFor(entry.peer.deviceId);
      const frame: WireFrame = {
        type: "deco", op: "state", payload: state as unknown as Json,
      };
      try {
        const sealed: SealedFrame = entry.channel.seal(frameToJson(frame));
        socket.send(JSON.stringify(sealed));
      } catch (error) {
        log(this.paths, "推装扮失败: " + String(error));
      }
    }
  }

  get running(): boolean {
    return this.state === "running";
  }

  get cursor(): number {
    return this.maxSeq;
  }

  get publicKeyBase64(): string {
    return b64(this.identity.publicKeyBytes);
  }

  get deviceName(): string {
    return this.prefs.deviceName && this.prefs.deviceName.trim()
      ? this.prefs.deviceName.trim()
      : SETTINGS_DEFAULT.deviceName;
  }

  /** 当前会话的媒体 token（最后一次握手的那台设备）。 */
  get mediaToken(): string | null {
    return this.sessionSecret ? this.sessionSecret.toString("base64") : null;
  }

  /**
   * 所有已配对设备的媒体 token。
   * 多设备时不能只认最后一次握手——否则配完新设备，老手机的图片/语音就 401。
   */
  private mediaTokens = new Set<string>();

  refreshMediaTokens(): void {
    const next = new Set<string>();
    for (const peer of this.store.listPeers()) {
      try {
        const secret = deriveSessionSecret(this.identity, fromB64(peer.publicKeyBase64));
        next.add(secret.toString("base64"));
      } catch {
        // 单个设备密钥坏了不影响其他设备
      }
    }
    this.mediaTokens = next;
  }

  /** 配对二维码内容。 */
  get pairingCode(): string | null {
    return this.pairing ? pairingUriOf(this.pairing) : null;
  }

  // ---------------- 初始化 ----------------

  init(): void {
    this.peer = this.store.getPeer();
    this.seedConversations();
    // 群聊功能已移除：老库里的群会话连消息一起清掉，只剩「电脑 ↔ 手机」和 AI 会话
    const purgedGroups = this.store.purgeGroupConversations();
    if (purgedGroups.length) log(this.paths, "已移除旧群聊：" + purgedGroups.join(", "));
    this.conversations = this.store.conversations();
    this.messages = this.store.recent(500);
    this.maxSeq = this.store.maxSeq();
    if (this.peer) this.deriveSession();
  }

  private loadPrefs(): void {
    const defaults: HostPrefs = { ...SETTINGS_DEFAULT };
    try {
      if (existsSync(this.paths.settingsPath)) {
        const raw = JSON.parse(readFileSync(this.paths.settingsPath, "utf8"));
        if (raw && typeof raw === "object") Object.assign(defaults, raw);
      }
    } catch {
      // 配置坏了就用默认值
    }
    this.prefs = defaults;
  }

  async savePrefs(patch: HostPrefs): Promise<HostPrefs> {
    this.prefs = { ...this.prefs, ...patch };
    try {
      writeFileSync(this.paths.settingsPath, JSON.stringify(this.prefs, null, 2), "utf8");
    } catch (error) {
      log(this.paths, "设置保存失败: " + String(error));
    }
    this.publish("status");
    // 设置变了就推给已连接的手机，开了「跟随电脑端」的那端会立刻应用
    try {
      this.send({ type: "space", op: "prefs.state", payload: { prefs: this.prefsJson() } });
    } catch {
      // 没连手机就算了
    }
    return this.prefs;
  }

  prefsJson(): HostPrefs {
    return { ...SETTINGS_DEFAULT, ...this.prefs };
  }

  private seedConversations(): void {
    const now = Date.now();
    const existing = this.store.conversations();
    if (existing.length === 0) {
      this.store.saveConversation({ id: "chat", title: "聊天", kind: "chat", role: "", updatedAt: 0 });
      this.store.saveConversation({
        id: "ai:default", title: "大肥鱼", kind: "ai",
        role: "住在鲸聊里的鲸鱼，说话短、口语，像熟人不像助手", updatedAt: now,
      });
      return;
    }
    for (const conversation of existing) {
      if (conversation.id === "ai:default" && conversation.title === "AI · 鲸鲸") {
        this.store.saveConversation({ ...conversation, title: "大肥鱼", role: "住在鲸聊里的鲸鱼，说话短、口语，像熟人不像助手" });
      }
    }
  }

  private deriveSession(): void {
    const current = this.peer;
    if (!current) return;
    try {
      const peerKey = fromB64(current.publicKeyBase64);
      this.sessionSecret = deriveSessionSecret(this.identity, peerKey);
      this.channel = SecureChannel.forHost(this.sessionSecret);
    } catch (error) {
      log(this.paths, "会话密钥推导失败: " + String(error));
    }
  }

  sortedConversations(): ConversationInfo[] {
    const sorted = [...this.conversations];
    sorted.sort((a, b) => {
      if (a.kind !== b.kind) return a.kind === "chat" ? -1 : 1;
      return b.updatedAt - a.updatedAt;
    });
    return sorted;
  }

  messagesOf(chatId: string): WhaleMessage[] {
    return this.messages.filter((m) => m.chatId === chatId);
  }

  // ---------------- 生命周期 ----------------

  async start(): Promise<void> {
    if (this.state === "running" || this.state === "starting") return;
    this.state = "starting";
    this.lastError = null;
    this.publish("status");
    try {
      this.lanIp = lanAddress();
      await this.startWs();
      this.mediaServer = new MediaHttpServer({
        store: this.store,
        mediaDir: this.paths.mediaDir,
      listStickers: () => this.store.listStickers(),
      removeCustom: (id) => this.removeCustom(id),
      addSticker: (name, mediaId) => this.addSticker(name, mediaId),
      removeSticker: (id) => this.removeSticker(id),
      getPersona: () => this.personaMarkdown(),
      setPersona: (markdown) => this.savePersona(markdown),
      sendSticker: (mediaId, name) => {
        // 手机发的表情包：直接进聊天流
        void this.addOutgoing({ type: "sticker", mediaId, name, size: 0 } as never, {
          chatId: "chat",
          sender: "mobile",
        }).catch(() => undefined);
      },
        authorize: (request) => this.authorizeMediaRequest(request),
        decoDir: this.decoDir,
      });
      await this.mediaServer.start(this.mediaPort);
      this.mediaPort = this.mediaServer.port;
      this.apiServer = new LocalApiServer(this);
      await this.apiServer.start(this.apiPort);
      this.apiPort = this.apiServer.port;
      this.state = "running";
      log(this.paths, "服务已启动 ws=" + this.wsPort + " media=" + this.mediaPort + " api=" + this.apiPort + " lan=" + this.lanIp);
    } catch (error) {
      this.state = "failed";
      this.lastError = String(error);
      log(this.paths, "服务启动失败: " + String(error));
      await this.stop();
    }
    this.publish("status");
  }

  async stop(): Promise<void> {
    try {
      this.socket?.close();
    } catch {
      // 已断开
    }
    this.socket = null;
    this.channel = null;
    this.phoneOnline = false;
    await new Promise<void>((resolve) => {
      if (!this.wss) return resolve();
      this.wss.close(() => resolve());
    });
    this.wss = null;
    await new Promise<void>((resolve) => {
      if (!this.wsServer) return resolve();
      this.wsServer.close(() => resolve());
    });
    this.wsServer = null;
    await this.mediaServer?.stop();
    this.mediaServer = null;
    await this.apiServer?.stop();
    this.apiServer = null;
    if (this.state !== "failed") this.state = "stopped";
    this.publish("status");
  }

  dispose(): void {
    this.apiServer?.stop();
    this.mediaServer?.stop();
    this.wss?.close();
    this.wsServer?.close();
    this.store.close();
  }

  private async startWs(): Promise<void> {
    const server = createServer((request: IncomingMessage, response: ServerResponse) => {
      response.writeHead(200, { "content-type": "text/plain; charset=utf-8" });
      response.end("whalechat-ws");
    });
    const wss = new WebSocketServer({ noServer: true, maxPayload: 32 * 1024 * 1024 });
    server.on("upgrade", (request, socket, head) => {
      wss.handleUpgrade(request, socket, head, (ws) => this.attach(ws));
    });
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(this.wsPort, "0.0.0.0", () => {
        const address = server.address();
        if (address && typeof address === "object") this.wsPort = address.port;
        resolve();
      });
    });
    this.wsServer = server;
    this.wss = wss;
  }

  // ---------------- 配对 ----------------

  beginPairing(): PairingSession {
    const session = createPairingSession({
      lanIp: this.lanIp,
      wsPort: this.wsPort,
      publicKeyBase64: this.publicKeyBase64,
      deviceName: this.deviceName,
    });
    this.pairing = session;
    this.publish("pairing");
    return session;
  }

  cancelPairing(): void {
    this.pairing = null;
    this.publish("pairing");
  }

  /** 解除配对：给 deviceId 就只踢那台，不给就全解。 */
  async unpair(deviceId?: string): Promise<void> {
    if (!deviceId) {
      this.store.clearPeer();
      this.refreshMediaTokens();
      this.connections.clear();
      this.peer = null;
      this.channel = null;
      this.sessionSecret = null;
      this.phoneOnline = false;
      try {
        this.socket?.close();
      } catch {
        // 已断开
      }
      this.socket = null;
      this.publish("peer");
      return;
    }
    this.store.removePeer(deviceId);
    this.refreshMediaTokens();
    for (const [socket, entry] of this.connections) {
      if (entry.peer.deviceId !== deviceId) continue;
      this.connections.delete(socket);
      try {
        socket.close();
      } catch {
        // 已断开
      }
    }
    if (this.peer?.deviceId === deviceId) {
      this.peer = this.store.listPeers()[0] ?? null;
      this.channel = null;
      this.sessionSecret = null;
    }
    this.phoneOnline = this.connections.size > 0;
    this.publish("peer");
  }

  /** 已配对设备列表（给设置页用）。 */
  listDevices(): { deviceId: string; name: string; pairedAt: number; online: boolean }[] {
    const online = new Set([...this.connections.values()].map((entry) => entry.peer.deviceId));
    return this.store.listPeers().map((peer) => ({
      deviceId: peer.deviceId,
      name: peer.name,
      pairedAt: peer.pairedAt,
      online: online.has(peer.deviceId),
    }));
  }

  // ---------------- WebSocket ----------------

  private attach(socket: WebSocket): void {
    this.socket = socket;
    this.channel = null;
    this.frameQueue = Promise.resolve();
    socket.on("message", (data: Buffer) => {
      this.frameQueue = this.frameQueue
        .then(() => this.onSocketData(socket, data.toString()))
        .catch((error: unknown) => log(this.paths, "帧处理异常: " + String(error)));
    });
    socket.on("close", () => this.onSocketClosed(socket));
    socket.on("error", () => this.onSocketClosed(socket));
  }

  private onSocketClosed(socket: WebSocket): void {
    this.connections.delete(socket);
    if (this.socket === socket) {
      this.socket = null;
      this.channel = null;
    }
    this.phoneOnline = this.connections.size > 0;
    this.peerTyping = false;
    this.publish("status");
  }

  private async onSocketData(socket: WebSocket, raw: string): Promise<void> {
    let json: Record<string, unknown>;
    try {
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return;
      json = parsed as Record<string, unknown>;
    } catch {
      return;
    }
    try {
      if ("e" in json && "c" in json) {
        const channel = this.connections.get(socket)?.channel ?? this.channel;
        if (!channel) {
          this.rawSend(socket, { v: 1, type: "error", body: { code: "unpaired", message: "设备未配对" } });
          return;
        }
        const clear = channel.open(json);
        await this.onFrame(socket, frameFromJson(clear));
        return;
      }
      await this.onFrame(socket, frameFromJson(json));
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      log(this.paths, "协议错误: " + message);
      this.rawSend(socket, { v: 1, type: "error", body: { code: "protocol", message } });
    }
  }

  private async onFrame(socket: WebSocket, frame: WireFrame): Promise<void> {
    switch (frame.type) {
      case "hello":
        await this.onHello(socket, frame);
        return;
      case "pair.request":
        await this.onPairRequest(socket, frame);
        return;
      case "msg":
        await this.onIncomingMessage(frame.message, this.connections.get(socket)?.peer.deviceId);
        return;
      case "ack":
        this.onAck(frame, socket);
        return;
      case "delete":
        // 手机删掉一条：主机也跟着删，并广播给其它端
        this.deleteMessage(frame.messageId);
        return;
      case "typing":
        this.peerTyping = frame.typing;
        this.publish("typing");
        return;
      case "sync.req": {
        const found = this.store.after(frame.after, frame.limit);
        this.send({
          type: "sync.res",
          messages: found,
          cursor: found.length ? found[found.length - 1]!.seq : frame.after,
          hasMore: found.length >= frame.limit,
        });
        return;
      }
      case "space":
        await this.onSpace(frame.op, frame.payload);
        return;
      case "deco":
        await this.onDeco(frame.op, frame.payload, socket);
        return;
      case "ping":
        this.send({ type: "pong" });
        return;
      case "conversation.create": {
        // 手机端建会话：群聊已经删掉，只建 AI 会话。参数可能平铺，也可能在 body 里
        const raw = frame as unknown as { kind?: string; title?: string; role?: string; body?: Record<string, unknown> };
        const src = (raw.body ?? raw) as { kind?: string; title?: string; role?: string };
        const created = await this.createConversation(String(src.title ?? ""), String(src.role ?? ""));
        this.send({ type: "conversation.created", conversation: created });
        await this.pushConversations();
        return;
      }
      default:
        log(this.paths, "主机不认识这个帧: " + frame.type);
    }
  }

  /** 手机上的空间：一条 space 帧处理所有读写。 */
  private async onSpace(op: string, payload: Record<string, unknown>): Promise<void> {
    log(this.paths, "space op=" + op);
    if (op === "message.edit") {
      const id = typeof payload.id === "string" ? payload.id : "";
      const body = typeof payload.text === "string" ? payload.text : "";
      if (id && body.trim()) this.editMessage(id, body);
      return;
    }
    if (op === "message.undo") {
      const raw = payload.ids;
      const ids = Array.isArray(raw) ? raw.filter((id): id is string => typeof id === "string") : [];
      this.undoDelete(ids);
      return;
    }
    if (op === "conversation.create") {
      await this.createConversation(String(payload.title ?? ""), String(payload.role ?? ""));
      await this.pushConversations();
      return;
    }
    await handleSpace(
      {
        store: this.store,
        send: (frame: WireFrame) => this.send(frame),
        deleteConversation: (id: string) => this.deleteConversation(id),
        pushConversations: () => this.pushConversations(),
        prefsJson: () => this.prefsJson(),
        savePrefs: (patch: Record<string, unknown>) => this.savePrefs(patch),
      },
      op,
      payload,
    );
  }

  /** 手机上的装扮：一条 deco 帧处理所有读写。 */
  private async onDeco(op: string, payload: Record<string, unknown>, socket: WebSocket): Promise<void> {
    await handleDeco(
      {
        catalog: this.catalog,
        enabled: () => this.decoEnabled,
        getSelection: (ownerId) => this.decorationSelection(ownerId),
        setSelection: (ownerId, selection) => {
          this.store.setDecoration(ownerId, JSON.stringify(selection));
        },
        stateFor: (viewerId) => this.decoStateFor(viewerId),
        pushState: () => this.pushDecoState(),
        setAvatar: (ownerId, mediaId) => this.setAvatar(ownerId, mediaId),
        hasMedia: (mediaId) => this.hasMedia(mediaId),
        addCustom: (input) => this.addCustom(input),
        removeCustom: (id) => this.removeCustom(id),
        publish: (topic, data) => this.publish(topic, data),
        viewerOf: (target) => {
          const entry = this.connections.get(target as WebSocket);
          return entry?.peer.deviceId ?? "mobile";
        },
        socketOf: (target) => target,
        sendTo: (target, frame) => {
          const entry = this.connections.get(target as WebSocket);
          if (!entry) return;
          try {
            const sealed: SealedFrame = entry.channel.seal(frameToJson(frame));
            (target as WebSocket).send(JSON.stringify(sealed));
          } catch (error) {
            log(this.paths, "回装扮失败: " + String(error));
          }
        },
        log: (message) => log(this.paths, message),
      },
      op,
      payload,
      socket,
    );
  }

  private async onHello(socket: WebSocket, hello: HelloFrame): Promise<void> {
    const known = this.store.findPeer(hello.deviceId) ?? (this.peer?.deviceId === hello.deviceId ? this.peer : null);
    if (!known) {
      this.rawSend(socket, {
        v: 1, type: "error",
        body: { code: "unpaired", message: "这台电脑还不认识这个设备，请重新扫码配对" },
      });
      socket.close();
      return;
    }
    const check = checkHello(known.publicKeyBase64, this.identity);
    if (!check.ok) {
      log(this.paths, check.message);
      socket.close();
      return;
    }
    const channel = check.channel;
    this.sessionSecret = check.secret;
    this.peer = known;
    this.refreshMediaTokens();
    this.channel = channel;
    this.connections.set(socket, { peer: known, channel });
    this.peerAppVersion = hello.appVersion ?? "";
    this.phoneOnline = true;
    this.publish("status");
    this.send({ type: "welcome", serverName: this.deviceName, cursor: this.maxSeq, paired: true });
    this.pushDeletions();
    this.pushConversations();
    this.pushDecoState();
  }

  /** 把删过的消息 id 告诉对端，别让它本地一直挂着已经删掉的副本。 */
  private pushDeletions(): void {
    const ids = this.store.deletedMessageIds();
    if (ids.length === 0) return;
    this.send({ type: "deletions", ids });
  }

  private async onPairRequest(socket: WebSocket, request: PairRequestFrame): Promise<void> {
    const check = checkPairRequest(this.pairing, request.token, request.devicePublicKey, this.identity);
    if (!check.ok) {
      this.rawSend(socket, { v: 1, type: "error", body: { code: check.code, message: check.message } });
      socket.close();
      return;
    }
    const peerKey = check.peerKey;
    const nextPeer: Peer = {
      deviceId: "dev_" + randomToken(6),
      name: request.deviceName.trim() || "手机",
      publicKeyBase64: peerKey.toString("base64"),
      pairedAt: Date.now(),
    };
    this.store.savePeer(nextPeer);
    this.refreshMediaTokens();
    this.peer = nextPeer;
    this.sessionSecret = check.secret;
    this.channel = check.channel;
    this.connections.set(socket, { peer: nextPeer, channel: this.channel });
    this.pairing = null;
    this.phoneOnline = true;
    this.rawSend(socket, {
      v: 1, type: "pair.ok",
      body: { deviceId: nextPeer.deviceId, serverPublicKey: this.publicKeyBase64, pairedAt: nextPeer.pairedAt },
    });
    this.publish("peer");
    this.send({ type: "welcome", serverName: this.deviceName, cursor: this.maxSeq, paired: true });
    this.pushDeletions();
    this.pushConversations();
    this.pushDecoState();
    await this.addOutgoing({ type: "system", text: nextPeer.name + " 已和这台电脑配对", code: "paired" }, { chatId: "chat" });
  }

  // ---------------- 收发 ----------------

  private rawSend(socket: WebSocket, json: Record<string, unknown>): void {
    try {
      socket.send(JSON.stringify(json));
    } catch {
      // 连接已断
    }
  }

  send(frame: WireFrame): void {
    const json = frameToJson(frame);
    if (this.connections.size === 0) {
      const socket = this.socket;
      if (!socket) return;
      const channel = this.channel;
      if (!channel) {
        this.rawSend(socket, json);
        return;
      }
      try {
        const sealed: SealedFrame = channel.seal(json);
        socket.send(JSON.stringify(sealed));
      } catch (error) {
        log(this.paths, "发送失败: " + String(error));
      }
      return;
    }
    for (const [socket, entry] of this.connections) {
      try {
        const sealed: SealedFrame = entry.channel.seal(json);
        socket.send(JSON.stringify(sealed));
      } catch (error) {
        log(this.paths, "发送失败: " + String(error));
      }
    }
  }

  private async pushConversations(): Promise<void> {
    this.send({ type: "conversations", conversations: this.sortedConversations() });
  }

  async sendText(text: string, options: { replyTo?: string; chatId?: string } = {}): Promise<WhaleMessage> {
    return this.addOutgoing({ type: "text", text }, options);
  }

  async sendFromDsh(text: string, chatId?: string): Promise<WhaleMessage> {
    return this.addOutgoing({ type: "text", text: text.trim() }, { sender: "dsh", chatId });
  }

  async replyAsDsh(chatId: string, text: string, reasoning?: string): Promise<WhaleMessage> {
    return this.addOutgoing({ type: "text", text: text.trim() }, { sender: "dsh", chatId, reasoning });
  }

  async sendSticker(stickerId: string): Promise<WhaleMessage> {
    return this.addOutgoing({ type: "sticker", stickerId }, {});
  }

  async addOutgoing(
    payload: MessagePayload,
    options: { replyTo?: string; sender?: string; senderId?: string; chatId?: string; reasoning?: string } = {},
  ): Promise<WhaleMessage> {
    // sender 只认 pc / mobile / dsh：写错或漏写一律当电脑发的（AI 的消息必须显式传 dsh）
    const sender =
      options.sender === "dsh" || options.sender === "mobile" ? options.sender : "pc";
    const message: WhaleMessage = {
      id: newMessageId(),
      chatId: options.chatId ?? this.activeChatId,
      sender,
      senderId: options.senderId ?? sender,
      ts: Date.now(),
      seq: ++this.maxSeq,
      replyTo: options.replyTo,
      status: "sent",
      payload,
      reasoning: options.reasoning,
    };
    this.store.insert(message);
    this.store.touchConversation(message.chatId, message.ts);
    this.messages.push(message);
    const index = this.conversations.findIndex((c) => c.id === message.chatId);
    if (index >= 0) this.conversations[index] = { ...this.conversations[index]!, updatedAt: message.ts };
    this.publish("message", message);
    this.send({ type: "msg", message });
    return message;
  }

  /** 媒体文件落盘（内容寻址，同内容只存一份）。 */
  async saveMedia(bytes: Buffer, name: string, mime: string): Promise<MediaRecord> {
    const id = sha256Hex(bytes);
    const file = path.join(this.paths.mediaDir, id);
    if (!existsSync(file)) writeFileSync(file, bytes);
    const record: MediaRecord = { id, name, mime, size: bytes.length };
    this.store.saveMedia(record);
    return record;
  }

  mediaPathFor(mediaId: string): string {
    return path.join(this.paths.mediaDir, mediaId);
  }

  mediaRecord(mediaId: string): MediaRecord | null {
    return this.store.getMedia(mediaId);
  }

  private async onIncomingMessage(incoming: WhaleMessage, deviceId?: string): Promise<void> {
    if (incoming.sender !== "mobile") return;
    const stored: WhaleMessage = {
      ...incoming,
      senderId: deviceId ?? incoming.senderId ?? "mobile",
      chatId: incoming.chatId || "chat",
      seq: ++this.maxSeq,
      status: "delivered",
    };
    this.store.insert(stored);
    this.store.touchConversation(stored.chatId, stored.ts);
    this.messages.push(stored);
    this.unread += 1;
    this.unreadByChat[stored.chatId] = (this.unreadByChat[stored.chatId] ?? 0) + 1;
    this.publish("message", stored);
    this.send({ type: "msg", message: stored });
    this.send({ type: "ack", messageId: stored.id, status: "delivered" });
  }

  /** 收发相关的依赖包，给 receipts-service 用（保持消息数组引用不变）。 */
  private receiptDeps(): ReceiptDeps {
    return {
      store: this.store,
      send: (frame) => this.send(frame),
      publish: (topic, payload) => this.emit("event", { type: topic, data: payload }),
      messages: () => this.messages,
      replace: (id, patch) => {
        const index = this.messages.findIndex((m) => m.id === id);
        if (index >= 0) this.messages[index] = { ...this.messages[index]!, ...patch };
      },
      clearUnread: () => {
        this.unread = 0;
        this.unreadByChat = {};
      },
      log: (message) => log(this.paths, message),
    };
  }

  private onAck(frame: AckFrame, socket?: WebSocket): void {
    const deviceId = (socket ? this.connections.get(socket)?.peer.deviceId : undefined) ?? "unknown";
    applyAck(this.receiptDeps(), frame, deviceId);
  }


  async markAllRead(): Promise<void> {
    const pending = this.messages.filter((m) => m.sender === "mobile" && m.status !== "read");
    this.unread = 0;
    this.unreadByChat = {};
    if (pending.length === 0) {
      this.publish("read");
      return;
    }
    for (const message of pending) {
      this.store.updateStatus(message.id, "read");
      const index = this.messages.findIndex((m) => m.id === message.id);
      if (index >= 0) this.messages[index] = { ...this.messages[index]!, status: "read" };
      this.send({ type: "ack", messageId: message.id, status: "read" });
    }
    this.publish("read");
  }

  markReadUpTo(seq: number): void {
    for (const message of this.messages) {
      if (message.sender === "mobile" && message.seq <= seq && message.status !== "read") {
        this.store.updateStatus(message.id, "read");
        const index = this.messages.findIndex((m) => m.id === message.id);
        if (index >= 0) this.messages[index] = { ...this.messages[index]!, status: "read" };
        this.send({ type: "ack", messageId: message.id, status: "read" });
      }
    }
    this.unread = 0;
    this.publish("read");
  }

  sendTyping(typing: boolean, chatId = this.activeChatId): void {
    if (!this.socket) return;
    this.send({ type: "typing", chatId, typing });
  }

  /** 刚删掉的消息留 10 秒，够点一次「撤销」 */
  private undoBuffer = new Map<string, { message: WhaleMessage; timer: ReturnType<typeof setTimeout> }>();

  private rememberForUndo(message: WhaleMessage): void {
    const existing = this.undoBuffer.get(message.id);
    if (existing) clearTimeout(existing.timer);
    const timer = setTimeout(() => this.undoBuffer.delete(message.id), 10_000);
    timer.unref?.();
    this.undoBuffer.set(message.id, { message, timer });
  }

  /** 编辑自己发的文字消息：改库、改内存、推给对端。 */
  editMessage(id: string, text: string): WhaleMessage | null {
    const body = text.trim();
    if (!body) return null;
    const target = this.messages.find((m) => m.id === id);
    const payload = target?.payload;
    const kind = payload ? (payload as { type?: string }).type : undefined;
    if (payload && kind !== "text" && !(payload as { text?: string }).text) return null;
    const updated = this.store.updateText(id, body);
    if (!updated) return null;
    this.messages = this.messages.map((m) => (m.id === id ? updated : m));
    this.publish("message-edit", updated);
    this.send({ type: "msg", message: updated });
    return updated;
  }

  /** 撤销删除：把消息写回库里，并让它重新出现在对端的消息流里。 */
  undoDelete(ids: string[]): { restored: number } {
    const restored: string[] = [];
    for (const id of ids) {
      const entry = this.undoBuffer.get(id);
      if (!entry) continue;
      clearTimeout(entry.timer);
      this.undoBuffer.delete(id);
      this.store.insert(entry.message);
      this.store.forgetDeletion(id);
      this.send({ type: "msg", message: entry.message });
      restored.push(id);
    }
    if (restored.length > 0) {
      this.messages = this.store.recent(500);
      this.publish("messages-restored", { ids: restored });
      void this.pushConversations();
    }
    return { restored: restored.length };
  }

  deleteMessage(id: string): void {
    const target = this.messages.find((m) => m.id === id);
    this.store.delete(id);
    this.store.recordDeletion(id);
    if (target) this.rememberForUndo(target);
    this.messages = this.messages.filter((m) => m.id !== id);
    this.publish("message-delete", { id });
    // 就算本机已经没有这条（比如手机上还留着上次的副本），也要把 delete 帧发过去，
    // 不然手机端会一直挂着一条主机早就删掉的消息。
    if (this.supportsDeleteFrame()) {
      this.send({ type: "delete", messageId: id, chatId: target?.chatId ?? "" });
    }
    // 删完最后一条，会话列表里的预览也要跟着回退
    void this.pushConversations();
  }

  /** 0.3.0 起的客户端才处理 delete 帧，老 Flutter 端发了会报协议错。 */
  private supportsDeleteFrame(): boolean {
    const version = this.peerAppVersion.trim();
    if (!version) return false;
    const [major = 0, minor = 0] = version.split(".").map((part) => Number.parseInt(part, 10) || 0);
    return major > 0 || minor >= 3;
  }

  search(query: string): WhaleMessage[] {
    if (!query.trim()) return [];
    return this.store.search(query.trim());
  }

  // ---------------- 会话 ----------------

  /** 新建会话：群聊已经删掉了，现在只会建 AI 会话。 */
  async createConversation(title: string, role: string): Promise<ConversationInfo> {
    const info: ConversationInfo = {
      id: "ai:" + randomToken(4),
      title: title.trim() || "AI 会话",
      kind: "ai",
      role: role.trim(),
      updatedAt: Date.now(),
      members: [],
      announce: "",
    };
    this.store.saveConversation(info);
    this.conversations.push(info);
    this.publish("conversations");
    await this.pushConversations();
    return info;
  }

  async deleteConversation(id: string): Promise<void> {
    // 电脑 ↔ 手机这条对话是主对话，默认不允许删；只有 AI 会话能删
    if (!id.startsWith("ai:")) return;
    this.store.deleteConversation(id);
    this.conversations = this.conversations.filter((c) => c.id !== id);
    this.messages = this.messages.filter((m) => m.chatId !== id);
    if (this.activeChatId === id) this.activeChatId = "chat";
    this.publish("conversations");
    await this.pushConversations();
  }

  updateConversation(
    id: string,
    patch: {
      title?: string;
      role?: string;
      members?: string[];
      announce?: string;
      /** 本对话的拟人行为覆盖：传 {} 就是恢复跟随全局 */
      behavior?: Record<string, number>;
      /** 本对话的语音覆盖：传 {} 就是恢复跟随插件配置 */
      voice?: Record<string, unknown>;
    },
  ): ConversationInfo | null {
    const index = this.conversations.findIndex((c) => c.id === id);
    if (index < 0) return null;
    const current = this.conversations[index]!;
    const next: ConversationInfo = {
      ...current,
      title: patch.title !== undefined ? patch.title : current.title,
      role: patch.role !== undefined ? patch.role : current.role,
      announce: patch.announce !== undefined ? patch.announce : (current as { announce?: string }).announce ?? "",
      members: patch.members !== undefined ? patch.members : current.members ?? [],
      behavior: patch.behavior !== undefined ? normalizeConversationBehavior(patch.behavior) : current.behavior,
      voice: patch.voice !== undefined ? normalizeConversationVoice(patch.voice) : current.voice,
    };
    if (next.behavior && !Object.keys(next.behavior).length) delete next.behavior;
    if (next.voice && !Object.keys(next.voice).length) delete next.voice;
    this.store.saveConversation(next);
    this.conversations[index] = next;
    this.publish("conversations");
    return next;
  }

  // ---------------- 媒体授权 ----------------

  private authorizeMedia(headers: IncomingMessage["headers"], query?: string): boolean {
    if (this.mediaTokens.size === 0) this.refreshMediaTokens();
    const auth = headers["authorization"];
    const bearer = typeof auth === "string" && auth.startsWith("Bearer ") ? auth.slice(7) : null;
    // 手机端播视频时把 token 放在 query 里
    const candidate = bearer ?? query ?? null;
    if (!candidate) {
      this.noteMediaReject("没有带 token");
      return false;
    }
    if (this.mediaTokens.has(candidate)) return true;
    if (this.mediaToken === candidate) return true;
    this.noteMediaReject("token 不属于任何已配对设备");
    return false;
  }

  /** 媒体鉴权失败只记一条，避免刷屏；下次“图/语音发不出去”能从日志看出来。 */
  private lastMediaReject = 0;
  private noteMediaReject(reason: string): void {
    const now = Date.now();
    if (now - this.lastMediaReject < 5000) return;
    this.lastMediaReject = now;
    log(this.paths, "媒体鉴权被拒：" + reason + "（已配对设备 " + this.store.listPeers().length + " 台）");
  }

  /** DSH 插件接入 / 断开。 */
  attachPlugin(name: string): void {
    this.pluginClients += 1;
    this.pluginOnline = true;
    this.pluginName = name || "dsh-whale-chat";
    log(this.paths, "DSH 插件已接入：" + this.pluginName);
    this.publish("status");
  }

  detachPlugin(): void {
    this.pluginClients = Math.max(0, this.pluginClients - 1);
    if (this.pluginClients === 0) {
      this.pluginOnline = false;
      log(this.paths, "DSH 插件已断开");
      this.publish("status");
    }
  }

  authorizeMediaRequest(request: IncomingMessage): boolean {
    const url = new URL(request.url ?? "/", "http://localhost");
    return this.authorizeMedia(request.headers, url.searchParams.get("token") ?? undefined);
  }

  // ---------------- 状态快照 ----------------

  health(): Record<string, unknown> {
    return {
      ok: this.state === "running",
      device: this.deviceName,
      cursor: this.maxSeq,
      phoneOnline: this.phoneOnline,
      peer: this.peer?.name ?? null,
      protocol: 1,
      // AI 现在只走 DSH 插件（插件跑在 DSH 进程里），主机不再拉起任何桥
      aiMode: "dsh-plugin",
      pluginOnline: this.pluginOnline,
      pluginName: this.pluginName,
      lanIp: this.lanIp,
      wsPort: this.wsPort,
      mediaPort: this.mediaPort,
      apiPort: this.apiPort,
      dataDir: this.paths.root,
      // 数据安全：自检结果 + 最近一次备份，设置页会显示
      db: this.dataHealth(),
    };
  }

  snapshot(): Record<string, unknown> {
    return {
      tasks: this.tasksSnapshot(),
      health: this.health(),
      conversations: this.sortedConversations(),
      messages: this.messages.map(messageToJson),
      unread: this.unread,
      unreadByChat: this.unreadByChat,
      typing: this.peerTyping,
      pairing: this.pairing
        ? {
            code: this.pairingCode,
            expiresAt: this.pairing.expiresAt,
            host: this.pairing.hostAddress,
            port: this.pairing.port,
          }
        : null,
      prefs: this.prefsJson(),
      deco: {
        enabled: this.decoEnabled,
        self: this.decorationDoc("pc"),
        peer: this.decorationDoc(this.peer?.deviceId ?? "mobile"),
      },
    };
  }

  /** 长任务进度（翻唱 / 分离 / 换声…）：界面在输入框上面显示一个进度条。 */
  private readonly tasks = new Map<string, HostTask>();

  /** 插件上报进度：同一个 id 反复调用就是更新。 */
  setTask(input: Partial<HostTask> & { id: string; chatId: string }): HostTask {
    const now = Date.now();
    const prev = this.tasks.get(input.id);
    const task: HostTask = {
      id: input.id,
      chatId: input.chatId,
      kind: input.kind ?? prev?.kind ?? "task",
      stage: input.stage ?? prev?.stage ?? "running",
      label: input.label ?? prev?.label ?? "处理中",
      percent: clampPercent(input.percent ?? prev?.percent ?? -1),
      status: input.status ?? prev?.status ?? "running",
      note: input.note ?? prev?.note,
      // 插件可能比界面先知道开始时间（翻唱跑了好一会儿界面才刷新）
      startedAt: prev?.startedAt ?? (Number(input.startedAt) > 0 ? Number(input.startedAt) : now),
      updatedAt: now,
    };
    this.tasks.set(task.id, task);
    this.publish("task", { task: this.taskJson(task) });
    if (task.status !== "running") {
      // 收尾的任务留 8 秒，让界面能看到「完成」，然后自己消失
      const doneAt = now;
      const timer = setTimeout(() => {
        const current = this.tasks.get(task.id);
        if (!current || current.updatedAt !== doneAt) return;
        this.tasks.delete(task.id);
        this.publish("task", { removed: task.id });
      }, 8000);
      timer.unref?.();
    }
    return task;
  }

  tasksSnapshot(): Array<ReturnType<HostService["taskJson"]>> {
    const now = Date.now();
    for (const [id, task] of this.tasks) {
      // 10 分钟没更新的当场作废，别留一条卡住的进度条
      if (now - task.updatedAt > 10 * 60 * 1000) this.tasks.delete(id);
    }
    return [...this.tasks.values()].sort((a, b) => a.startedAt - b.startedAt).map((task) => this.taskJson(task));
  }

  private taskJson(task: HostTask): Record<string, unknown> {
    return {
      id: task.id,
      chatId: task.chatId,
      kind: task.kind,
      stage: task.stage,
      label: task.label,
      percent: task.percent,
      status: task.status,
      ...(task.note ? { note: task.note } : {}),
      startedAt: task.startedAt,
      updatedAt: task.updatedAt,
    };
  }

  private publish(type: string, data?: unknown): void {
    let payload = type === "message" && data ? messageToJson(data as WhaleMessage) : data;
    if (payload === undefined) {
      switch (type) {
        case "status":
          payload = this.health();
          break;
        case "typing":
          payload = { typing: this.peerTyping };
          break;
        case "pairing":
          payload = {
            pairing: this.pairing
              ? { code: this.pairingCode, expiresAt: this.pairing.expiresAt, host: this.pairing.hostAddress }
              : null,
          };
          break;
        case "peer":
          payload = { peer: this.peer, phoneOnline: this.phoneOnline };
          break;
        case "conversations":
          payload = { conversations: this.sortedConversations() };
          break;
        default:
          payload = undefined;
      }
    }
    this.emit("event", { type, data: payload });
  }
}

/** 本机局域网 IPv4（用于二维码里给手机连的地址）。 */
export function lanAddress(): string | null {
  const interfaces = networkInterfaces();
  const candidates: { name: string; address: string }[] = [];
  for (const [name, list] of Object.entries(interfaces)) {
    for (const item of list ?? []) {
      if (item.family === "IPv4" && !item.internal) candidates.push({ name, address: item.address });
    }
  }
  const preferred = candidates.find((c) => /wi-?fi|wlan|以太网|ethernet/i.test(c.name));
  return (preferred ?? candidates[0])?.address ?? null;
}

/** 长任务进度条（翻唱这类几分钟起步的活）。 */
export interface HostTask {
  id: string;
  chatId: string;
  kind: string;
  stage: string;
  label: string;
  /** 0~100；-1 表示进度不确定（只显示动效） */
  percent: number;
  status: "running" | "done" | "failed";
  note?: string;
  startedAt: number;
  updatedAt: number;
}

function clampPercent(value: number): number {
  const number = Number(value);
  if (!Number.isFinite(number) || number < 0) return -1;
  return Math.min(100, Math.round(number));
}


/** 本对话的拟人行为：只认这几个键，值夹到合理范围。 */
const CONVERSATION_BEHAVIOR_RANGES: Record<string, [number, number]> = {
  ignoreRate: [0, 0.2],
  observeMinMs: [0, 60000],
  observeMaxMs: [0, 120000],
  typoRate: [0, 0.1],
  recallRate: [0, 0.1],
  maxChars: [8, 120],
  maxBubbles: [1, 6],
  gapMinMs: [200, 10000],
  gapMaxMs: [200, 20000],
};

function normalizeConversationBehavior(raw: Record<string, number>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [key, value] of Object.entries(raw ?? {})) {
    const range = CONVERSATION_BEHAVIOR_RANGES[key];
    if (!range) continue;
    const number = Number(value);
    if (!Number.isFinite(number)) continue;
    out[key] = Math.min(range[1], Math.max(range[0], number));
  }
  return out;
}

function normalizeConversationVoice(raw: Record<string, unknown>): { mode?: "rvc" | "gpt"; id?: string; coverId?: string } {
  const out: { mode?: "rvc" | "gpt"; id?: string; coverId?: string } = {};
  if (raw?.mode === "rvc" || raw?.mode === "gpt") out.mode = raw.mode;
  const id = typeof raw?.id === "string" ? raw.id.trim() : "";
  if (id) out.id = id.slice(0, 48);
  const coverId = typeof raw?.coverId === "string" ? raw.coverId.trim() : "";
  if (coverId) out.coverId = coverId.slice(0, 48);
  return out;
}
