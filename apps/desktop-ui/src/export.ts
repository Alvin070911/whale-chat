import type { ConversationInfo, WhaleMessage } from "./types";
import { dayLabel, hourMinute, previewText } from "./format";

/** 导出时对人名的统一说法 */
function whoOf(message: WhaleMessage): string {
  if (message.sender === "pc") return "电脑";
  if (message.sender === "dsh") return "大肥鱼";
  if (message.sender === "mobile") return "手机";
  return message.sender || "未知";
}

function payloadText(message: WhaleMessage): string {
  const payload = message.payload ?? {};
  const kind = message.type ?? (payload as { type?: string }).type;
  if (kind === "text") return String((payload as { text?: string }).text ?? "");
  if (kind === "image") return "[图片]";
  if (kind === "video") return "[视频]";
  if (kind === "voice") return "[语音]";
  if (kind === "file") return "[文件] " + String((payload as { name?: string }).name ?? "");
  if (kind === "sticker") return "[表情包]";
  return previewText(message as never);
}

/** Markdown：按天分组，引用回复写成引用块 */
export function chatToMarkdown(conversation: ConversationInfo | null, messages: WhaleMessage[]): string {
  const title = conversation?.title ?? "聊天";
  const lines: string[] = [];
  lines.push("# 鲸聊 · " + title);
  lines.push("");
  lines.push("> 导出时间：" + new Date().toLocaleString("zh-CN"));
  lines.push("> 共 " + messages.length + " 条消息");
  lines.push("");
  let lastDay = "";
  const byId = new Map(messages.map((item) => [item.id, item]));
  for (const message of messages) {
    const day = dayLabel(message.ts);
    if (day !== lastDay) {
      lastDay = day;
      lines.push("## " + day);
      lines.push("");
    }
    if (message.replyTo) {
      const source = byId.get(message.replyTo);
      if (source) {
        lines.push("> 回复 " + whoOf(source) + "：" + payloadText(source).slice(0, 60));
      }
    }
    lines.push("**" + whoOf(message) + "** · " + hourMinute(message.ts));
    lines.push("");
    const body = payloadText(message);
    for (const row of body.split("\n")) lines.push(row);
    lines.push("");
  }
  return lines.join("\n");
}

type Ctx = CanvasRenderingContext2D;

function wrapText(ctx: Ctx, text: string, maxWidth: number): string[] {
  const rows: string[] = [];
  for (const paragraph of text.split("\n")) {
    let line = "";
    for (const char of Array.from(paragraph)) {
      const next = line + char;
      if (ctx.measureText(next).width > maxWidth && line) {
        rows.push(line);
        line = char;
      } else {
        line = next;
      }
    }
    rows.push(line);
  }
  return rows.length > 0 ? rows : [""];
}

/**
 * 长图：把会话画成一张竖图（文字为主，媒体显示占位）。
 * 用的是纯 canvas，不依赖第三方库，导出后直接存 PNG。
 */
export async function chatToImage(conversation: ConversationInfo | null, messages: WhaleMessage[]): Promise<Uint8Array> {
  const scale = 2;
  const width = 760;
  const pad = 32;
  const bubbleMax = width - pad * 2 - 60;
  const font = "15px 'Microsoft YaHei', 'PingFang SC', system-ui, sans-serif";
  const small = "12px 'Microsoft YaHei', 'PingFang SC', system-ui, sans-serif";

  const canvas = document.createElement("canvas");
  canvas.width = width * scale;
  const measure = canvas.getContext("2d");
  if (!measure) throw new Error("这台机器画不了图");
  measure.font = font;

  type Row = { kind: "day"; text: string } | { kind: "message"; message: WhaleMessage; lines: string[] };
  const rows: Row[] = [];
  let lastDay = "";
  for (const message of messages) {
    const day = dayLabel(message.ts);
    if (day !== lastDay) {
      lastDay = day;
      rows.push({ kind: "day", text: day });
    }
    rows.push({ kind: "message", message, lines: wrapText(measure, payloadText(message), bubbleMax) });
  }

  const lineHeight = 23;
  const titleBlock = 96;
  let height = titleBlock + 24;
  for (const row of rows) {
    height += row.kind === "day" ? 40 : 30 + row.lines.length * lineHeight + 18;
  }
  height += 40;

  canvas.height = height * scale;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("这台机器画不了图");
  ctx.scale(scale, scale);

  // 背景
  ctx.fillStyle = "#12141a";
  ctx.fillRect(0, 0, width, height);

  // 顶部
  ctx.fillStyle = "#fb7299";
  ctx.fillRect(0, 0, width, 4);
  ctx.fillStyle = "#ffffff";
  ctx.font = "700 21px 'Microsoft YaHei', 'PingFang SC', system-ui, sans-serif";
  ctx.fillText(conversation?.title ?? "聊天", pad, 48);
  ctx.fillStyle = "#8c93a0";
  ctx.font = small;
  ctx.fillText("鲸聊 · " + new Date().toLocaleString("zh-CN") + " · 共 " + messages.length + " 条", pad, 72);

  let y = titleBlock + 10;
  for (const row of rows) {
    if (row.kind === "day") {
      ctx.fillStyle = "#8c93a0";
      ctx.font = small;
      const text = row.text;
      ctx.fillText(text, width / 2 - ctx.measureText(text).width / 2, y + 18);
      y += 40;
      continue;
    }
    const mine = row.message.sender === "pc";
    const textWidth = Math.min(
      bubbleMax,
      Math.max(...row.lines.map((line) => measure.measureText(line).width)) + 28,
    );
    const bubbleHeight = row.lines.length * lineHeight + 20;
    const left = mine ? width - pad - textWidth : pad;
    const top = y + 16;

    // 名字
    ctx.fillStyle = "#8c93a0";
    ctx.font = small;
    const label = whoOf(row.message) + " · " + hourMinute(row.message.ts);
    ctx.fillText(label, mine ? left + textWidth - ctx.measureText(label).width : left, y + 10);

    // 气泡
    ctx.fillStyle = mine ? "#fb7299" : "#23262e";
    const radius = 14;
    ctx.beginPath();
    ctx.moveTo(left + radius, top);
    ctx.lineTo(left + textWidth - radius, top);
    ctx.quadraticCurveTo(left + textWidth, top, left + textWidth, top + radius);
    ctx.lineTo(left + textWidth, top + bubbleHeight - radius);
    ctx.quadraticCurveTo(left + textWidth, top + bubbleHeight, left + textWidth - radius, top + bubbleHeight);
    ctx.lineTo(left + radius, top + bubbleHeight);
    ctx.quadraticCurveTo(left, top + bubbleHeight, left, top + bubbleHeight - radius);
    ctx.lineTo(left, top + radius);
    ctx.quadraticCurveTo(left, top, left + radius, top);
    ctx.closePath();
    ctx.fill();

    // 文字
    ctx.fillStyle = mine ? "#ffffff" : "#e8eaf0";
    ctx.font = font;
    row.lines.forEach((line, index) => {
      ctx.fillText(line, left + 14, top + 26 + index * lineHeight);
    });

    y = top + bubbleHeight + 18;
  }

  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob) throw new Error("长图生成失败");
  const buffer = await blob.arrayBuffer();
  return new Uint8Array(buffer);
}
