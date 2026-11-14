import { describe, expect, it } from "vitest";
import {
  frameFromJson, frameFromJsonString, frameToJson, frameToJsonString,
  type WireFrame,
} from "../src/index.js";

const samples: WireFrame[] = [
  { type: "hello", deviceId: "dev-1", deviceName: "手机", platform: "android", appVersion: "0.1.0", since: 42 },
  { type: "welcome", serverName: "ALVIN-PC", cursor: 128, paired: true },
  { type: "pair.request", token: "t1", deviceName: "手机", devicePublicKey: "abc" },
  { type: "pair.ok", deviceId: "dev-1", serverPublicKey: "srv", pairedAt: 1763000000000 },
  {
    type: "msg",
    message: {
      id: "m1", chatId: "chat", sender: "mobile", ts: 1, seq: 1,
      status: "sent", payload: { type: "text", text: "在" },
    },
  },
  { type: "ack", messageId: "m1", status: "read" },
  { type: "typing", chatId: "chat", typing: true },
  { type: "sync.req", after: 10, limit: 200 },
  { type: "sync.res", messages: [], cursor: 10, hasMore: false },
  {
    type: "conversations",
    conversations: [
      { id: "chat", title: "聊天", kind: "chat", role: "", updatedAt: 0 },
      { id: "ai:default", title: "大肥鱼", kind: "ai", role: "鲸鱼", updatedAt: 5 },
    ],
  },
  { type: "call", callId: "c1", signal: "offer", media: "video", sdp: "v=0" },
  { type: "ping" },
  { type: "pong" },
  { type: "error", code: "unpaired", message: "没配对" },
];

describe("控制帧", () => {
  it("每种帧都能 JSON 往返", () => {
    for (const frame of samples) {
      const decoded = frameFromJsonString(frameToJsonString(frame));
      expect(frameToJson(decoded)).toEqual(frameToJson(frame));
      expect(decoded.type).toBe(frame.type);
    }
  });

  it("版本不兼容直接拒绝", () => {
    expect(() => frameFromJson({ v: 99, type: "ping", body: {} })).toThrow();
  });

  it("未知帧类型拒绝", () => {
    expect(() => frameFromJson({ v: 1, type: "telepathy", body: {} })).toThrow();
  });

  it("ack 只接受 delivered/read", () => {
    expect(() => frameFromJson({ v: 1, type: "ack", body: { messageId: "m", status: "sent" } })).toThrow();
  });
});
