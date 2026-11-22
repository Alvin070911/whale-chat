export function hourMinute(ts: number): string {
  const date = new Date(ts);
  return String(date.getHours()).padStart(2, "0") + ":" + String(date.getMinutes()).padStart(2, "0");
}

export function dayLabel(ts: number): string {
  const date = new Date(ts);
  const today = new Date();
  const yesterday = new Date(Date.now() - 86400000);
  const sameDay = (a: Date, b: Date) =>
    a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
  if (sameDay(date, today)) return "今天";
  if (sameDay(date, yesterday)) return "昨天";
  return date.getFullYear() + "年" + (date.getMonth() + 1) + "月" + date.getDate() + "日";
}

export function shortTime(ts: number): string {
  if (!ts) return "";
  const diff = Date.now() - ts;
  if (diff < 60000) return "刚刚";
  if (diff < 3600000) return Math.floor(diff / 60000) + " 分钟前";
  const date = new Date(ts);
  const today = new Date();
  if (date.toDateString() === today.toDateString()) return hourMinute(ts);
  return (date.getMonth() + 1) + "/" + date.getDate();
}

export function bytes(size: number | undefined): string {
  if (!size || size <= 0) return "";
  const units = ["B", "KB", "MB", "GB"];
  let value = size;
  let index = 0;
  while (value >= 1024 && index < units.length - 1) {
    value /= 1024;
    index += 1;
  }
  return (index === 0 ? value : value.toFixed(1)) + " " + units[index];
}

export function duration(ms: number | undefined): string {
  if (!ms || ms <= 0) return "0:00";
  const total = Math.round(ms / 1000);
  return Math.floor(total / 60) + ":" + String(total % 60).padStart(2, "0");
}

export function previewText(message: { type: string; payload: Record<string, unknown> } | { type: string; payload: any } | undefined): string {
  if (!message) return "还没有消息";
  const payload = message.payload ?? {};
  // 主机发过来的消息把 type 塞在 payload 里，老数据才有顶层 type，两种都要认
  const kind = (message as { type?: string }).type ?? (payload as { type?: string }).type ?? "text";
  switch (kind) {
    case "text":
      return String(payload.text ?? "");
    case "image":
      return "[图片]";
    case "video":
      return "[视频]";
    case "voice":
      return "[语音 " + duration(Number(payload.durationMs ?? 0)) + "]";
    case "file":
      return "[文件] " + String(payload.name ?? "");
    case "sticker":
      return "[表情]";
    case "system":
      return String(payload.text ?? "");
    default:
      return "";
  }
}
