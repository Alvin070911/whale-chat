import { ProtocolError } from "./errors.js";
import { Json, optInt, optString, reqInt, reqNonEmptyString, reqString } from "./util.js";

/** 消息类型，与 Dart 端 wireName 完全一致。 */
export type MessageType =
  | "text"
  | "image"
  | "video"
  | "voice"
  | "file"
  | "sticker"
  | "system"
  | "call-offer"
  | "call-answer"
  | "call-ice";

const MESSAGE_TYPES: MessageType[] = [
  "text",
  "image",
  "video",
  "voice",
  "file",
  "sticker",
  "system",
  "call-offer",
  "call-answer",
  "call-ice",
];

export function toMessageType(value: unknown): MessageType {
  if (typeof value === "string" && (MESSAGE_TYPES as string[]).includes(value)) {
    return value as MessageType;
  }
  throw new ProtocolError(`未知消息类型: ${String(value)}`, "type");
}

export const MAX_TEXT_LENGTH = 100000;

export interface TextPayload { type: "text"; text: string }
export interface ImagePayload {
  type: "image"; mediaId: string; width?: number; height?: number;
  size?: number; mimeType?: string; caption?: string;
}
export interface VideoPayload {
  type: "video"; mediaId: string; durationMs: number; width?: number; height?: number;
  size?: number; mimeType?: string; thumbMediaId?: string;
}
export interface VoicePayload {
  type: "voice"; mediaId: string; durationMs: number; size?: number; mimeType: string;
  /** 早期把 mp3 / wav 当语音条发出去时留下的名字：有名字的按文件显示 */
  name?: string;
}
export interface FilePayload {
  type: "file"; mediaId: string; name: string; size: number; mimeType: string;
}
/** 表情包：用 mediaId 指向媒体，名字只做展示；stickerId 是早期字段，保留兼容。 */
export interface StickerPayload {
  type: "sticker";
  mediaId?: string;
  name?: string;
  stickerId?: string;
  packId?: string;
}
export interface SystemPayload { type: "system"; text: string; code?: string }
export interface CallPayload {
  type: "call-offer" | "call-answer" | "call-ice";
  callId: string;
  phase: "offer" | "answer" | "ice";
  sdp?: string;
  candidate?: string;
}

export type MessagePayload =
  | TextPayload | ImagePayload | VideoPayload | VoicePayload
  | FilePayload | StickerPayload | SystemPayload | CallPayload;

export function payloadToJson(payload: MessagePayload): Json {
  switch (payload.type) {
    case "text":
      return { text: payload.text };
    case "image":
      return compact({
        mediaId: payload.mediaId, width: payload.width, height: payload.height,
        size: payload.size, mimeType: payload.mimeType, caption: payload.caption,
      });
    case "video":
      return compact({
        mediaId: payload.mediaId, durationMs: payload.durationMs, width: payload.width,
        height: payload.height, size: payload.size, mimeType: payload.mimeType,
        thumbMediaId: payload.thumbMediaId,
      });
    case "voice":
      return compact({
        mediaId: payload.mediaId, durationMs: payload.durationMs, size: payload.size,
        mimeType: payload.mimeType, name: payload.name,
      });
    case "file":
      return { mediaId: payload.mediaId, name: payload.name, size: payload.size, mimeType: payload.mimeType };
    case "sticker":
      return compact({
    mediaId: payload.mediaId,
    name: payload.name,
    stickerId: payload.stickerId,
    packId: payload.packId,
  });
    case "system":
      return compact({ text: payload.text, code: payload.code });
    case "call-offer":
    case "call-answer":
    case "call-ice":
      return compact({
        callId: payload.callId, phase: payload.phase, sdp: payload.sdp, candidate: payload.candidate,
      });
  }
}

export function payloadFromJson(type: MessageType, json: Json): MessagePayload {
  const payload = decode(type, json);
  if (payload.type !== type) {
    throw new ProtocolError(`载荷类型与消息 type 不一致（${payload.type} != ${type}）`, "payload");
  }
  return payload;
}

function decode(type: MessageType, json: Json): MessagePayload {
  switch (type) {
    case "text": {
      const text = reqString(json, "text");
      if (text.length > MAX_TEXT_LENGTH) throw new ProtocolError("文本过长", "text");
      return { type, text };
    }
    case "image":
      return {
        type, mediaId: reqNonEmptyString(json, "mediaId"), width: optInt(json, "width"),
        height: optInt(json, "height"), size: optInt(json, "size"),
        mimeType: optString(json, "mimeType"), caption: optString(json, "caption"),
      };
    case "video":
      return {
        type, mediaId: reqNonEmptyString(json, "mediaId"), durationMs: reqInt(json, "durationMs"),
        width: optInt(json, "width"), height: optInt(json, "height"), size: optInt(json, "size"),
        mimeType: optString(json, "mimeType"), thumbMediaId: optString(json, "thumbMediaId"),
      };
    case "voice":
      return {
        type, mediaId: reqNonEmptyString(json, "mediaId"), durationMs: reqInt(json, "durationMs"),
        size: optInt(json, "size"), mimeType: optString(json, "mimeType") ?? "audio/aac",
        name: optString(json, "name"),
      };
    case "file":
      return {
        type, mediaId: reqNonEmptyString(json, "mediaId"), name: reqNonEmptyString(json, "name"),
        size: reqInt(json, "size"), mimeType: optString(json, "mimeType") ?? "application/octet-stream",
      };
    case "sticker":
      // 容错：老数据可能只有 stickerId，新的只有 mediaId，两种都收
    return {
      type,
      mediaId: optString(json, "mediaId"),
      name: optString(json, "name"),
      stickerId: optString(json, "stickerId") ?? optString(json, "mediaId") ?? "",
      packId: optString(json, "packId"),
    };
    case "system":
      return { type, text: reqString(json, "text"), code: optString(json, "code") };
    case "call-offer":
    case "call-answer":
    case "call-ice": {
      const phase = reqString(json, "phase");
      if (phase !== "offer" && phase !== "answer" && phase !== "ice") {
        throw new ProtocolError(`未知通话阶段: ${phase}`, "phase");
      }
      const expected: MessageType =
        phase === "offer" ? "call-offer" : phase === "answer" ? "call-answer" : "call-ice";
      if (expected !== type) throw new ProtocolError("通话阶段与消息类型不一致", "phase");
      return {
        type, callId: reqNonEmptyString(json, "callId"), phase,
        sdp: optString(json, "sdp"), candidate: optString(json, "candidate"),
      };
    }
  }
}

function compact(json: Json): Json {
  const out: Json = {};
  for (const [key, value] of Object.entries(json)) {
    if (value !== undefined) out[key] = value;
  }
  return out;
}
