import { describe, expect, it } from "vitest";
import { stickerBody, stickerContextLine, stickerFailureLine } from "../index.js";

describe("表情包", () => {
  it("请求体带 sender: dsh，不然会被记成电脑发的", () => {
    const body = stickerBody("abc123", "乃依", "ai:default");
    expect(body.sender).toBe("dsh");
    expect(body.kind).toBe("sticker");
    expect(body.chatId).toBe("ai:default");
    expect(body.mediaId).toBe("abc123");
    expect(body.name).toBe("乃依");
  });

  it("每轮都给当前清单（不靠变化检测）", () => {
    const line = stickerContextLine(["乃依", "猫猫"]);
    expect(line).toContain("乃依、猫猫");
    expect(line).toContain("[表情:名字]");
  });

  it("删光了要明确说没有", () => {
    const line = stickerContextLine([]);
    expect(line).toContain("一张表情包都没有");
    expect(line).toContain("别发");
  });

  it("同名去重前的脏数据也能处理", () => {
    const line = stickerContextLine(["  ", "乃依", ""]);
    expect(line).toContain("乃依");
    expect(line).not.toContain("、、");
  });

  it("拿不到列表（null）就不插入这行", () => {
    expect(stickerContextLine(null)).toBe("");
  });

  it("发失败的名字下一轮要提醒", () => {
    expect(stickerFailureLine("乃依")).toContain("乃依");
    expect(stickerFailureLine("")).toBe("");
  });
});
