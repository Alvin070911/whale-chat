import { describe, expect, it } from "vitest";
import { formatOutgoing } from "../index.js";

describe("发送格式（对齐《NapCat 拟人化》的硬规则）", () => {
  it("抹掉 Markdown 标记", () => {
    expect(formatOutgoing("**今天**真热\n# 标题\n> 引用")).toEqual(["今天真热", "标题", "引用"]);
  });

  it("抹掉星号动作和括号旁白", () => {
    expect(formatOutgoing("*摇头* 不行\n（小声）算了")).toEqual(["不行", "算了"]);
  });

  it("去掉句尾句号", () => {
    expect(formatOutgoing("行吧。")).toEqual(["行吧"]);
  });

  it("按行拆条，一轮不超过 maxBubbles", () => {
    const result = formatOutgoing("一\n二\n三\n四", { maxBubbles: 3 });
    expect(result.length).toBe(3);
    // 并条也不留空格
    expect(result[2]).toBe("三四");
  });

  it("一条里有空格就分成两条气泡", () => {
    expect(formatOutgoing("前半句 后半句", { maxBubbles: 4 })).toEqual(["前半句", "后半句"]);
  });

  it("气泡中间不留空格", () => {
    for (const bubble of formatOutgoing("a b c d e", { maxBubbles: 2 })) {
      expect(bubble.includes(" ")).toBe(false);
    }
  });

  it("太长的行在句读处切开", () => {
    const result = formatOutgoing("今天好热啊真的热死了。空调续命中。晚上吃啥呢", {
      maxBubbles: 4,
      maxChars: 12,
    });
    expect(result.length).toBeGreaterThan(1);
    expect(result.every((line) => line.length <= 12)).toBe(true);
  });

  it("编号列表也要清掉", () => {
    const result = formatOutgoing("1. 多喝水\n2. 早点睡", { maxBubbles: 4 });
    expect(result).toEqual(["多喝水", "早点睡"]);
  });

  it("空内容返回空数组", () => {
    expect(formatOutgoing("   \n  ")).toEqual([]);
  });
});
