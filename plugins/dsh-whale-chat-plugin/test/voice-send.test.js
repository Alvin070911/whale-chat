import { describe, expect, it } from "vitest";

import { channelRuleLine, voiceRuleLine, planOutgoing } from "../index.js";

describe("每轮都告诉模型怎么发语音", () => {
  it("语音指令是 [说:…]，并且强调主人要语音时不能只回文字", () => {
    const line = voiceRuleLine();
    expect(line).toContain("[说:");
    expect(line).toContain("主人");
    expect(line).toMatch(/不要只回文字|一定要用/);
  });

  it("频道规则说清楚：这是鲸聊，别用 QQ / 分享工具往外发", () => {
    const line = channelRuleLine();
    expect(line).toContain("鲸聊");
    expect(line).toContain("[说:");
    expect(line).toContain("[表情:");
    expect(line).toMatch(/QQ|分享/);
  });
});

describe("[说:…] 解析", () => {
  it("只写一条语音时，没有文字段", () => {
    const plan = planOutgoing("[说:听好了啊就这一句]");
    expect(plan.voice).toEqual(["听好了啊就这一句"]);
    expect(plan.parts).toEqual([]);
  });

  it("文字和语音一起写，两样都有", () => {
    const plan = planOutgoing("你先听着\n[说:这就给你念]");
    expect(plan.voice).toEqual(["这就给你念"]);
    expect(plan.parts.map((part) => part.text).join("")).toContain("你先听着");
  });
});
