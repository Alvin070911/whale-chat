import { describe, expect, it } from "vitest";
import { messageFromJson, messageToJson, payloadFromJson, payloadToJson } from "../src/index.js";
import { VECTOR } from "./vectors.js";

describe("消息模型", () => {
  it("解析 Dart 端序列化的消息并原样还原", () => {
    const message = messageFromJson(VECTOR.message);
    expect(message.id).toBe("m-vector");
    expect(message.payload).toEqual({ type: "text", text: "今天的鱼有点咸" });
    expect(message.reasoning).toBe("先想想");
    expect(messageToJson(message)).toEqual(VECTOR.message);
  });

  it("图片/文件/贴纸/系统/通话载荷往返", () => {
    const cases = [
      { type: "image", mediaId: "sha256:abc", width: 100, height: 200, size: 9, mimeType: "image/png" },
      { type: "video", mediaId: "sha256:v", durationMs: 3000, size: 12, mimeType: "video/mp4" },
      { type: "voice", mediaId: "sha256:a", durationMs: 1500, size: 5, mimeType: "audio/mp4" },
      { type: "file", mediaId: "sha256:f", name: "a.pdf", size: 3, mimeType: "application/pdf" },
      { type: "sticker", stickerId: "🐋", packId: "sea" },
      { type: "system", text: "已配对", code: "paired" },
      { type: "call-offer", callId: "c1", phase: "offer", sdp: "v=0" },
    ] as const;

    for (const payload of cases) {
      const json = payloadToJson(payload as never);
      const back = payloadFromJson(payload.type as never, json);
      expect(back).toEqual(payload);
    }
  });

  it("payload 的 type 与消息 type 不一致时报错", () => {
    const json = { ...VECTOR.message, type: "image" };
    expect(() => messageFromJson(json)).toThrow();
  });

  it("未知类型抛错", () => {
    expect(() => messageFromJson({ ...VECTOR.message, type: "hologram" })).toThrow();
  });
});
