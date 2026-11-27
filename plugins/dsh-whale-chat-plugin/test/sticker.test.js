import { describe, expect, it } from "vitest";
import { stickerBody } from "../index.js";

describe("表情包", () => {
  it("请求体带 sender: dsh，不然会被记成电脑发的", () => {
    const body = stickerBody("abc123", "乃依", "ai:default");
    expect(body.sender).toBe("dsh");
    expect(body.kind).toBe("sticker");
    expect(body.chatId).toBe("ai:default");
    expect(body.mediaId).toBe("abc123");
    expect(body.name).toBe("乃依");
  });
});
