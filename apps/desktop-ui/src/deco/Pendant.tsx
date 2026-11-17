import { useReducedMotion } from "../motion";
import type { PendantDoc } from "./model";
import { DecoImg } from "./DecoImg";

/**
 * 装饰挂件（规范 6.6 / 3.2.1 z30，永远最上，不拦触摸）。
 * 定位用 CSS 的 translate 属性，动画用 transform —— 两者独立，互不覆盖。
 */
export function PendantLayer({
  pendants,
  scope,
  base,
}: {
  pendants: PendantDoc[];
  /** bubble：挂在气泡四角；avatar：挂在头像四边中点 */
  scope: "bubble" | "avatar";
  base: string;
}) {
  const reduced = useReducedMotion();
  const list = pendants.filter((item) => item.anchor.startsWith(scope + "_"));
  if (list.length === 0) return null;
  return (
    <span className="pendant-layer" aria-hidden="true">
      {list.map((item) => {
        const motion = item.motion;
        const floating = !!motion && motion.type !== null && !reduced;
        return (
          <span
            key={item.id}
            className="pendant"
            data-anchor={item.anchor.split("@")[0]}
            style={{
              width: item.size_dp,
              height: item.size_dp,
              ["--ox" as string]: item.offset.x + "px",
              ["--oy" as string]: item.offset.y + "px",
            }}
          >
            <DecoImg
              media={item.media}
              base={base}
              reduced={reduced}
              className={floating ? (motion!.type === "spin" ? "pendant-spin" : "pendant-float") : ""}
              style={{
                width: "100%",
                height: "100%",
                ...(floating
                  ? {
                      ["--amp" as string]: (motion!.amplitude_dp ?? 5) + "px",
                      ["--dur" as string]: (motion!.duration_ms ?? 3000) + "ms",
                    }
                  : {}),
              }}
            />
          </span>
        );
      })}
    </span>
  );
}
