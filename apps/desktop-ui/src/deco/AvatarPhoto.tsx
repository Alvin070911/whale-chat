import { useEffect, useState, type CSSProperties } from "react";

/**
 * 头像要按 32px 显示，但用户可能传上来一张几 MB 的大图。
 * 直接给每条消息一个 <img src=大图> 会让浏览器反复解码同一张大图，
 * 内存吃紧时部分实例就渲染不出来（表现为「有的有头像、有的空着」）。
 * 这里统一先缩成 128×128 存成 data URL，所有消息共用同一份。
 */
const SIZE = 128;
const cache = new Map<string, string>();
const pending = new Map<string, Promise<string | null>>();

function renderThumb(url: string): Promise<string | null> {
  const known = pending.get(url);
  if (known) return known;
  const task = (async () => {
    try {
      const response = await fetch(url);
      if (!response.ok) return null;
      const blob = await response.blob();
      const bitmap = await createImageBitmap(blob);
      const side = Math.min(bitmap.width, bitmap.height);
      const canvas = document.createElement("canvas");
      canvas.width = SIZE;
      canvas.height = SIZE;
      const ctx = canvas.getContext("2d");
      if (!ctx) return null;
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(
        bitmap,
        Math.round((bitmap.width - side) / 2),
        Math.round((bitmap.height - side) / 2),
        side,
        side,
        0,
        0,
        SIZE,
        SIZE,
      );
      bitmap.close();
      const data = canvas.toDataURL("image/png");
      cache.set(url, data);
      return data;
    } catch {
      return null;
    }
  })();
  pending.set(url, task);
  return task;
}

export function AvatarPhoto({
  url,
  style,
  className,
  fallback,
}: {
  url: string;
  style?: CSSProperties;
  className?: string;
  /** 图挂了的时候显示这个（通常是原来的图标） */
  fallback: React.ReactNode;
}) {
  const [src, setSrc] = useState<string | null>(() => (url ? cache.get(url) ?? null : null));
  const [broken, setBroken] = useState(false);

  useEffect(() => {
    if (!url) {
      setBroken(true);
      return;
    }
    const known = cache.get(url);
    if (known) {
      setSrc(known);
      return;
    }
    let cancelled = false;
    setSrc(null);
    setBroken(false);
    void renderThumb(url).then((data) => {
      if (cancelled) return;
      if (!data) setBroken(true);
      setSrc(data);
    });
    return () => {
      cancelled = true;
    };
  }, [url]);

  if (broken || !url) return <>{fallback}</>;
  // 缩略图还没生成好：先显示原来的图标，绝不去解那张原图
  if (!src) return <>{fallback}</>;
  return (
    <img
      className={className}
      style={style}
      src={src ?? ""}
      alt=""
      draggable={false}
      onError={() => setBroken(true)}
    />
  );
}
