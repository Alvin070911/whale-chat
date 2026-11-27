import { describe, expect, it } from "vitest";
import { stickerBody, stickerUpdateHint } from "../index.js";

describe("表情包", () => {
  it("请求体带 sender: dsh，不然会被记成电脑发的", () => {
    const body = stickerBody("abc123", "乃依", "ai:default");
    expect(body.sender).toBe("dsh");
    expect(body.kind).toBe("sticker");
    expect(body.chatId).toBe("ai:default");
    expect(body.mediaId).toBe("abc123");
    expect(body.name).toBe("乃依");
  });

  it("列表没变就不打扰", () => {
    expect(stickerUpdateHint("乃依、猫猫", ["乃依", "猫猫"])).toBe("");
  });

  it("加了新表情包要告诉 AI", () => {
    const hint = stickerUpdateHint("乃依", ["乃依", "猫猫"]);
    expect(hint).toContain("表情包更新");
    expect(hint).toContain("乃依、猫猫");
  });

  it("删光了要明确说不能再发", () => {
    const hint = stickerUpdateHint("乃依", []);
    expect(hint).toContain("表情包更新");
    expect(hint).toContain("不要再发");
  });

  it("第一次（没有历史签名）不插入提示", () => {
    expect(stickerUpdateHint(null, ["乃依"])).toBe("");
  });

  it("拿不到列表（null）时不误判", () => {
    expect(stickerUpdateHint("乃依", null)).toBe("");
  });
});
