import { describe, expect, it } from "vitest";

import { parseCoverProgress } from "../index.js";

describe("翻唱进度：从 dfy-voice 日志里读", () => {
  it("分离人声的百分比（真实日志行）", () => {
    const step = parseCoverProgress("[2026-12-08T05:33:11.639Z] cover uvr separate 78%");
    expect(step).toEqual({ stage: "uvr", label: "分离人声 78%", percent: 78 });
  });

  it("开始 / 提交 / 分离完成 / 收尾", () => {
    expect(parseCoverProgress("cover uvr start")).toEqual({ stage: "uvr", label: "分离人声", percent: 0 });
    expect(parseCoverProgress("cover uvr submitted id=b0cf7b9538e84472 model=HP2_all_vocals")).toEqual({
      stage: "uvr",
      label: "分离人声",
      percent: 0,
    });
    expect(parseCoverProgress("[2026-12-08T05:34:10.583Z] cover uvr done")).toEqual({
      stage: "rvc",
      label: "换成大肥鱼音色",
      percent: -1,
    });
    expect(parseCoverProgress("cover done voice=yu01 dur=260.47s elapsed=1221.4s")).toEqual({
      stage: "mix",
      label: "混音完成",
      percent: 100,
    });
  });

  it("百分比夹在 0~100，认不出的行返回 null", () => {
    expect(parseCoverProgress("[ts] cover uvr separate 340%")?.percent).toBe(100);
    expect(parseCoverProgress("13:33:11 | INFO | yuvoice | GET /api/v1/jobs/92f744f08e6b45ce -> 200")).toBe(null);
    expect(parseCoverProgress("")).toBe(null);
    expect(parseCoverProgress(null)).toBe(null);
  });
});
