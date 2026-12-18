import { describe, expect, it } from "vitest";
import { diaryCatchUpDate, proactiveIdleReady, reconnectDelayMs } from "../index.js";

describe("客户端没开时插件休眠：重连退避", () => {
  it("2s → 3s → 5s，之后一直 5s，不刷日志", () => {
    expect(reconnectDelayMs(0)).toBe(2000);
    expect(reconnectDelayMs(1)).toBe(3000);
    expect(reconnectDelayMs(2)).toBe(5000);
    expect(reconnectDelayMs(3)).toBe(5000);
    expect(reconnectDelayMs(99)).toBe(5000);
    expect(reconnectDelayMs(-1)).toBe(2000);
    expect(reconnectDelayMs(undefined)).toBe(2000);
  });
});

describe("客户端连上后才补写日记", () => {
  const at = (hour, minute) => new Date(2026, 11, 18, hour, minute, 0, 0);

  it("过了 22:30 补今天", () => {
    expect(diaryCatchUpDate(at(22, 30))).toBe("2026-12-18");
    expect(diaryCatchUpDate(at(23, 59))).toBe("2026-12-18");
  });

  it("白天没到点不补", () => {
    expect(diaryCatchUpDate(at(22, 29))).toBe("");
    expect(diaryCatchUpDate(at(12, 0))).toBe("");
    expect(diaryCatchUpDate(at(5, 0))).toBe("");
  });

  it("凌晨 5 点前补昨天", () => {
    expect(diaryCatchUpDate(at(0, 0))).toBe("2026-12-17");
    expect(diaryCatchUpDate(at(3, 30))).toBe("2026-12-17");
    expect(diaryCatchUpDate(at(4, 59))).toBe("2026-12-17");
  });

  it("日记时间可配置", () => {
    expect(diaryCatchUpDate(at(9, 59), 10, 0)).toBe("");
    expect(diaryCatchUpDate(at(10, 0), 10, 0)).toBe("2026-12-18");
  });
});

describe("主动开口：客户端得一直在跑且安静够久", () => {
  const now = new Date(2026, 11, 18, 23, 0, 0).getTime();
  const idle = 45 * 60 * 1000;

  it("客户端没开（onlineSince=0）不主动", () => {
    expect(proactiveIdleReady(now, 0, 0, idle)).toBe(false);
    expect(proactiveIdleReady(now, 0, now - 10 * 60 * 60 * 1000, idle)).toBe(false);
  });

  it("客户端刚打开不算安静够久", () => {
    expect(proactiveIdleReady(now, now - 1000, 0, idle)).toBe(false);
    expect(proactiveIdleReady(now, now - 20 * 60000, 0, idle)).toBe(false);
  });

  it("客户端开着超过 idle 才主动", () => {
    expect(proactiveIdleReady(now, now - 45 * 60000, 0, idle)).toBe(true);
    expect(proactiveIdleReady(now, now - 60 * 60000, 0, idle)).toBe(true);
  });

  it("最近有用户消息就重新计时", () => {
    expect(proactiveIdleReady(now, now - 60 * 60000, now - 10 * 60000, idle)).toBe(false);
    expect(proactiveIdleReady(now, now - 60 * 60000, now - 50 * 60000, idle)).toBe(true);
  });
});
