import { useCallback, useEffect, useRef } from "react";

/**
 * 临界阻尼弹簧（阻尼比 = 1）。
 * 用解析解生成 CSS linear() 缓动曲线：1 - (1 + ωt)·e^(-ωt)，不会过冲。
 */
export function springEasing(stiffness = 260, duration = 0.72, samples = 48): string {
  const omega = Math.sqrt(stiffness);
  const points: string[] = [];
  for (let index = 0; index <= samples; index += 1) {
    const t = (index / samples) * duration;
    const value = 1 - (1 + omega * t) * Math.exp(-omega * t);
    points.push(String(Number(value.toFixed(4))));
  }
  return "linear(" + points.join(", ") + ")";
}

/**
 * 欠阻尼弹簧（ζ < 1）：会过冲一点点再回来，像真弹簧。
 * 阶跃响应：1 - e^(-ζωt)(cos(ω_d t) + ζ/√(1-ζ²)·sin(ω_d t))
 */
export function springEasingBouncy(zeta = 0.62, stiffness = 300, duration = 0.62, samples = 56): string {
  const omega = Math.sqrt(stiffness);
  const omegaD = omega * Math.sqrt(1 - zeta * zeta);
  const points: string[] = [];
  for (let index = 0; index <= samples; index += 1) {
    const t = (index / samples) * duration;
    const value =
      1 - Math.exp(-zeta * omega * t) * (Math.cos(omegaD * t) + (zeta / Math.sqrt(1 - zeta * zeta)) * Math.sin(omegaD * t));
    points.push(String(Number(value.toFixed(4))));
  }
  return "linear(" + points.join(", ") + ")";
}

export function installSpringVars(): void {
  const root = document.documentElement;
  root.style.setProperty("--ease-spring", springEasing(260, 0.72));
  root.style.setProperty("--ease-spring-soft", springEasing(150, 0.9));
  root.style.setProperty("--ease-spring-snappy", springEasing(420, 0.55));
  // 会过冲的弹簧：ζ=0.62，用在导航高亮条这种"甩一下"的地方
  root.style.setProperty("--ease-spring-bouncy", springEasingBouncy(0.5, 320, 0.62));
}

interface ScrollState {
  pos: number;
  vel: number;
  target: number;
  dragging: boolean;
  pointerY: number;
  pointerTime: number;
  dragVel: number;
}

/**
 * 弹簧滚动：滚轮/拖动带速度，越界时橡皮筋回弹。
 * 阻尼比固定为 1，越界额外加一份恢复力，所以松手会弹回去而不是停住。
 */
export function useSpringScroller() {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const contentRef = useRef<HTMLDivElement | null>(null);
  const barRef = useRef<HTMLDivElement | null>(null);

  const readState = useRef<ScrollState>({
    pos: 0,
    vel: 0,
    target: 0,
    dragging: false,
    pointerY: 0,
    pointerTime: 0,
    dragVel: 0,
  });
  const rafRef = useRef<number>(0);
  const lastRef = useRef<number>(0);

  const maxScroll = useCallback(() => {
    const container = containerRef.current;
    const content = contentRef.current;
    if (!container || !content) return 0;
    // 用容器的 scrollHeight（含上下 padding）：只拿内容的 scrollHeight 会少滚
    // padding-top + padding-bottom（消息区是 22 + 12），最后一条消息的时间/删除按钮
    // 就被压在底边外面，看起来像被输入框挡住了。
    return Math.max(0, container.scrollHeight - container.clientHeight);
  }, []);

  const apply = useCallback(() => {
    const content = contentRef.current;
    const container = containerRef.current;
    if (!content || !container) return;
    const state = readState.current;
    content.style.transform = "translate3d(0," + (-state.pos).toFixed(2) + "px,0)";
    const max = maxScroll();
    const bar = barRef.current;
    if (bar && max > 0) {
      const visible = Math.min(1, container.clientHeight / (container.clientHeight + max));
      bar.style.height = Math.max(28, visible * container.clientHeight) + "px";
      const travel = container.clientHeight - bar.offsetHeight;
      const ratio = Math.min(1, Math.max(0, state.pos / max));
      bar.style.transform = "translate3d(0," + (ratio * travel).toFixed(1) + "px,0)";
      bar.style.opacity = state.dragging || Math.abs(state.vel) > 40 ? "1" : "0.45";
    }
  }, [maxScroll]);

  const tick = useCallback(
    (now: number) => {
      const state = readState.current;
      const last = lastRef.current || now;
      const dt = Math.min(0.032, Math.max(0.001, (now - last) / 1000));
      lastRef.current = now;

      const max = maxScroll();
      // 目标永远夹在范围内；实际位置允许越界，由弹簧拉回 -> 就是回弹
      state.target = Math.min(max, Math.max(0, state.target));

      const stiffness = 320;
      const damping = 2 * Math.sqrt(stiffness); // 阻尼比 1
      const overshoot = state.pos < 0 ? state.pos : state.pos > max ? state.pos - max : 0;
      const bounce = Math.abs(overshoot) * stiffness * 1.6;

      let force = -stiffness * (state.pos - state.target) - damping * state.vel;
      if (overshoot !== 0) force -= Math.sign(overshoot) * bounce;

      if (!state.dragging) {
        state.vel += force * dt;
        state.pos += state.vel * dt;
      }

      if (Math.abs(state.vel) < 0.4 && Math.abs(state.pos - state.target) < 0.4 && overshoot === 0) {
        state.vel = 0;
        state.pos = state.target;
        apply();
        rafRef.current = requestAnimationFrame(tick);
        return;
      }
      apply();
      rafRef.current = requestAnimationFrame(tick);
    },
    [apply, maxScroll],
  );

  useEffect(() => {
    installSpringVars();
    rafRef.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafRef.current);
  }, [tick]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const state = readState.current;
      const max = maxScroll();
      const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? container.clientHeight : 1;
      const delta = event.deltaY * unit;
      const outside = state.target <= 0 || state.target >= max;
      const resistance = outside ? 0.45 : 1;
      state.target += delta * resistance;
      state.vel += delta * 6; // 滚轮也有惯性
      lastRef.current = 0;
    };

    const onPointerDown = (event: PointerEvent) => {
      if (event.pointerType === "mouse") return;
      const state = readState.current;
      state.dragging = true;
      state.vel = 0;
      state.pointerY = event.clientY;
      state.pointerTime = performance.now();
      state.dragVel = 0;
      container.setPointerCapture(event.pointerId);
    };

    const onPointerMove = (event: PointerEvent) => {
      const state = readState.current;
      if (!state.dragging) return;
      const now = performance.now();
      const dy = event.clientY - state.pointerY;
      const dt = Math.max(1, now - state.pointerTime);
      state.dragVel = (-dy / dt) * 1000;
      const max = maxScroll();
      const outside = state.target <= 0 || state.target >= max;
      state.target -= dy * (outside ? 0.45 : 1);
      state.pos -= dy * (outside ? 0.45 : 1);
      state.pointerY = event.clientY;
      state.pointerTime = now;
      apply();
    };

    const onPointerUp = (event: PointerEvent) => {
      const state = readState.current;
      if (!state.dragging) return;
      state.dragging = false;
      // 松手速度直接打进弹簧
      state.vel = state.dragVel;
      state.dragVel = 0;
      state.target = Math.min(maxScroll(), Math.max(0, state.target));
      try {
        container.releasePointerCapture(event.pointerId);
      } catch {
        // 已经释放
      }
      lastRef.current = 0;
    };

    container.addEventListener("wheel", onWheel, { passive: false });
    container.addEventListener("pointerdown", onPointerDown);
    container.addEventListener("pointermove", onPointerMove);
    container.addEventListener("pointerup", onPointerUp);
    container.addEventListener("pointercancel", onPointerUp);
    return () => {
      container.removeEventListener("wheel", onWheel);
      container.removeEventListener("pointerdown", onPointerDown);
      container.removeEventListener("pointermove", onPointerMove);
      container.removeEventListener("pointerup", onPointerUp);
      container.removeEventListener("pointercancel", onPointerUp);
    };
  }, [apply, maxScroll]);

  /** 直接落到最底：不跑弹簧、不留惯性，切会话时用。 */
  const jumpToBottom = useCallback(() => {
    const state = readState.current;
    const max = maxScroll();
    state.target = max;
    state.pos = max;
    state.vel = 0;
    state.dragVel = 0;
    // 清掉时间基准，避免残留的 tick 用旧 dt 继续推位置
    lastRef.current = 0;
    apply();
    requestAnimationFrame(() => {
      const again = maxScroll();
      const s = readState.current;
      if (Math.abs(again - s.pos) > 1) {
        s.pos = again;
        s.target = again;
        s.vel = 0;
        apply();
      }
    });
  }, [apply, maxScroll]);

  const scrollToBottom = useCallback(
    (instant = false) => {
      const state = readState.current;
      const max = maxScroll();
      state.target = max;
      if (instant) {
        state.pos = max;
        state.vel = 0;
      } else {
        lastRef.current = 0;
      }
      apply();
    },
    [apply, maxScroll],
  );

  const isAtBottom = useCallback(() => {
    const state = readState.current;
    return maxScroll() - state.pos < 120;
  }, [maxScroll]);

  return { containerRef, contentRef, barRef, scrollToBottom, jumpToBottom, isAtBottom };
}
