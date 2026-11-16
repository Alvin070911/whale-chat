import { useReducedMotion } from "../motion";
import type { ChatBackgroundDoc } from "./model";

/**
 * 聊天背景动态装饰（规范 7.8）。
 * 只用 transform 平移几团预模糊的径向渐变，14s 循环走合成层，不碰 background-position。
 */
export function ChatBackground({ doc }: { doc: ChatBackgroundDoc | null }) {
  const reduced = useReducedMotion();
  if (!doc || doc.colors.length === 0) return null;
  const colors = doc.colors;
  return (
    <div className={"chat-bg" + (reduced ? " still" : "")} aria-hidden="true">
      {colors.slice(0, 3).map((color, index) => (
        <span
          key={index}
          className="chat-bg-blob"
          style={{
            ["--c" as string]: color,
            animationDuration: doc.duration_ms + "ms",
            animationDelay: -(index * Math.round(doc.duration_ms / 3)) + "ms",
          }}
        />
      ))}
    </div>
  );
}
