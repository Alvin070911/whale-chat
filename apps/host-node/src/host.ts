import { EventEmitter } from "node:events";
import { createServer, IncomingMessage, Server, ServerResponse } from "node:http";
import { WebSocket, WebSocketServer } from "ws";
import { randomBytes, createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { networkInterfaces } from "node:os";
import path from "node:path";

import {
  AckFrame,
  CallFrame,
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
};

export function newMessageId(): string {
  return "m_" + Date.now().toString(36) + "_" + randomBytes(3).toString("hex");
}

export function randomToken(bytes = 8): string {
  return randomBytes(bytes).toString("base64url");
}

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
    this.identity = loadIdentity(paths);
    this.loadPrefs();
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

  get mediaToken(): string | null {
    return this.sessionSecret ? this.sessionSecret.toString("base64") : null;
  }

  /** 配对二维码内容。 */
  get pairingCode(): string | null {
    if (!this.pairing) return null;
    return pairingUri({
      host: this.pairing.hostAddress,
      port: this.pairing.port,
      token: this.pairing.token,
      publicKeyBase64: this.pairing.publicKeyBase64,
      name: this.pairing.deviceName,
    });
  }

  // ---------------- 初始化 ----------------

  init(): void {
    this.peer = this.store.getPeer();
    this.seedConversations();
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
        authorize: (request) => this.authorizeMediaRequest(request),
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
    const session: PairingSession = {
      token: randomToken(16),
      expiresAt: Date.now() + 5 * 60 * 1000,
      hostAddress: this.lanIp ?? "127.0.0.1",
      port: this.wsPort,
      publicKeyBase64: this.publicKeyBase64,
      deviceName: this.deviceName,
    };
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
        await this.onIncomingMessage(frame.message);
        return;
      case "ack":
        this.onAck(frame, socket);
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
      case "ping":
        this.send({ type: "pong" });
        return;
      case "call":
        this.emit("event", { type: "call", data: frame });
        this.publish("call");
        return;
      default:
        log(this.paths, "主机不认识这个帧: " + frame.type);
    }
  }

  /** 手机上的空间：一条 space 帧处理所有读写。 */
  private async onSpace(op: string, payload: Record<string, unknown>): Promise<void> {
    const text = (value: unknown) => (typeof value === "string" ? value : "");
    const reply = (data: Record<string, unknown>) => this.send({ type: "space", op, payload: data });
    try {
      switch (op) {
        case "list":
          reply({
            moments: this.store.listMoments(60),
            photos: this.store.listPhotos(""),
            notes: this.store.listGuestbook(100),
          });
          return;
        case "conversation.delete": {
          const id = text(payload.id);
          if (id && id !== "chat") {
            await this.deleteConversation(id);
            await this.pushConversations();
          }
          reply({ ok: true });
          return;
        }
        case "moment.add": {
          const moment = this.store.addMoment({
            author: text(payload.author) === "dsh" ? "dsh" : "pc",
            text: text(payload.text),
            images: Array.isArray(payload.images) ? (payload.images as string[]) : [],
          });
          reply({ moment });
          return;
        }
        case "moment.like":
          this.store.toggleLike(text(payload.id), "pc");
          reply({ moments: this.store.listMoments(60) });
          return;
        case "moment.comment":
          this.store.addComment(text(payload.id), "pc", text(payload.text));
          reply({ moments: this.store.listMoments(60) });
          return;
        case "moment.delete":
          this.store.deleteMoment(text(payload.id));
          reply({ moments: this.store.listMoments(60) });
          return;
        case "photo.add": {
          const photo = this.store.addPhoto({
            mediaId: text(payload.mediaId),
            caption: text(payload.caption),
            album: text(payload.album) || "默认",
          });
          reply({ photo });
          return;
        }
        case "photo.delete":
          this.store.deletePhoto(text(payload.id));
          reply({ photos: this.store.listPhotos("") });
          return;
        case "note.add": {
          const note = this.store.addGuestbookNote("pc", text(payload.text));
          reply({ note });
          return;
        }
        case "note.delete":
          this.store.deleteGuestbookNote(text(payload.id));
          reply({ notes: this.store.listGuestbook(100) });
          return;
        default:
          reply({ error: "unknown op" });
      }
    } catch (error) {
      reply({ error: String(error) });
    }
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
    let channel: SecureChannel;
    try {
      const peerKey = fromB64(known.publicKeyBase64);
      const secret = deriveSessionSecret(this.identity, peerKey);
      channel = SecureChannel.forHost(secret);
      this.sessionSecret = secret;
    } catch (error) {
      log(this.paths, "会话密钥推导失败: " + String(error));
      socket.close();
      return;
    }
    this.peer = known;
    this.channel = channel;
    this.connections.set(socket, { peer: known, channel });
    this.peerAppVersion = hello.appVersion ?? "";
    this.phoneOnline = true;
    this.publish("status");
    this.send({ type: "welcome", serverName: this.deviceName, cursor: this.maxSeq, paired: true });
    this.pushConversations();
  }

  private async onPairRequest(socket: WebSocket, request: PairRequestFrame): Promise<void> {
    const session = this.pairing;
    if (!session || Date.now() > session.expiresAt || session.token !== request.token) {
      this.rawSend(socket, {
        v: 1, type: "error",
        body: { code: "pair-failed", message: "配对码无效或已过期，请重新生成" },
      });
      socket.close();
      return;
    }
    let peerKey: Buffer;
    try {
      peerKey = fromB64(request.devicePublicKey);
      if (peerKey.length !== 32) throw new Error("设备公钥长度不对");
    } catch (error) {
      this.rawSend(socket, {
        v: 1, type: "error",
        body: { code: "pair-failed", message: error instanceof Error ? error.message : "设备公钥不对" },
      });
      return;
    }
    const nextPeer: Peer = {
      deviceId: "dev_" + randomToken(6),
      name: request.deviceName.trim() || "手机",
      publicKeyBase64: peerKey.toString("base64"),
      pairedAt: Date.now(),
    };
    this.store.savePeer(nextPeer);
    this.peer = nextPeer;
    this.sessionSecret = deriveSessionSecret(this.identity, peerKey);
    this.channel = SecureChannel.forHost(this.sessionSecret);
    this.connections.set(socket, { peer: nextPeer, channel: this.channel });
    this.pairing = null;
    this.phoneOnline = true;
    this.rawSend(socket, {
      v: 1, type: "pair.ok",
      body: { deviceId: nextPeer.deviceId, serverPublicKey: this.publicKeyBase64, pairedAt: nextPeer.pairedAt },
    });
    this.publish("peer");
    this.send({ type: "welcome", serverName: this.deviceName, cursor: this.maxSeq, paired: true });
    this.pushConversations();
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
    options: { replyTo?: string; sender?: string; chatId?: string; reasoning?: string } = {},
  ): Promise<WhaleMessage> {
    const message: WhaleMessage = {
      id: newMessageId(),
      chatId: options.chatId ?? this.activeChatId,
      sender: options.sender ?? "pc",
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

  private async onIncomingMessage(incoming: WhaleMessage): Promise<void> {
    if (incoming.sender !== "mobile") return;
    const stored: WhaleMessage = {
      ...incoming,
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

  private onAck(frame: AckFrame, socket?: WebSocket): void {
    // 多设备：回执按设备记，消息状态取聚合值（任一设备已读即已读）
    const deviceId = (socket ? this.connections.get(socket)?.peer.deviceId : undefined) ?? "unknown";
    let status: WhaleMessage["status"] = frame.status;
    try {
      status = this.store.recordAck(frame.messageId, deviceId, frame.status);
    } catch (error) {
      log(this.paths, "记录回执失败: " + String(error));
      this.store.updateStatus(frame.messageId, frame.status);
    }
    const index = this.messages.findIndex((m) => m.id === frame.messageId);
    if (index >= 0) this.messages[index] = { ...this.messages[index]!, status };
    this.publish("ack", { messageId: frame.messageId, status, deviceId });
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

  sendCallFrame(frame: CallFrame): void {
    this.send(frame);
  }

  sendTyping(typing: boolean, chatId = this.activeChatId): void {
    if (!this.socket) return;
    this.send({ type: "typing", chatId, typing });
  }

  deleteMessage(id: string): void {
    const target = this.messages.find((m) => m.id === id);
    this.store.delete(id);
    this.messages = this.messages.filter((m) => m.id !== id);
    this.publish("message-delete", { id });
    if (target && this.supportsDeleteFrame()) {
      this.send({ type: "delete", messageId: id, chatId: target.chatId });
    }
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

  async createConversation(
    title: string,
    role: string,
    kind: "ai" | "group" = "ai",
    members: string[] = [],
  ): Promise<ConversationInfo> {
    // 群默认成员：这台电脑 + 大肥鱼 + 当前所有已配对设备
    const defaultMembers =
      kind === "group"
        ? ["pc", "dsh", ...this.store.listPeers().map((peer) => peer.deviceId)]
        : [];
    const info: ConversationInfo = {
      id: (kind === "group" ? "group:" : "ai:") + randomToken(4),
      title: title.trim() || (kind === "group" ? "群聊" : "AI 会话"),
      kind,
      role: kind === "group" ? "" : role.trim(),
      updatedAt: Date.now(),
      members: kind === "group" ? (members.length ? members : defaultMembers) : [],
    };
    this.store.saveConversation(info);
    this.conversations.push(info);
    this.publish("conversations");
    await this.pushConversations();
    return info;
  }

  async deleteConversation(id: string): Promise<void> {
    if (id === "chat") return;
    this.store.deleteConversation(id);
    this.conversations = this.conversations.filter((c) => c.id !== id);
    this.messages = this.messages.filter((m) => m.chatId !== id);
    if (this.activeChatId === id) this.activeChatId = "chat";
    this.publish("conversations");
    await this.pushConversations();
  }

  updateConversation(
    id: string,
    patch: { title?: string; role?: string; members?: string[] },
  ): ConversationInfo | null {
    const index = this.conversations.findIndex((c) => c.id === id);
    if (index < 0) return null;
    const current = this.conversations[index]!;
    const next: ConversationInfo = {
      ...current,
      title: patch.title !== undefined ? patch.title : current.title,
      role: patch.role !== undefined ? patch.role : current.role,
      members: patch.members !== undefined ? patch.members : current.members ?? [],
    };
    this.store.saveConversation(next);
    this.conversations[index] = next;
    this.publish("conversations");
    return next;
  }

  // ---------------- 媒体授权 ----------------

  private authorizeMedia(headers: IncomingMessage["headers"], query?: string): boolean {
    const token = this.mediaToken;
    if (!token) return false;
    const auth = headers["authorization"];
    if (typeof auth === "string" && auth === "Bearer " + token) return true;
    // 手机端播视频时把 token 放在 query 里
    if (query && query === token) return true;
    return false;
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
    };
  }

  snapshot(): Record<string, unknown> {
    return {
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
