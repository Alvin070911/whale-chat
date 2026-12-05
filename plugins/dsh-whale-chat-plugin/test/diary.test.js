import { describe, expect, it } from "vitest";
import { diaryBlock, diaryDateCandidates, localDate } from "../index.js";

// 2026-12-05 是周六
const now = new Date(2026, 11, 5, 20, 0, 0);

describe("日记日期识别", () => {
  it("今天/昨天/前天/大前天", () => {
    expect(diaryDateCandidates("今天好累", now)).toEqual(["2026-12-05"]);
    expect(diaryDateCandidates("昨晚没睡好", now)).toEqual(["2026-12-04"]);
    expect(diaryDateCandidates("前天去看了电影", now)).toEqual(["2026-12-03"]);
    expect(diaryDateCandidates("大前天搬家", now)).toEqual(["2026-12-02"]);
  });

  it("上周三 / 这周三 / 周一", () => {
    expect(diaryDateCandidates("上周三干嘛了", now)).toEqual(["2026-11-25"]);
    expect(diaryDateCandidates("这周三下雨", now)).toEqual(["2026-12-02"]);
    expect(diaryDateCandidates("周一挺忙", now)).toEqual(["2026-11-30"]);
  });

  it("X月X日 / X月X号", () => {
    expect(diaryDateCandidates("12月3日那天下雪了", now)).toEqual(["2026-12-03"]);
    expect(diaryDateCandidates("11月28号", now)).toEqual(["2026-11-28"]);
  });

  it("完整日期", () => {
    expect(diaryDateCandidates("2026-11-20 那天", now)).toEqual(["2026-11-20"]);
  });

  it("没提日期就不返回", () => {
    expect(diaryDateCandidates("在吗，吃饭没", now)).toEqual([]);
    expect(diaryDateCandidates("", now)).toEqual([]);
  });

  it("同一天只出现一次", () => {
    expect(diaryDateCandidates("今天和昨天，今天再说一次", now)).toEqual(["2026-12-04", "2026-12-05"]);
  });
});

describe("日记注入块", () => {
  it("日期写成几年几月几日，并带上原文", () => {
    const block = diaryBlock([{ date: "2026-12-03", text: "今天下雪了，很冷。" }]);
    expect(block).toContain("2026年12月3日的日记");
    expect(block).toContain("今天下雪了，很冷。");
    expect(block).toContain("别编造");
  });

  it("没有日记就不注入", () => {
    expect(diaryBlock([])).toBe("");
    expect(diaryBlock([{ date: "2026-12-03", text: "" }])).toBe("");
  });
});

describe("本地日期", () => {
  it("offset 能往前推", () => {
    expect(localDate(now)).toBe("2026-12-05");
    expect(localDate(now, -1)).toBe("2026-12-04");
  });
});
