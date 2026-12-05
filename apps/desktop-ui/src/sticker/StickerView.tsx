import { useEffect, useState } from "react";
import { mediaUrl, tokenHeaders } from "../api";
import { decodeSticker, STICKER_MIME } from "./format";
import { WhaleLogo } from "../Icons";

/**
 * 画一个表情包。
 *
 * 表情包存成 .wstk 容器，浏览器不认识这个 MIME，所以要拿字节、
 * 拆出内层图片，再生成一个 blob URL 交给 <img>。
 * 顺便：内层是动图时 <img> 自己就会动，不用额外处理。
 */
/** 有的服务器会对未知类型回 octet-stream，猜一下。 */
function mediaNameHint(contentType: string): string {
  if (contentType.includes("gif")) return "image/gif";
  if (contentType.includes("webp")) return "image/webp";
  return "image/png";
}

export function StickerView({ mediaId, size }: { mediaId: string; size?: number }) {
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
        // 不是 .wstk 就按原图显示：静态 PNG、动图 GIF/WebP 都能直接被 <img> 认
        let mime = sticker?.mime ?? response.headers.get("content-type") ?? "image/png";
        if (!sticker && !mime.startsWith("image/")) {
          const name = mediaNameHint(mime);
          mime = name;
        }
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

  if (failed)
    return (
      <span className="sticker-fallback">
        <WhaleLogo size={34} />
      </span>
    );
  if (!src) return <span className="sticker-placeholder" />;
  // 不传 size 就按原始比例显示（只加最大尺寸约束）
  return <img className="sticker-img" src={src} alt="表情包" style={size ? { width: size, height: size } : undefined} />;
}

export { STICKER_MIME };
