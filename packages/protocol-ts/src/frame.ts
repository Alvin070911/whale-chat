import { ProtocolError } from "./errors.js";
import { WhaleMessage, messageFromJson, messageToJson, toMessageStatus } from "./message.js";
import { Json, asObject, optBool, optInt, optString, parseJsonObject, reqBool, reqInt, reqNonEmptyString, reqString } from "./util.js";

export const PROTOCOL_VERSION = 1;

export type ConversationKind = "chat" | "ai" | "group";

/** 单个 AI 对话自己的设置：只放改过的项，没填的跟随全局。 */
export interface ConversationBehavior {
  ignoreRate?: number;
  observeMinMs?: number;
  observeMaxMs?: number;
  typoRate?: number;
  recallRate?: number;
  maxChars?: number;
  maxBubbles?: number;
  gapMinMs?: number;
  gapMaxMs?: number;
  [key: string]: number | undefined;
}

export interface ConversationVoice {
  /** rvc = 快的旧音色 / gpt = 大肥鱼高质量 */
  mode?: "rvc" | "gpt";
  /** 说话音色 id（dfy_voice 的 voices 里的 id） */
  id?: string;
  /** 翻唱音色 id */
  coverId?: string;
}

export interface ConversationInfo {
  /** 群公告，只有群聊用得上 */
  announce?: string;
  id: string;
  title: string;
  kind: ConversationKind;
  role: string;
  /** 本对话独立的拟人行为（缺省跟随全局） */
  behavior?: ConversationBehavior;
  /** 本对话独立的语音音色（缺省跟随插件配置） */
  voice?: ConversationVoice;
  /** 群聊成员：设备 id 或 "dsh"（大肥鱼）。 */
  members?: string[];
  updatedAt: number;
}

/** 嵌套对象宽容解析：不是对象就当没填，别让老数据把整条会话解析炸掉。 */
function optionalObject(value: unknown): Json | undefined {
  if (value && typeof value === "object" && !Array.isArray(value)) return value as Json;
  return undefined;
}

export function conversationFromJson(json: Json): ConversationInfo {
  const kind = reqString(json, "kind");
  if (kind !== "chat" && kind !== "ai" && kind !== "group") {
    throw new ProtocolError("未知会话类型: " + kind, "kind");
  }
  const info: ConversationInfo = {
    id: reqNonEmptyString(json, "id"),
    title: reqString(json, "title"),
    kind,
    role: optString(json, "role") ?? "",
    updatedAt: optInt(json, "updatedAt") ?? 0,
  };
  const announce = optString(json, "announce");
  if (announce) info.announce = announce;
  const behavior = optionalObject(json["behavior"]);
  if (behavior) {
    const numbers: ConversationBehavior = {};
    for (const [key, value] of Object.entries(behavior)) {
      if (typeof value === "number" && Number.isFinite(value)) numbers[key as keyof ConversationBehavior] = value;
    }
    if (Object.keys(numbers).length) info.behavior = numbers;
  }
  const voice = optionalObject(json["voice"]);
  if (voice) {
    const parsed: ConversationVoice = {};
    const mode = optString(voice, "mode");
    if (mode === "rvc" || mode === "gpt") parsed.mode = mode;
    const id = optString(voice, "id");
    if (id) parsed.id = id;
    const coverId = optString(voice, "coverId");
    if (coverId) parsed.coverId = coverId;
    if (Object.keys(parsed).length) info.voice = parsed;
  }
  if (Array.isArray(json.members)) {
    const members: string[] = [];
    for (const item of json.members as Json[]) {
      if (typeof item === "string") members.push(item);
    }
    info.members = members;
  }
  return info;
}

export function conversationToJson(info: ConversationInfo): Json {
  return {
    id: info.id,
    title: info.title,
    kind: info.kind,
    ...(info.role ? { role: info.role } : {}),
    ...(info.behavior && Object.keys(info.behavior).length ? { behavior: info.behavior } : {}),
    ...(info.voice && Object.keys(info.voice).length ? { voice: info.voice } : {}),
    updatedAt: info.updatedAt,
    // 群公告和成员必须一起发出去，否则手机端拿到的会话是"空的"
    ...(info.announce ? { announce: info.announce } : {}),
    ...(info.members && info.members.length ? { members: info.members } : {}),
  };
}

export type CallSignal = "offer" | "answer" | "ice" | "bye";

export interface FrameBase { frameId?: string }

export interface HelloFrame extends FrameBase {
  type: "hello"; deviceId: string; deviceName: string; platform: string;
  appVersion: string; since: number;
}
export interface WelcomeFrame extends FrameBase {
  type: "welcome"; serverName: string; cursor: number; paired: boolean;
}
export interface PairRequestFrame extends FrameBase {
  type: "pair.request"; token: string; deviceName: string; devicePublicKey: string;
}
export interface PairOkFrame extends FrameBase {
  type: "pair.ok"; deviceId: string; serverPublicKey: string; pairedAt: number;
}
export interface MessageFrame extends FrameBase { type: "msg"; message: WhaleMessage }
export interface AckFrame extends FrameBase {
  type: "ack"; messageId: string; status: "delivered" | "read";
}
export interface TypingFrame extends FrameBase { type: "typing"; chatId: string; typing: boolean }
export interface SyncRequestFrame extends FrameBase { type: "sync.req"; after: number; limit: number }
export interface SyncResponseFrame extends FrameBase {
  type: "sync.res"; messages: WhaleMessage[]; cursor: number; hasMore: boolean;
}
export interface ConversationsFrame extends FrameBase {
  type: "conversations"; conversations: ConversationInfo[];
}
export interface DeleteFrame extends FrameBase { type: "delete"; messageId: string; chatId: string }
/** 删除墓碑：手机重连时拿这份列表清掉本地残留（主机已经删掉的消息）。 */
export interface DeletionsFrame extends FrameBase { type: "deletions"; ids: string[] }
export interface CallFrame extends FrameBase {
  type: "call"; callId: string; signal: CallSignal; media: string;
  sdp?: string; candidate?: string;
}
/** 空间：一条帧走所有操作，payload 是任意 JSON。 */
/** 手机端要求新建会话（群聊 / AI）。 */
export interface ConversationCreateFrame extends FrameBase {
  type: "conversation.create";
  kind?: string;
  title?: string;
  role?: string;
}
export interface ConversationCreatedFrame extends FrameBase {
  type: "conversation.created";
  conversation: ConversationInfo;
}

export interface SpaceFrame extends FrameBase { type: "space"; op: string; payload: Json }
/** 装扮：同样用 op + payload，op 有 set / get / catalog / state。 */
export interface DecoFrame extends FrameBase { type: "deco"; op: string; payload: Json }
export interface PingFrame extends FrameBase { type: "ping" }
export interface PongFrame extends FrameBase { type: "pong" }
export interface ErrorFrame extends FrameBase { type: "error"; code: string; message: string }

export type WireFrame =
  | HelloFrame | WelcomeFrame | PairRequestFrame | PairOkFrame | MessageFrame
  | AckFrame | TypingFrame | SyncRequestFrame | SyncResponseFrame | ConversationsFrame
  | DeleteFrame | DeletionsFrame | CallFrame | SpaceFrame | DecoFrame | PingFrame | PongFrame | ErrorFrame
  | ConversationCreateFrame | ConversationCreatedFrame;

export function frameToJson(frame: WireFrame): Json {
  return {
    v: PROTOCOL_VERSION,
    type: frame.type,
    ...(frame.frameId ? { id: frame.frameId } : {}),
    body: bodyToJson(frame),
  };
}

export function frameToJsonString(frame: WireFrame): string {
  return JSON.stringify(frameToJson(frame));
}

function bodyToJson(frame: WireFrame): Json {
  switch (frame.type) {
    case "hello":
      return {
        deviceId: frame.deviceId, deviceName: frame.deviceName, platform: frame.platform,
        appVersion: frame.appVersion, since: frame.since,
      };
    case "welcome":
      return { serverName: frame.serverName, cursor: frame.cursor, paired: frame.paired };
    case "pair.request":
      return { token: frame.token, deviceName: frame.deviceName, devicePublicKey: frame.devicePublicKey };
    case "pair.ok":
      return { deviceId: frame.deviceId, serverPublicKey: frame.serverPublicKey, pairedAt: frame.pairedAt };
    case "msg":
      return messageToJson(frame.message);
    case "ack":
      return { messageId: frame.messageId, status: frame.status };
    case "typing":
      return { chatId: frame.chatId, typing: frame.typing };
    case "sync.req":
      return { after: frame.after, limit: frame.limit };
    case "sync.res":
      return {
        messages: frame.messages.map(messageToJson),
        cursor: frame.cursor, hasMore: frame.hasMore,
      };
    case "conversations":
      return { conversations: frame.conversations.map(conversationToJson) };
    case "call":
      return {
        callId: frame.callId, signal: frame.signal, media: frame.media,
        ...(frame.sdp !== undefined ? { sdp: frame.sdp } : {}),
        ...(frame.candidate !== undefined ? { candidate: frame.candidate } : {}),
      };
    case "delete":
      return { messageId: frame.messageId, chatId: frame.chatId };
    case "deletions":
      return { ids: frame.ids };
    case "space":
    case "deco":
      return { op: frame.op, payload: frame.payload };
    case "ping":
    case "pong":
      return {};
    case "error":
      return { code: frame.code, message: frame.message };
    default:
      return {};
  }
}

export function frameFromJsonString(raw: string): WireFrame {
  return frameFromJson(parseJsonObject(raw, "frame"));
}

export function frameFromJson(json: Json): WireFrame {
  const version = reqInt(json, "v");
  if (version !== PROTOCOL_VERSION) {
    throw new ProtocolError(`协议版本不兼容：本端 ${PROTOCOL_VERSION}，对端 ${version}`, "v");
  }
  const type = reqString(json, "type");
  const body = json["body"] === undefined ? {} : asObject(json["body"], "body");
  const frameId = optString(json, "id");
  const base = frameId ? { frameId } : {};

  switch (type) {
    case "hello":
      return {
        ...base, type,
        deviceId: reqNonEmptyString(body, "deviceId"),
        deviceName: reqString(body, "deviceName"),
        platform: reqString(body, "platform"),
        appVersion: optString(body, "appVersion") ?? "",
        since: optInt(body, "since") ?? 0,
      };
    case "welcome":
      return {
        ...base, type,
        serverName: reqString(body, "serverName"),
        cursor: reqInt(body, "cursor"),
        paired: optBool(body, "paired") ?? true,
      };
    case "pair.request":
      return {
        ...base, type,
        token: reqNonEmptyString(body, "token"),
        deviceName: reqString(body, "deviceName"),
        devicePublicKey: reqNonEmptyString(body, "devicePublicKey"),
      };
    case "pair.ok":
      return {
        ...base, type,
        deviceId: reqNonEmptyString(body, "deviceId"),
        serverPublicKey: reqNonEmptyString(body, "serverPublicKey"),
        pairedAt: reqInt(body, "pairedAt"),
      };
    case "msg":
      return { ...base, type, message: messageFromJson(body) };
    case "ack": {
      const status = toMessageStatus(reqString(body, "status"));
      if (status !== "delivered" && status !== "read") {
        throw new ProtocolError("ack 只允许 delivered/read", "status");
      }
      return { ...base, type, messageId: reqNonEmptyString(body, "messageId"), status };
    }
    case "typing":
      return {
        ...base, type,
        chatId: reqNonEmptyString(body, "chatId"),
        typing: reqBool(body, "typing"),
      };
    case "sync.req":
      return {
        ...base, type,
        after: reqInt(body, "after"),
        limit: optInt(body, "limit") ?? 200,
      };
    case "sync.res": {
      const raw = body["messages"];
      if (!Array.isArray(raw)) throw new ProtocolError("messages 应为数组", "messages");
      return {
        ...base, type,
        messages: raw.map((item) => messageFromJson(asObject(item, "messages[]"))),
        cursor: reqInt(body, "cursor"),
        hasMore: optBool(body, "hasMore") ?? false,
      };
    }
    case "conversations": {
      const raw = body["conversations"];
      if (!Array.isArray(raw)) throw new ProtocolError("conversations 应为数组", "conversations");
      return {
        ...base, type,
        conversations: raw.map((item) => conversationFromJson(asObject(item, "conversations[]"))),
      };
    }
    case "call": {
      const signal = reqString(body, "signal");
      if (!["offer", "answer", "ice", "bye"].includes(signal)) {
        throw new ProtocolError(`未知通话信令: ${signal}`, "signal");
      }
      return {
        ...base, type,
        callId: reqNonEmptyString(body, "callId"),
        signal: signal as CallSignal,
        media: optString(body, "media") ?? "audio",
        sdp: optString(body, "sdp"),
        candidate: optString(body, "candidate"),
      };
    }
    case "delete":
      return {
        ...base, type,
        messageId: reqNonEmptyString(body, "messageId"),
        chatId: reqString(body, "chatId"),
      };
    case "deletions": {
      const raw = body["ids"];
      const list = Array.isArray(raw) ? raw.filter((item): item is string => typeof item === "string") : [];
      return { ...base, type, ids: list };
    }
    case "space":
    case "deco":
      return {
        ...base,
        type,
        op: reqNonEmptyString(body, "op"),
        payload: (body["payload"] === undefined ? {} : asObject(body["payload"], "payload")) as Json,
      };
    case "ping":
      return { ...base, type };
    case "pong":
      return { ...base, type };
    case "error":
      return {
        ...base, type,
        code: reqNonEmptyString(body, "code"),
        message: reqString(body, "message"),
      };
    default:
      throw new ProtocolError(`未知帧类型: ${type}`, "type");
  }
}