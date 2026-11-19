import { useEffect, useState } from "react";
import { mediaUrl, tokenHeaders } from "../api";
import { decodeSticker, STICKER_MIME } from "./format";

/**
 * 画一个表情包。
 *
 * 表情包存成 .wstk 容器，浏览器不认识这个 MIME，所以要拿字节、
 * 拆出内层图片，再生成一个 blob URL 交给 <img>。
 * 顺便：内层是动图时 <img> 自己就会动，不用额外处理。
 */
export function StickerView({ mediaId, size = 96 }: { mediaId: string; size?: number }) {
  const [src, setSrc] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let revoked: string | null = null;
    let cancelled = false;
    (async () => {
      try {
        const response = await fetch(mediaUrl(mediaId), { headers: tokenHeaders() });
        if (!response.ok) throw new Error(String(response.status));
        const raw = new Uint8Array(await response.arrayBuffer());
        const sticker = decodeSticker(raw);
        const mime = sticker?.mime ?? response.headers.get("content-type") ?? "image/png";
        const bytes = sticker?.bytes ?? raw;
        const copy = new Uint8Array(bytes.byteLength);
        copy.set(bytes);
        const url = URL.createObjectURL(new Blob([copy], { type: mime }));
        if (cancelled) {
          URL.revokeObjectURL(url);
          return;
        }
        revoked = url;
        setSrc(url);
      } catch {
        if (!cancelled) setFailed(true);
      }
    })();
    return () => {
      cancelled = true;
      if (revoked) URL.revokeObjectURL(revoked);
    };
  }, [mediaId]);

  if (failed) return <span className="sticker-fallback">🐳</span>;
  if (!src) return <span className="sticker-placeholder" style={{ width: size, height: size }} />;
  return <img className="sticker-img" src={src} alt="表情包" style={{ width: size, height: size }} />;
}

export { STICKER_MIME };
