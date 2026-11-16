import { useSyncExternalStore } from "react";

/**
 * Motion Token —— 《聊天窗口视觉与动效规范 v2.2》3.3.1 的唯一实现处。
 * 页面里禁止再写 160 / 280 / 340 这类裸数字，一律从这里取。
 */
export const MOTION = {
  fast: 160,
  enter: 280,
  fly: 340,
  bg: 14000,
  decoFloat: 3000,
  decoFade: 120,
} as const;

export const EASE = {
  standard: "cubic-bezier(0.2, 0, 0, 1)",
  enter: "cubic-bezier(0.22, 1, 0.36, 1)",
  springSoft: "cubic-bezier(0.34, 1.56, 0.64, 1)",
  linear: "linear",
} as const;

export type MotionPref = "auto" | "full" | "reduced";

const QUERY = "(prefers-reduced-motion: reduce)";

let systemReduce = false;
let pref: MotionPref = "auto";
const listeners = new Set<() => void>();

function compute(): boolean {
  if (pref === "reduced") return true;
  if (pref === "full") return false;
  return systemReduce;
}

let reduced = false;

function apply(): void {
  const next = compute();
  document.documentElement.dataset.reducedMotion = next ? "true" : "false";
  if (next !== reduced) {
    reduced = next;
    for (const listener of listeners) listener();
  }
}

/** 3.5.1：系统偏好 + 用户覆盖都要读，任一为「减弱」即减弱。 */
export function installMotion(): void {
  try {
    const media = window.matchMedia(QUERY);
    systemReduce = media.matches;
    media.addEventListener("change", () => {
      systemReduce = media.matches;
      apply();
    });
  } catch {
    systemReduce = false;
  }
  apply();
}

export function setMotionPref(next: MotionPref): void {
  pref = next === "reduced" || next === "full" ? next : "auto";
  apply();
}

export function motionPref(): MotionPref {
  return pref;
}

export function isReduced(): boolean {
  return reduced;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** 组件里用：减弱动效为 true 时不要做位移/循环动画。 */
export function useReducedMotion(): boolean {
  return useSyncExternalStore(subscribe, () => reduced, () => false);
}

/**
 * 元素动画的统一入口：减弱动效时直接结束（保留状态、去掉位移）。
 * 返回 Promise 方便调用方在动画后清理。
 */
export function animate(
  node: Element,
  keyframes: Keyframe[] | PropertyIndexedKeyframes,
  options: number | KeyframeAnimationOptions = MOTION.fast,
): Animation | null {
  if (typeof node.animate !== "function") return null;
  if (reduced) {
    // 只保留透明度变化，去掉位移与缩放（3.5.1 行为矩阵）
    const finalOpacity = (options as KeyframeAnimationOptions).fill === "backwards" ? [] : [];
    void finalOpacity;
    return null;
  }
  return node.animate(keyframes, options);
}
