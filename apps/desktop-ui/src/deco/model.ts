/** 装扮协议客户端模型（对应规范第 4 章），以及第 3.6 节的降级处理。 */

export interface MediaRef {
  type: "static" | "animated_webp" | "lottie" | "apng";
  url: string;
  first_frame_url?: string;
  fallback_static_url?: string;
  decoded_bytes_estimate?: number;
}

export interface FrameLayer {
  role: "behind" | "front";
  z: number;
  media: MediaRef;
  decoded_bytes_estimate?: number;
}

export interface AvatarFrameDoc {
  id: string;
  expire_at?: number;
  outer_ratio: number;
  inner_safe_ratio: number;
  mask_shape: "circle" | "rounded" | "square";
  layers: FrameLayer[];
  floating?: { enabled: boolean; amplitude_dp: number; duration_ms: number };
}

export interface BubbleSideDoc {
  bg_url_android: string;
  bg_url_web: string;
  slice: number;
  border_width_dp: number;
  padding: { top: number; right: number; bottom: number; left: number };
  text_color?: { light: string; dark: string };
  bg_url_dark_android?: string;
  bg_url_dark_web?: string;
}

/** 动图气泡的流光叠层（扩展字段）。 */
export interface BubbleAnimatedDoc {
  type: "apng" | "animated_webp";
  url: string;
  first_frame_url?: string;
  fallback_static_url?: string;
  opacity: number;
}

export interface BubbleSkinDoc {
  incoming: { fill: string; border: string };
  outgoing: { fill: string; border: string };
  ornament_urls?: { left: string; right: string };
}

export interface BubbleThemeDoc {
  id: string;
  skin?: BubbleSkinDoc;
  animated?: BubbleAnimatedDoc;
  incoming: BubbleSideDoc;
  outgoing: BubbleSideDoc;
  text_color: { light: string; dark: string };
  bubble_max_width_ratio: number;
  gradient_policy: "single_axis" | "none";
}

export interface PendantDoc {
  id: string;
  anchor: string;
  offset: { x: number; y: number };
  size_dp: number;
  media: MediaRef;
  motion?: { type: "float" | "spin" | null; amplitude_dp?: number; duration_ms?: number } | null;
}

export interface ChatBackgroundDoc {
  id: string;
  name: string;
  kind: "blobs";
  colors: string[];
  duration_ms: number;
}

export interface DecorationDoc {
  v: number;
  unit: string;
  base_avatar: number;
  enable_decoration: boolean;
  user_id: string;
  avatar_frame: AvatarFrameDoc | null;
  bubble_theme: BubbleThemeDoc | null;
  pendants: PendantDoc[];
  chat_background?: ChatBackgroundDoc | null;
}

export interface CatalogEntry<T> {
  id: string;
  name: string;
  doc: T;
}

export interface DecoCatalog {
  version: number;
  base_avatar: number;
  frames: CatalogEntry<AvatarFrameDoc>[];
  bubbles: CatalogEntry<BubbleThemeDoc>[];
  pendants: CatalogEntry<PendantDoc>[];
  backgrounds: ChatBackgroundDoc[];
}

export interface DecoSelection {
  enable: boolean;
  frame: string | null;
  bubble: string | null;
  pendants: string[];
  background: string | null;
}

export const EMPTY_SELECTION: DecoSelection = {
  enable: true, frame: null, bubble: null, pendants: [], background: null,
};

export const PENDANT_ANCHORS = [
  "bubble_top_left", "bubble_top_right", "bubble_bottom_left", "bubble_bottom_right",
  "avatar_top_center", "avatar_bottom_center", "avatar_left_center", "avatar_right_center",
] as const;

const num = (value: unknown, fallback: number): number =>
  typeof value === "number" && Number.isFinite(value) ? value : fallback;

const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));

/** 第 12 章：只认随包的 bundled:// 和 https 外链，其他一律丢掉。 */
const BUNDLED_RE = /^bundled:\/\/(deco|media)\/[A-Za-z0-9_.-]+$/;

export function isAllowedDecoUrl(url: string): boolean {
  if (BUNDLED_RE.test(url)) return true;
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:";
  } catch {
    return false;
  }
}

function mediaOf(raw: unknown): MediaRef | null {
  if (!raw || typeof raw !== "object") return null;
  const item = raw as Record<string, unknown>;
  if (typeof item.url !== "string" || !item.url) return null;
  if (!isAllowedDecoUrl(item.url)) return null;
  const type = item.type === "animated_webp" || item.type === "lottie" || item.type === "apng" ? item.type : "static";
  const keep = (value: unknown): string | undefined =>
    typeof value === "string" && isAllowedDecoUrl(value) ? value : undefined;
  return {
    type,
    url: item.url,
    first_frame_url: keep(item.first_frame_url),
    fallback_static_url: keep(item.fallback_static_url),
    decoded_bytes_estimate: typeof item.decoded_bytes_estimate === "number" ? item.decoded_bytes_estimate : undefined,
  };
}

/**
 * 3.6 未知字段与降级总则：客户端必须忽略不认识的字段，不得抛错。
 * 任何一段坏了就只丢那一段，其余照常渲染。
 */
export function normalizeDecoDoc(raw: unknown): DecorationDoc | null {
  if (!raw || typeof raw !== "object") return null;
  const doc = raw as Record<string, unknown>;
  if (doc.v !== 2 && doc.v !== undefined) {
    // 不认识的版本 → 全部降级为默认样式
    return null;
  }
  const enabled = doc.enable_decoration !== false;

  let frame: AvatarFrameDoc | null = null;
  const rawFrame = doc.avatar_frame as Record<string, unknown> | null | undefined;
  if (enabled && rawFrame && typeof rawFrame === "object") {
    const layers: FrameLayer[] = [];
    const list = Array.isArray(rawFrame.layers) ? rawFrame.layers : [];
    for (const item of list.slice(0, 2)) {
      const layer = item as Record<string, unknown>;
      const media = mediaOf(layer.media);
      if (!media) continue;
      const role = layer.role === "behind" ? "behind" : "front";
      layers.push({
        role,
        z: role === "behind" ? -1 : 1,
        media,
        decoded_bytes_estimate: media.decoded_bytes_estimate,
      });
    }
    if (layers.length > 0) {
      const floating = rawFrame.floating as Record<string, unknown> | undefined;
      frame = {
        id: String(rawFrame.id ?? "frame"),
        expire_at: typeof rawFrame.expire_at === "number" ? rawFrame.expire_at : undefined,
        outer_ratio: clamp(num(rawFrame.outer_ratio, 1.4), 1, 2),
        inner_safe_ratio: clamp(num(rawFrame.inner_safe_ratio, 0.85), 0.5, 1),
        mask_shape: rawFrame.mask_shape === "square" || rawFrame.mask_shape === "rounded"
          ? (rawFrame.mask_shape as "square" | "rounded")
          : "circle",
        layers,
        floating: floating
          ? {
              enabled: floating.enabled !== false,
              amplitude_dp: clamp(num(floating.amplitude_dp, 3), 0, 8),
              duration_ms: clamp(num(floating.duration_ms, 3000), 1200, 6000),
            }
          : undefined,
      };
    }
  }

  let bubble: BubbleThemeDoc | null = null;
  const rawBubble = doc.bubble_theme as Record<string, unknown> | null | undefined;
  if (enabled && rawBubble && typeof rawBubble === "object") {
    const side = (value: unknown): BubbleSideDoc | null => {
      if (!value || typeof value !== "object") return null;
      const item = value as Record<string, unknown>;
      const web = typeof item.bg_url_web === "string" ? item.bg_url_web : "";
      const apk = typeof item.bg_url_android === "string" ? item.bg_url_android : web;
      if (!web || !isAllowedDecoUrl(web)) return null;
      const border = clamp(num(item.border_width_dp, 12), 4, 20);
      const padding = (item.padding ?? {}) as Record<string, unknown>;
      // 4.4.2：padding 必须 ≥ border_width_dp，否则文字压到角区
      const pad = (key: string) => Math.max(border, clamp(num(padding[key], border), 0, 48));
      const sideColor = item.text_color as Record<string, unknown> | undefined;
      return {
        bg_url_android: apk,
        bg_url_web: web,
        slice: Math.round(clamp(num(item.slice, border * 3), 9, 120)),
        border_width_dp: border,
        padding: { top: pad("top"), right: pad("right"), bottom: pad("bottom"), left: pad("left") },
        text_color: sideColor
          ? {
              light: typeof sideColor.light === "string" ? sideColor.light : "",
              dark: typeof sideColor.dark === "string" ? sideColor.dark : "",
            }
          : undefined,
        bg_url_dark_web: typeof item.bg_url_dark_web === "string" ? item.bg_url_dark_web : undefined,
      };
    };
    const incoming = side(rawBubble.incoming);
    const outgoing = side(rawBubble.outgoing);
    if (incoming && outgoing) {
      const colors = (rawBubble.text_color ?? {}) as Record<string, unknown>;
      const rawSk = rawBubble.skin as Record<string, unknown> | undefined;
      let skin: BubbleSkinDoc | undefined;
      if (rawSk && typeof rawSk === "object") {
        const pickSide = (v: unknown) => {
          const item = (v ?? {}) as Record<string, unknown>;
          return {
            fill: typeof item.fill === "string" ? item.fill : "#888888",
            border: typeof item.border === "string" ? item.border : "#666666",
          };
        };
        const urls = (rawSk.ornament_urls ?? {}) as Record<string, unknown>;
        const okL = typeof urls.left === "string" && isAllowedDecoUrl(urls.left);
        const okR = typeof urls.right === "string" && isAllowedDecoUrl(urls.right);
        skin = {
          incoming: pickSide(rawSk.incoming),
          outgoing: pickSide(rawSk.outgoing),
          ...(okL && okR ? { ornament_urls: { left: urls.left as string, right: urls.right as string } } : {}),
        };
      }
      const rawAnimated = rawBubble.animated as Record<string, unknown> | undefined;
      let animated: BubbleAnimatedDoc | undefined;
      if (rawAnimated && typeof rawAnimated.url === "string" && isAllowedDecoUrl(rawAnimated.url)) {
        animated = {
          type: rawAnimated.type === "animated_webp" ? "animated_webp" : "apng",
          url: rawAnimated.url,
          first_frame_url:
            typeof rawAnimated.first_frame_url === "string" && isAllowedDecoUrl(rawAnimated.first_frame_url)
              ? rawAnimated.first_frame_url
              : undefined,
          fallback_static_url:
            typeof rawAnimated.fallback_static_url === "string" && isAllowedDecoUrl(rawAnimated.fallback_static_url)
              ? rawAnimated.fallback_static_url
              : undefined,
          opacity: clamp(num(rawAnimated.opacity, 0.5), 0, 1),
        };
      }
      bubble = {
        id: String(rawBubble.id ?? "bubble"),
        ...(skin ? { skin } : {}),
        ...(animated ? { animated } : {}),
        incoming,
        outgoing,
        text_color: {
          light: typeof colors.light === "string" ? colors.light : "#1B2430",
          dark: typeof colors.dark === "string" ? colors.dark : "#E8EEF9",
        },
        bubble_max_width_ratio: clamp(num(rawBubble.bubble_max_width_ratio, 0.62), 0.4, 0.9),
        gradient_policy: rawBubble.gradient_policy === "none" ? "none" : "single_axis",
      };
    }
  }

  const pendants: PendantDoc[] = [];
  if (enabled && Array.isArray(doc.pendants)) {
    for (const item of doc.pendants.slice(0, 3)) {
      const raw = item as Record<string, unknown>;
      const media = mediaOf(raw.media);
      if (!media) continue;
      const offset = (raw.offset ?? {}) as Record<string, unknown>;
      const motion = raw.motion as Record<string, unknown> | null | undefined;
      const anchor = typeof raw.anchor === "string" && (PENDANT_ANCHORS as readonly string[]).includes(raw.anchor)
        ? raw.anchor
        : "bubble_top_right";
      pendants.push({
        id: String(raw.id ?? "pendant"),
        anchor,
        offset: {
          x: clamp(num(offset.x, 0), -64, 64),
          y: clamp(num(offset.y, 0), -64, 64),
        },
        size_dp: clamp(num(raw.size_dp, 24), 12, 64),
        media,
        motion: motion
          ? {
              type: motion.type === "spin" ? "spin" : motion.type === "float" ? "float" : null,
              amplitude_dp: clamp(num(motion.amplitude_dp, 5), 0, 12),
              duration_ms: clamp(num(motion.duration_ms, 3000), 1200, 6000),
            }
          : null,
      });
    }
  }

  let background: ChatBackgroundDoc | null = null;
  const rawBg = doc.chat_background as Record<string, unknown> | null | undefined;
  if (rawBg && Array.isArray(rawBg.colors) && rawBg.colors.length > 0) {
    background = {
      id: String(rawBg.id ?? "bg"),
      name: String(rawBg.name ?? ""),
      kind: "blobs",
      colors: rawBg.colors.filter((c): c is string => typeof c === "string").slice(0, 4),
      duration_ms: clamp(num(rawBg.duration_ms, 14000), 8000, 40000),
    };
  }

  return {
    v: 2,
    unit: "dp",
    base_avatar: 48,
    enable_decoration: enabled,
    user_id: String(doc.user_id ?? ""),
    avatar_frame: frame,
    bubble_theme: bubble,
    pendants,
    chat_background: enabled ? background : null,
  };
}

/**
 * 头像该按什么形状剪裁（规范 4.3 的 mask_shape）。
 * 没有框就是 App 默认的圆角方块。
 */
export function avatarMaskRadius(shape: string | undefined, size: number): string {
  if (shape === "circle") return "50%";
  if (shape === "square") return "2px";
  return Math.round(size * 0.34) + "px";
}

/**
 * 头像核心尺寸：框的视觉内圈是 outer_ratio × inner_safe_ratio × 48dp，
 * 头像要缩到这个内圈里，不能露到框外面（规范 4.3）。
 */
export function avatarCoreSize(frame: AvatarFrameDoc | null | undefined, size: number): number {
  if (!frame) return size;
  // 框的外径是 size × outer_ratio，内圈是它的 inner_safe_ratio，
  // 头像要正好铺满这个内圈，否则框里会有一圈空隙
  const hole = frame.outer_ratio * frame.inner_safe_ratio;
  return Math.round(size * Math.min(3, Math.max(0.5, hole)));
}

/** bundled://deco/x.png → 主机上的实际地址；http(s) 原样返回（第 12 章白名单另行校验）。 */
export function mediaUrlOf(url: string, base: string): string {
  if (!url) return "";
  if (url.startsWith("bundled://deco/")) return base + "/deco/" + url.slice("bundled://deco/".length);
  // 用户上传的装饰资源
  if (url.startsWith("bundled://media/")) return base + "/media/" + url.slice("bundled://media/".length);
  if (url.startsWith("http://") || url.startsWith("https://")) return url;
  return url;
}