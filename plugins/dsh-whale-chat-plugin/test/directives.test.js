import { describe, expect, it } from "vitest";
import { planOutgoing } from "../index.js";

describe("表情包位置", () => {
  it("写在句首：先发表情", () => {
    const plan = planOutgoing("[表情:乃依]乖，躺好就别再想事啦");
    expect(plan.parts).toEqual([
      { kind: "sticker", name: "乃依" },
      { kind: "text", text: "乖，躺好就别再想事啦" },
    ]);
  });

  it("写在句尾：后发表情", () => {
    const plan = planOutgoing("乖，躺好就别再想事啦 [表情:乃依]");
    expect(plan.parts).toEqual([
      { kind: "text", text: "乖，躺好就别再想事啦" },
      { kind: "sticker", name: "乃依" },
    ]);
  });

  it("写在中间：文字分两条，表情夹在中间", () => {
    const plan = planOutgoing("先抱一下 [表情:乃依] 再去睡");
    expect(plan.parts).toEqual([
      { kind: "text", text: "先抱一下" },
      { kind: "sticker", name: "乃依" },
      { kind: "text", text: "再去睡" },
    ]);
  });

  it("没有表情包时只有一段文字", () => {
    expect(planOutgoing("就一句话").parts).toEqual([{ kind: "text", text: "就一句话" }]);
  });

  it("语音和图分别收走，不掺进文字顺序", () => {
    const plan = planOutgoing("[说:晚安] [图:月亮] 睡了 [表情:乃依]");
    expect(plan.voice).toEqual(["晚安"]);
    expect(plan.image).toEqual(["月亮"]);
    expect(plan.parts).toEqual([
      { kind: "text", text: "睡了" },
      { kind: "sticker", name: "乃依" },
    ]);
  });

  it("多个表情包按出现顺序排", () => {
    const plan = planOutgoing("[表情:a]中间[表情:b]");
    expect(plan.parts).toEqual([
      { kind: "sticker", name: "a" },
      { kind: "text", text: "中间" },
      { kind: "sticker", name: "b" },
    ]);
  });

  it("表情包前后不留空格", () => {
    const plan = planOutgoing("  [表情:乃依]  睡了  ");
    expect(plan.parts).toEqual([
      { kind: "sticker", name: "乃依" },
      { kind: "text", text: "睡了" },
    ]);
  });
});
import { shouldSkipReply, replyRuleLine } from "../index.js";

describe("该不该说话", () => {
  it("只回 [Skip] 就什么都不发", () => {
    expect(shouldSkipReply("[Skip]")).toBe(true);
    expect(shouldSkipReply("[skip]")).toBe(true);
    expect(shouldSkipReply("  [ SKIP ]  \n")).toBe(true);
    expect(shouldSkipReply("[跳过]")).toBe(true);
  });

  it("带着文字写 [Skip] 也算跳过", () => {
    expect(shouldSkipReply("晚安[Skip]")).toBe(true);
  });

  it("普通回复不跳过", () => {
    expect(shouldSkipReply("晚安")).toBe(false);
    expect(shouldSkipReply("跳过")).toBe(false);
    expect(shouldSkipReply("[表情:乃依]")).toBe(false);
  });

  it("每轮都提醒模型可以不回", () => {
    const line = replyRuleLine();
    expect(line).toContain("[Skip]");
    expect(line).toContain("晚安");
  });
});
import { closingKey } from "../index.js";

describe("收尾重复", () => {
  it("整句就是一句告别才算", () => {
    expect(closingKey("晚安")).toBe("晚安");
    expect(closingKey(" 晚安～ ")).toBe("晚安");
    expect(closingKey("晚安。")).toBe("晚安");
    expect(closingKey("拜拜")).toBe("拜拜");
    expect(closingKey("明天见")).toBe("明天见");
    expect(closingKey("我睡了")).toBe("我睡了");
  });

  it("还带着别的话就不算收尾", () => {
    expect(closingKey("晚安啦今天真累")).toBe("");
    expect(closingKey("今天真累 晚安")).toBe("");
    expect(closingKey("好的")).toBe("");
    expect(closingKey("在吗")).toBe("");
  });
});
