import { describe, expect, it } from "vitest";
import {
  diaryBlock,
  diaryDateCandidates,
  diaryRuleLine,
  extractDiaryMood,
  localDate,
  parseDiaryDirective,
} from "../index.js";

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
import { extractDiaryMedia } from "../index.js";

describe("日记里的附件标记", () => {
  it("抽出表情包和图，剩下的才是正文", () => {
    const parsed = extractDiaryMedia("今天去了海边 [表情:乃依] 风很大 [图:海边的落日] 回来吃了面");
    expect(parsed.stickers).toEqual(["乃依"]);
    expect(parsed.images).toEqual(["海边的落日"]);
    expect(parsed.text).toContain("今天去了海边");
    expect(parsed.text).toContain("回来吃了面");
    expect(parsed.text).not.toContain("[表情");
    expect(parsed.text).not.toContain("[图");
  });

  it("没有标记就原样返回", () => {
    const parsed = extractDiaryMedia("就一句普通的话");
    expect(parsed).toEqual({ text: "就一句普通的话", stickers: [], images: [] });
  });
});

describe("注入块带作者", () => {
  it("区分谁写的", () => {
    const block = diaryBlock([
      { date: "2026-12-03", text: "我去吃了火锅", author: "pc" },
      { date: "2026-12-03", text: "今天很冷", author: "dsh" },
    ]);
    expect(block).toContain("主人写的");
    expect(block).toContain("你写的");
  });
});

describe("随时写日记：模型输出的 [日记 日期] 指令", () => {
  it("只写 [日记]：默认今天，前面的话当回复", () => {
    const parsed = parseDiaryDirective("记下了\n[日记]\n今天和她去江边走了走，风很大。", now);
    expect(parsed.before).toBe("记下了");
    expect(parsed.date).toBe("");
    expect(parsed.body).toContain("江边");
  });

  it("[日记 2026-12-03]：写到指定日期", () => {
    const parsed = parseDiaryDirective("[日记 2026-12-03] 那天下雪了。", now);
    expect(parsed.date).toBe("2026-12-03");
    expect(parsed.body).toBe("那天下雪了。");
  });

  it("[日记 昨天]：认相对日期", () => {
    const parsed = parseDiaryDirective("好\n[日记 昨天] 昨晚没睡好。", now);
    expect(parsed.before).toBe("好");
    expect(parsed.date).toBe("2026-12-04");
  });

  it("未来日期当今天（日记只能写今天和以前）", () => {
    const parsed = parseDiaryDirective("[日记 2026-12-20] 明天的事", now);
    expect(parsed.date).toBe("2026-12-05");
  });

  it("没有日记指令返回 null", () => {
    expect(parseDiaryDirective("今天天气不错", now)).toBeNull();
  });
});

describe("日记心情标记", () => {
  it("抽出 [心情:开心]，正文里不留标记", () => {
    const parsed = extractDiaryMood("[心情:开心]\n今天吃到了想吃的火锅。");
    expect(parsed.mood).toBe("开心");
    expect(parsed.text).toBe("今天吃到了想吃的火锅。");
  });

  it("全角冒号 / 多个只取第一个", () => {
    const parsed = extractDiaryMood("[心情：累] 好困 [心情:开心]");
    expect(parsed.mood).toBe("累");
    expect(parsed.text).toBe("好困");
  });

  it("没写心情就是空", () => {
    expect(extractDiaryMood("今天挺普通")).toEqual({ mood: "", text: "今天挺普通" });
  });
});

describe("日记规则行", () => {
  it("告诉模型今天几号、怎么写", () => {
    const line = diaryRuleLine(now);
    expect(line).toContain("写日记");
    expect(line).toContain("2026-12-05");
    expect(line).toContain("[心情:");
  });
});
