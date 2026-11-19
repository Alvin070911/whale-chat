/**
 * 鲸聊表情包格式 .wstk —— 一个自描述的容器。
 *
 *   magic   "WSTK"        4 字节
 *   version u8            1 字节，目前是 1
 *   kind    u8            0 = 静态（PNG），1 = 动图（GIF / APNG / WebP）
 *   mimeLen u8            内层 MIME 长度
 *   mime    mimeLen 字节  UTF-8，例如 image/png
 *   length  u32 大端      负载长度
 *   payload length 字节   实际图片数据
 *
 * 为什么要自己包一层：发送时只看后缀就能知道「这是表情包」，
 * 而且内层 MIME 被记住，显示时能还原成正确的图片而不是一个文件卡片。
 */

export const STICKER_MAGIC = "WSTK";
export const STICKER_EXT = ".wstk";
export const STICKER_MIME = "application/x-wstk";

export type StickerKind = "static" | "animated";

export interface StickerFile {
  kind: StickerKind;
  mime: string;
  bytes: Uint8Array;
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();

/** 打包成 .wstk。 */
export function encodeSticker(file: StickerFile): Uint8Array {
  const mime = encoder.encode(file.mime);
  if (mime.length > 255) throw new Error("MIME 太长");
  const out = new Uint8Array(4 + 1 + 1 + 1 + mime.length + 4 + file.bytes.length);
  let at = 0;
  out.set(encoder.encode(STICKER_MAGIC), at);
  at += 4;
  out[at++] = 1;
  out[at++] = file.kind === "animated" ? 1 : 0;
  out[at++] = mime.length;
  out.set(mime, at);
  at += mime.length;
  const view = new DataView(out.buffer, out.byteOffset + at, 4);
  view.setUint32(0, file.bytes.length);
  at += 4;
  out.set(file.bytes, at);
  return out;
}

/** 解开 .wstk；不是这个格式就返回 null。 */
export function decodeSticker(raw: Uint8Array): StickerFile | null {
  if (raw.length < 11) return null;
  if (decoder.decode(raw.slice(0, 4)) !== STICKER_MAGIC) return null;
  let at = 4;
  const version = raw[at++];
  if (version !== 1) return null;
  const kindByte = raw[at++];
  const mimeLen = raw[at++];
  const mime = decoder.decode(raw.slice(at, at + mimeLen));
  at += mimeLen;
  const view = new DataView(raw.buffer, raw.byteOffset + at, 4);
  const length = view.getUint32(0);
  at += 4;
  if (at + length > raw.length) return null;
  return {
    kind: kindByte === 1 ? "animated" : "static",
    mime,
    bytes: raw.slice(at, at + length),
  };
}

/** 判断一张图是不是「动」的（GIF / 动画 WebP / APNG）。 */
export function looksAnimated(mime: string, bytes: Uint8Array): boolean {
  if (mime === "image/gif") return true;
  if (mime === "image/apng") return true;
  if (mime === "image/webp") {
    // "RIFF....WEBP" 后面出现 ANIM 块就是动图
    const head = decoder.decode(bytes.slice(0, 64));
    return head.includes("WEBP") && head.includes("ANIM");
  }
  return false;
}
