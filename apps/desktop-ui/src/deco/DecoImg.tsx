import { useEffect, useRef, useState, type CSSProperties } from "react";
import { mediaUrlOf, type MediaRef } from "./model";

/**
 * 装扮图片：先出首帧，动图预加载好再换（规范 4.6 / 6.4.2）。
 * 减弱动效时永远停在首帧 —— 规范 3.5.1 要求动图「只显示首帧」。
 * 加载失败回落到 fallback_static_url，再失败就不画（3.6：不能影响消息渲染）。
 */
export function DecoImg({
  media,
  base,
  className,
  style,
  reduced,
}: {
  media: MediaRef;
  base: string;
  className?: string;
  style?: CSSProperties;
  reduced: boolean;
}) {
  const animSrc = mediaUrlOf(media.url, base);
  const staticSrc = mediaUrlOf(media.first_frame_url ?? media.fallback_static_url ?? media.url, base);
  const fallbackSrc = media.fallback_static_url ? mediaUrlOf(media.fallback_static_url, base) : null;
  const [src, setSrc] = useState(staticSrc);
  const nodeRef = useRef<HTMLImageElement | null>(null);
  const [onScreen, setOnScreen] = useState(true);

  // 9.2.1：滚出屏幕就换回首帧 —— <img> 的动图不受 animation-play-state 影响，
  // 只能靠换 src 让它停止解码，这是规范里唯一有效的办法。
  useEffect(() => {
    const node = nodeRef.current;
    if (!node || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) setOnScreen(entry.isIntersecting);
      },
      { rootMargin: "300px 0px" },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (reduced || !onScreen || media.type === "static" || !media.first_frame_url) {
      setSrc(staticSrc);
      return;
    }
    setSrc(staticSrc);
    let cancelled = false;
    const preload = new Image();
    preload.onload = () => {
      if (!cancelled) setSrc(animSrc);
    };
    preload.src = animSrc;
    return () => {
      cancelled = true;
    };
  }, [animSrc, staticSrc, reduced, onScreen, media.type, media.first_frame_url]);

  return (
    <img
      ref={nodeRef}
      className={className}
      style={style}
      src={src}
      alt=""
      draggable={false}
      onError={() => {
        if (fallbackSrc && src !== fallbackSrc) setSrc(fallbackSrc);
      }}
    />
  );
}
