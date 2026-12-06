import { describe, expect, it } from "vitest";

import { voiceFromSynthesize } from "../index.js";

describe("语音合成结果", () => {
  it("dfy_voice 返回文件才算成功", () => {
    const made = voiceFromSynthesize(
      { ok: true, file: "C:/tmp/a.wav", mode: "rvc", sampleRate: 40000, duration: 3.68 },
      () => true,
    );
    expect(made.file).toBe("C:/tmp/a.wav");
    expect(made.mime).toBe("audio/wav");
    expect(made.sampleRate).toBe(40000);
    expect(made.durationMs).toBe(3680);
  });

  it("gpt 模式没给采样率时按 48k", () => {
    const made = voiceFromSynthesize({ file: "b.wav", mode: "gpt" }, () => true);
    expect(made.sampleRate).toBe(48000);
  });

  it("没文件或者文件不存在都算失败", () => {
    expect(voiceFromSynthesize({ ok: true }, () => true)).toBe(null);
    expect(voiceFromSynthesize({ file: "x.wav" }, () => false)).toBe(null);
    expect(voiceFromSynthesize(null, () => true)).toBe(null);
  });
});