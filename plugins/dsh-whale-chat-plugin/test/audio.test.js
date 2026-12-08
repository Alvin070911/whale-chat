import { describe, expect, it } from "vitest";

import { isAudioMessage, isVoiceMessage, looksLikeSong } from "../index.js";

describe("哪些消息算音频", () => {
  it("语音条一定是音频", () => {
    expect(isAudioMessage({ type: "voice", payload: {} })).toBe(true);
    expect(isAudioMessage({ type: "voice", payload: { mimeType: "", name: "" } })).toBe(true);
  });

  it("音频文件按 mime 或后缀认，手机录的是 webm", () => {
    expect(isAudioMessage({ type: "file", payload: { mimeType: "audio/mpeg", name: "a.mp3" } })).toBe(true);
    expect(isAudioMessage({ type: "file", payload: { mimeType: "", name: "voice.webm" } })).toBe(true);
    expect(isAudioMessage({ type: "file", payload: { mimeType: "audio/x-m4a", name: "b" } })).toBe(true);
    expect(isAudioMessage({ type: "file", payload: { mimeType: "", name: "song.flac" } })).toBe(true);
  });

  it("图片、文件、文字都不算", () => {
    expect(isAudioMessage({ type: "image", payload: { mimeType: "image/png", name: "a.png" } })).toBe(false);
    expect(isAudioMessage({ type: "file", payload: { mimeType: "application/pdf", name: "a.pdf" } })).toBe(false);
    expect(isAudioMessage({ type: "text", payload: { text: "你好" } })).toBe(false);
    expect(isAudioMessage(null)).toBe(false);
  });
});

describe("语音条和音频文件要分开处理", () => {
  it("voice 类型、或名字是 voice.* 算语音条", () => {
    expect(isVoiceMessage({ type: "voice", payload: {} })).toBe(true);
    expect(isVoiceMessage({ type: "file", payload: { name: "voice.m4a" } })).toBe(true);
    expect(isVoiceMessage({ type: "file", payload: { name: "song.mp3" } })).toBe(false);
  });
});

describe("转不出文字时按不按歌处理", () => {
  it("超过 60 秒、超大文件、时长未知的整轨无损都当歌", () => {
    expect(looksLikeSong({ durationMs: 61000 }, "a.mp3")).toBe(true);
    expect(looksLikeSong({ durationMs: 0 }, "勾指起誓.flac")).toBe(true);
    expect(looksLikeSong({ size: 119 * 1024 * 1024 }, "a.flac")).toBe(true);
    expect(looksLikeSong({ durationMs: 3000, size: 9 * 1024 * 1024 }, "a.mp3")).toBe(true);
  });

  it("短语音、短 wav 录音都不算歌", () => {
    expect(looksLikeSong({ durationMs: 3000, size: 46000 }, "voice.webm")).toBe(false);
    expect(looksLikeSong({ size: 156878 }, "meeting.wav")).toBe(false);
    expect(looksLikeSong({ durationMs: 2000 }, "a.wav")).toBe(false);
    expect(looksLikeSong({}, "")).toBe(false);
  });
});
