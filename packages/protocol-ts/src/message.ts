import { ProtocolError } from "./errors.js";
import { MessagePayload, MessageType, payloadFromJson, payloadToJson, toMessageType } from "./payload.js";
import { Json, asObject, optInt, optString, reqInt, reqNonEmptyString } from "./util.js";

export type MessageStatus = "sending" | "sent" | "delivered" | "read" | "failed";

const STATUSES: MessageStatus[] = ["sending", "sent", "delivered", "read", "failed"];

export function toMessageStatus(value: unknown): MessageStatus {
  if (typeof value === "string" && (STATUSES as string[]).includes(value)) {
    return value as MessageStatus;
  }
  throw new ProtocolError(`未知消息状态: ${String(value)}`, "status");
}

export const SENDERS = { pc: "pc", mobile: "mobile", dsh: "dsh" } as const;

export interface WhaleMessage {
  id: string;
  chatId: string;
  sender: string;
  ts: number;
  seq: number;
  replyTo?: string;
  status: MessageStatus;
  payload: MessagePayload;
  reasoning?: string;
  /**
   * 真正发这条消息的那台设备（"pc" / deviceId / "dsh"）。
   * sender 只有 pc/mobile/dsh 三档，多设备时分不出是谁，装扮要按这个字段归因。
   */
  senderId?: string;
  /** 编辑过的话，这里是最后一次编辑的时间 */
  editedAt?: number;
}

export function messageType(message: WhaleMessage): MessageType {
  return message.payload.type;
}

export function messageToJson(message: WhaleMessage): Json {
  return {
    id: message.id,
    chatId: message.chatId,
    sender: message.sender,
    ts: message.ts,
    seq: message.seq,
    ...(message.replyTo ? { replyTo: message.replyTo } : {}),
    status: message.status,
    ...(message.reasoning ? { reasoning: message.reasoning } : {}),
    ...(message.senderId ? { senderId: message.senderId } : {}),
    ...(message.editedAt ? { editedAt: message.editedAt } : {}),
    type: message.payload.type,
    payload: payloadToJson(message.payload),
  };
}

export function messageFromJson(json: Json): WhaleMessage {
  const type = toMessageType(json["type"]);
  const message: WhaleMessage = {
    id: reqNonEmptyString(json, "id"),
    chatId: reqNonEmptyString(json, "chatId"),
    sender: reqNonEmptyString(json, "sender"),
    ts: reqInt(json, "ts"),
    seq: reqInt(json, "seq"),
    replyTo: optString(json, "replyTo"),
    status: json["status"] === undefined ? "sent" : toMessageStatus(json["status"]),
    payload: payloadFromJson(type, asObject(json["payload"], "payload")),
    reasoning: optString(json, "reasoning"),
    senderId: optString(json, "senderId"),
    editedAt: optInt(json, "editedAt"),
  };
  validateMessage(message);
  return message;
}

export function validateMessage(message: WhaleMessage): void {
  if (!message.id.trim()) throw new ProtocolError("消息 id 不能为空", "id");
  if (!message.chatId.trim()) throw new ProtocolError("chatId 不能为空", "chatId");
  if (!message.sender.trim()) throw new ProtocolError("sender 不能为空", "sender");
  if (!(message.ts > 0)) throw new ProtocolError("ts 必须是正数毫秒时间戳", "ts");
  if (message.seq < 0) throw new ProtocolError("seq 不能为负", "seq");
}

export function withMessage(
  message: WhaleMessage,
  patch: Partial<WhaleMessage>,
): WhaleMessage {
  return { ...message, ...patch };
}
