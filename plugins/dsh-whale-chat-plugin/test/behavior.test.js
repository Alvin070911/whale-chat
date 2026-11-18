import { describe, expect, it } from "vitest";
import { applyTypo, canSpeakProactively, observeDelay, shouldIgnore, shouldRecall } from "../index.js";

describe("行为层：制造不完美", () => {
  it("忽略概率按随机值判定", () => {
    expect(shouldIgnore(0.05, () => 0.01)).toBe(true);
    expect(shouldIgnore(0.05, () => 0.5)).toBe(false);
    expect(shouldIgnore(0, () => 0)).toBe(false);
  });

  it("观望窗口落在区间内", () => {
    const low = observeDelay(8000, 25000, () => 0);
    const high = observeDelay(8000, 25000, () => 0.999);
    expect(low).toBe(8000);
    expect(high).toBeGreaterThanOrEqual(24000);
    expect(high).toBeLessThanOrEqual(25000);
  });

  it("错字只在中段换位，不碰首尾", () => {
    const original = "今天真的好热啊";
    const typos = [];
    for (let i = 0; i < 40; i += 1) {
      const out = applyTypo(original, 1, () => i / 40);
      if (out !== original) typos.push(out);
    }
    expect(typos.length).toBeGreaterThan(0);
    for (const typo of typos) {
      expect(typo.length).toBe(original.length);
      expect(typo[0]).toBe(original[0]);
      expect([...typo].sort().join("")).toBe([...original].sort().join(""));
    }
  });

  it("太短的句子不打错字", () => {
    expect(applyTypo("嗯", 1, () => 0)).toBe("嗯");
  });

  it("撤回概率按随机值判定", () => {
    expect(shouldRecall(0.02, () => 0.001)).toBe(true);
    expect(shouldRecall(0.02, () => 0.9)).toBe(false);
  });

  it("主动发言受当日额度和冷却限制", () => {
    const now = Date.now();
    expect(canSpeakProactively({ dayKey: new Date(now).toDateString(), count: 0, lastAt: 0 }, now, {
      maxPerDay: 2,
      minGapMs: 3600000,
    })).toBe(true);
    expect(canSpeakProactively({ dayKey: new Date(now).toDateString(), count: 2, lastAt: 0 }, now, {
      maxPerDay: 2,
      minGapMs: 3600000,
    })).toBe(false);
    expect(canSpeakProactively({ dayKey: new Date(now).toDateString(), count: 1, lastAt: now - 1000 }, now, {
      maxPerDay: 2,
      minGapMs: 3600000,
    })).toBe(false);
    expect(canSpeakProactively({ dayKey: "", count: 0, lastAt: 0 }, now, { maxPerDay: 0 })).toBe(false);
  });
});
