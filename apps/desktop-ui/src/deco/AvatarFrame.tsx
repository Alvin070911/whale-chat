import type { ReactNode } from "react";
import { useReducedMotion } from "../motion";
import { avatarCoreSize, type DecorationDoc } from "./model";
import { DecoImg } from "./DecoImg";

/**
 * 头像框：三层结构（规范 3.2.1）。
 *   frame-behind  z15  在头像后面
 *   avatar-origin z20
 *   frame-front   z25  压在头像上
 * 比率分母按 48dp 基准存储（3.1.1），渲染时按当前头像尺寸线性换算。
 */
export function FramedAvatar({
  doc,
  size,
  base,
  className = "",
  children,
  title,
}: {
  doc: DecorationDoc | null;
  size: number;
  /** 媒体根地址（本机 47802） */
  base: string;
  className?: string;
  children: ReactNode;
  title?: string;
}) {
  const reduced = useReducedMotion();
  const frame = doc?.avatar_frame ?? null;
  if (!frame) {
    return (
      <div className={"avatar-slot " + className} style={{ width: size, height: size }} title={title}>
        {children}
      </div>
    );
  }
  // 到期就本地停用，不等服务端推送（4.3）
  if (frame.expire_at && frame.expire_at * 1000 < Date.now()) {
    return (
      <div className={"avatar-slot " + className} style={{ width: size, height: size }} title={title}>
        {children}
      </div>
    );
  }

  const outer = Math.round(size * frame.outer_ratio);
  // 整块占位按框的外径算，头像内核居中——否则大框会整体浮在气泡上方，看着是歪的
  const core = avatarCoreSize(frame, size);
  const behind = frame.layers.find((layer) => layer.role === "behind");
  const front = frame.layers.find((layer) => layer.role === "front");
  const float = frame.floating;
  const floatStyle: React.CSSProperties | undefined =
    float && float.enabled && !reduced
      ? {
          ["--deco-float" as string]: float.amplitude_dp + "px",
          ["--deco-float-dur" as string]: float.duration_ms + "ms",
        }
      : undefined;

  return (
    <div className={"avatar-slot has-frame " + className} style={{ width: outer, height: outer }} title={title}>
      {behind && (
        <DecoImg
          media={behind.media}
          base={base}
          reduced={reduced}
          className={"avatar-frame behind" + (float?.enabled && !reduced ? " float" : "")}
          style={{ width: outer, height: outer, ...floatStyle }}
        />
      )}
      <div
        className={"avatar-slot-core" + (float?.enabled && !reduced ? " float" : "")}
        style={{ width: core, height: core, ...floatStyle }}
      >
        {children}
      </div>
      {front && (
        <DecoImg
          media={front.media}
          base={base}
          reduced={reduced}
          className={"avatar-frame front" + (float?.enabled && !reduced ? " float" : "")}
          style={{ width: outer, height: outer, ...floatStyle }}
        />
      )}
    </div>
  );
}
