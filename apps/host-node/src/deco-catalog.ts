import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

/**
 * 装扮目录 + 协议组装（对应《聊天窗口视觉与动效规范 v2.2》第 4 章）。
 *
 * 目录（catalog.json）是设计侧产出的静态资源清单，用户只有一份"选择"（selection），
 * 下发前在这里把选择组装成第 4 章规定的完整协议对象。
 * 所有比率/尺寸在这里做一次 clamp，客户端仍然按第 3.6 节再兜一次底。
 */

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
  /** 扩展：气泡两个方向的明暗差很大时，各自给一套文字色（缺省回落到主题级）。 */
  text_color?: { light: string; dark: string };
  bg_url_dark_android?: string;
  bg_url_dark_web?: string;
}

/** 动图气泡的流光叠层（扩展字段，规范里没有动图气泡这一说）。 */
export interface BubbleAnimatedDoc {
  type: "apng" | "animated_webp";
  url: string;
  first_frame_url?: string;
  fallback_static_url?: string;
  opacity?: number;
}

/** 新渲染方式：在默认气泡上换色，几何完全沿用默认气泡。 */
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
  bg_url_dark_android?: string;
  bg_url_dark_web?: string;
}

export interface PendantDoc {
  id: string;
  anchor: string;
  offset: { x: number; y: number };
  size_dp: number;
  media: MediaRef;
  motion?: { type: "float" | "spin" | null; amplitude_dp?: number; duration_ms?: number } | null;
}

/** 聊天背景装饰（规范 7.8，协议本身没定义对象，这里作为扩展字段下发）。 */
export interface ChatBackgroundDoc {
  id: string;
  name: string;
  kind: "blobs";
  colors: string[];
  duration_ms: number;
}

export interface DecorationDoc {
  v: 2;
  unit: "dp";
  base_avatar: 48;
  enable_decoration: boolean;
  user_id: string;
  avatar_frame: AvatarFrameDoc | null;
  bubble_theme: BubbleThemeDoc | null;
  pendants: PendantDoc[];
  preview_url?: string;
  /** 扩展：规范 7.8「聊天背景动态装饰」。不认识的端会忽略。 */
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
  unit: string;
  frames: CatalogEntry<AvatarFrameDoc>[];
  bubbles: CatalogEntry<BubbleThemeDoc>[];
  pendants: CatalogEntry<PendantDoc>[];
  backgrounds: ChatBackgroundDoc[];
}

export interface DecoSelection {
  enable: boolean;
  /** null = 原生样式 */
  frame: string | null;
  bubble: string | null;
  pendants: string[];
  background: string | null;
}

/**
 * 第 12 章安全：
 * - 只认 bundled://deco/<文件名> 和显式白名单里的 https 主机；
 * - 解码后体积超过上限的动图直接降级成静态图，防 WebP/APNG 炸弹。
 */
const BUNDLED_RE = /^bundled:\/\/(deco|media)\/[A-Za-z0-9_.-]+$/;
const MAX_DECODED_BYTES = 8 * 1024 * 1024;

function allowedHosts(): string[] {
  return (process.env.WHALE_DECO_HOSTS ?? "")
    .split(",")
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);
}

export function isAllowedMediaUrl(url: string): boolean {
  if (BUNDLED_RE.test(url)) return true;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return false;
    const host = parsed.host.toLowerCase();
    return allowedHosts().includes(host);
  } catch {
    return false;
  }
}

/** 动图超预算就退回静态图；静态图超预算就不要这个装扮。 */
function sanitizeMedia(media: MediaRef): MediaRef | null {
  if (!media || typeof media.url !== "string") return null;
  if (!isAllowedMediaUrl(media.url)) return null;
  if (media.first_frame_url && !isAllowedMediaUrl(media.first_frame_url)) {
    media = { ...media, first_frame_url: undefined };
  }
  if (media.fallback_static_url && !isAllowedMediaUrl(media.fallback_static_url)) {
    media = { ...media, fallback_static_url: undefined };
  }
  const bytes = media.decoded_bytes_estimate ?? 0;
  if (bytes > MAX_DECODED_BYTES) {
    if (media.fallback_static_url) {
      return { type: "static", url: media.fallback_static_url, decoded_bytes_estimate: media.decoded_bytes_estimate };
    }
    if (media.first_frame_url) {
      return { type: "static", url: media.first_frame_url, decoded_bytes_estimate: media.decoded_bytes_estimate };
    }
    return null;
  }
  return media;
}

export const DEFAULT_SELECTION: DecoSelection = {
  enable: true,
  frame: null,
  bubble: null,
  pendants: [],
  background: null,
};

const EMPTY_CATALOG: DecoCatalog = {
  version: 2, base_avatar: 48, unit: "dp",
  frames: [], bubbles: [], pendants: [], backgrounds: [],
};

/** 资源目录：环境变量 > 打包后同级 deco/ > 源码 assets/deco。 */
export function resolveDecoDir(): string {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const candidates = [
    process.env.WHALE_DECO_DIR,
    path.join(here, "deco"),
    path.join(here, "..", "assets", "deco"),
    path.join(here, "..", "..", "assets", "deco"),
  ];
  for (const candidate of candidates) {
    if (candidate && existsSync(path.join(candidate, "catalog.json"))) return candidate;
  }
  return candidates[1]!;
}

export function loadCatalog(dir = resolveDecoDir()): DecoCatalog {
  const file = path.join(dir, "catalog.json");
  try {
    const raw = JSON.parse(readFileSync(file, "utf8")) as Partial<DecoCatalog>;
    return {
      version: raw.version ?? 2,
      base_avatar: raw.base_avatar ?? 48,
      unit: raw.unit ?? "dp",
      frames: Array.isArray(raw.frames) ? raw.frames : EMPTY_CATALOG.frames,
      bubbles: Array.isArray(raw.bubbles) ? raw.bubbles : EMPTY_CATALOG.bubbles,
      pendants: Array.isArray(raw.pendants) ? raw.pendants : EMPTY_CATALOG.pendants,
      backgrounds: Array.isArray(raw.backgrounds) ? raw.backgrounds : EMPTY_CATALOG.backgrounds,
    };
  } catch {
    return { ...EMPTY_CATALOG };
  }
}

export function normalizeSelection(input: unknown): DecoSelection {
  const raw = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const str = (value: unknown): string | null =>
    typeof value === "string" && value.trim() ? value.trim() : null;
  const list = Array.isArray(raw.pendants)
    ? raw.pendants.filter((item): item is string => typeof item === "string" && !!item.trim()).slice(0, 3)
    : [];
  return {
    enable: raw.enable === undefined ? true : raw.enable !== false,
    frame: str(raw.frame),
    bubble: str(raw.bubble),
    pendants: [...new Set(list)],
    background: str(raw.background),
  };
}

export function findEntry<T>(list: CatalogEntry<T>[], id: string | null): CatalogEntry<T> | null {
  if (!id) return null;
  return list.find((item) => item.id === id) ?? null;
}

/** 第 3.3 节：协议下发的时长必须夹在 1200~6000ms，防服务端下发异常值。 */
function clampDuration(ms: unknown, fallback: number): number {
  const value = typeof ms === "number" && Number.isFinite(ms) ? ms : fallback;
  return Math.round(Math.min(6000, Math.max(1200, value)));
}

function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
  const num = typeof value === "number" && Number.isFinite(value) ? value : fallback;
  return Math.min(max, Math.max(min, num));
}

export function buildDecorationDoc(
  catalog: DecoCatalog,
  selection: DecoSelection,
  userId: string,
  now = Date.now(),
  enabled = true,
): DecorationDoc {
  const enable = enabled && selection.enable;
  if (!enable) {
    return {
      v: 2, unit: "dp", base_avatar: 48, enable_decoration: false,
      user_id: userId, avatar_frame: null, bubble_theme: null, pendants: [],
      chat_background: null,
    };
  }

  const frameEntry = findEntry(catalog.frames, selection.frame);
  let avatarFrame: AvatarFrameDoc | null = null;
  if (frameEntry) {
    const source = frameEntry.doc;
    const layers: FrameLayer[] = (Array.isArray(source.layers) ? source.layers : [])
      .filter((layer) => layer && layer.media && typeof layer.media.url === "string")
      .slice(0, 2)
      .map((layer): FrameLayer | null => {
        const media = sanitizeMedia(layer.media);
        if (!media) return null;
        return {
          role: layer.role === "behind" ? ("behind" as const) : ("front" as const),
          z: layer.role === "behind" ? -1 : 1,
          media,
          decoded_bytes_estimate: media.decoded_bytes_estimate,
        };
      })
      .filter((layer): layer is FrameLayer => layer !== null);
    if (layers.length > 0) {
      avatarFrame = {
        id: source.id ?? frameEntry.id,
        outer_ratio: clampNumber(source.outer_ratio, 1, 2, 1.4),
        inner_safe_ratio: clampNumber(source.inner_safe_ratio, 0.5, 1, 0.85),
        mask_shape: source.mask_shape === "square" || source.mask_shape === "rounded" ? source.mask_shape : "circle",
        layers,
        floating: source.floating
          ? {
              enabled: source.floating.enabled !== false,
              amplitude_dp: clampNumber(source.floating.amplitude_dp, 0, 8, 3),
              duration_ms: clampDuration(source.floating.duration_ms, 3000),
            }
          : undefined,
      };
    }
  }

  const bubbleEntry = findEntry(catalog.bubbles, selection.bubble);
  let bubbleTheme: BubbleThemeDoc | null = null;
  if (bubbleEntry) {
    const source = bubbleEntry.doc;
    const fixSide = (side: BubbleSideDoc | undefined): BubbleSideDoc | null => {
      if (!side || !side.bg_url_web) return null;
      if (!isAllowedMediaUrl(side.bg_url_web)) return null;
      const border = clampNumber(side.border_width_dp, 4, 20, 12);
      const padding = side.padding ?? { top: 12, right: 12, bottom: 12, left: 12 };
      // 第 4.4.2 节：各边 padding ≥ border_width_dp，否则文字会压到角区
      const clampPad = (value: unknown) => Math.max(border, clampNumber(value, 0, 48, border));
      return {
        bg_url_android: side.bg_url_android || side.bg_url_web,
        bg_url_web: side.bg_url_web,
        slice: Math.round(clampNumber(side.slice, 9, 120, border * 3)),
        border_width_dp: border,
        padding: {
          top: clampPad(padding.top), right: clampPad(padding.right),
          bottom: clampPad(padding.bottom), left: clampPad(padding.left),
        },
        ...(side.text_color && (side.text_color.light || side.text_color.dark)
          ? {
              text_color: {
                light: side.text_color.light || source.text_color?.light || "#1B2430",
                dark: side.text_color.dark || side.text_color.light || source.text_color?.dark || "#E8EEF9",
              },
            }
          : {}),
      };
    };
    const incoming = fixSide(source.incoming);
    const outgoing = fixSide(source.outgoing);
    // 动图流光：URL 同样要过白名单
    const rawAnimated = (source as { animated?: Record<string, unknown> }).animated;
    let animated: BubbleAnimatedDoc | undefined;
    if (rawAnimated && typeof rawAnimated.url === "string" && isAllowedMediaUrl(rawAnimated.url)) {
      animated = {
        type: rawAnimated.type === "animated_webp" ? "animated_webp" : "apng",
        url: rawAnimated.url,
        first_frame_url:
          typeof rawAnimated.first_frame_url === "string" && isAllowedMediaUrl(rawAnimated.first_frame_url)
            ? rawAnimated.first_frame_url
            : undefined,
        opacity: clampNumber(rawAnimated.opacity, 0, 1, 0.5),
      };
    }
    const rawSkin = (source as { skin?: Record<string, unknown> }).skin;
    let skin: BubbleSkinDoc | undefined;
    if (rawSkin && typeof rawSkin === "object") {
      const pick = (v: unknown) => {
        const item = (v ?? {}) as Record<string, unknown>;
        return {
          fill: typeof item.fill === "string" ? item.fill : "#888888",
          border: typeof item.border === "string" ? item.border : "#666666",
        };
      };
      const urls = (rawSkin.ornament_urls ?? {}) as Record<string, unknown>;
      const okLeft = typeof urls.left === "string" && isAllowedMediaUrl(urls.left);
      const okRight = typeof urls.right === "string" && isAllowedMediaUrl(urls.right);
      skin = {
        incoming: pick(rawSkin.incoming),
        outgoing: pick(rawSkin.outgoing),
        ...(okLeft && okRight
          ? { ornament_urls: { left: urls.left as string, right: urls.right as string } }
          : {}),
      };
    }
    if (incoming && outgoing) {
      bubbleTheme = {
        id: source.id ?? bubbleEntry.id,
        ...(skin ? { skin } : {}),
        ...(animated ? { animated } : {}),
        incoming,
        outgoing,
        text_color: {
          light: source.text_color?.light || "#1B2430",
          dark: source.text_color?.dark || "#E8EEF9",
        },
        bubble_max_width_ratio: clampNumber(source.bubble_max_width_ratio, 0.4, 0.9, 0.62),
        gradient_policy: source.gradient_policy === "none" ? "none" : "single_axis",
      };
    }
  }

  const pendants: PendantDoc[] = [];
  for (const id of selection.pendants.slice(0, 3)) {
    const entry = findEntry(catalog.pendants, id);
    if (!entry) continue;
    const source = entry.doc;
    const safeMedia = sanitizeMedia(source.media);
    if (!safeMedia) continue;
    pendants.push({
      id: source.id ?? entry.id,
      anchor: source.anchor || "bubble_top_right@outer",
      offset: {
        x: clampNumber(source.offset?.x, -64, 64, 0),
        y: clampNumber(source.offset?.y, -64, 64, 0),
      },
      size_dp: clampNumber(source.size_dp, 12, 64, 24),
      media: safeMedia,
      motion: source.motion
        ? {
            type: source.motion.type === "spin" ? "spin" : source.motion.type === "float" ? "float" : null,
            amplitude_dp: clampNumber(source.motion.amplitude_dp, 0, 12, 5),
            duration_ms: clampDuration(source.motion.duration_ms, 3000),
          }
        : null,
    });
  }

  const background = catalog.backgrounds.find((item) => item.id === selection.background) ?? null;

  return {
    v: 2,
    unit: "dp",
    base_avatar: 48,
    enable_decoration: true,
    user_id: userId,
    avatar_frame: avatarFrame,
    bubble_theme: bubbleTheme,
    pendants,
    chat_background: background && background.id !== "bg_none"
      ? { ...background }
      : null,
    ...(avatarFrame ? { preview_url: "whalechat://deco/preview/" + avatarFrame.id } : {}),
  };
}
/** 用户上传的自定义装饰：按 kind 生成和内置条目同构的 doc，直接进 catalog。 */
export type CustomKind = "bubble" | "frame" | "background" | "pendant";

export interface CustomEntryRow {
  id: string;
  kind: CustomKind;
  name: string;
  mediaId: string;
  /** 头像框/背景的可选参数，存 JSON */
  meta: Record<string, unknown>;
}

const uid = (prefix: string) => prefix + "_" + Math.random().toString(36).slice(2, 10);

/**
 * 把用户上传的媒体包成内置同构的条目。
 * 气泡按九宫格处理（用户在模板上画的就是 96×140、切片 42 的画布）；
 * 头像框整张当 front 层，配 circle 遮罩；背景整张铺满。
 */
export function buildCustomCatalogEntry(
  row: CustomEntryRow,
  mediaUrl: string,
): CatalogEntry<unknown> {
  if (row.kind === "bubble") {
    const side = {
      bg_url_android: mediaUrl,
      bg_url_web: mediaUrl,
      slice: 42,
      border_width_dp: 14,
      padding: { top: 19, right: 17, bottom: 17, left: 17 },
      text_color: {
        light: (row.meta.textColor as string) || "#1B2430",
        dark: (row.meta.textColorDark as string) || (row.meta.textColor as string) || "#EAF0FF",
      },
    };
    return {
      id: row.id,
      name: row.name,
      custom: true,
      doc: {
        id: row.id,
        incoming: side,
        outgoing: side,
        text_color: side.text_color,
        bubble_max_width_ratio: 0.62,
        gradient_policy: "none",
      },
    } as CatalogEntry<unknown>;
  }
  if (row.kind === "frame") {
    return {
      id: row.id,
      name: row.name,
      custom: true,
      doc: {
        id: row.id,
        outer_ratio: clampNumber(row.meta.outerRatio, 1, 2.2, 1.35),
        inner_safe_ratio: clampNumber(row.meta.innerSafeRatio, 0.5, 0.98, 0.8),
        mask_shape: (row.meta.maskShape as string) === "rounded" ? "rounded" : "circle",
        layers: [{ role: "front", z: 1, media: { type: "static", url: mediaUrl } }],
      },
    } as CatalogEntry<unknown>;
  }
  if (row.kind === "pendant") {
    return {
      id: row.id,
      name: row.name,
      custom: true,
      doc: {
        id: row.id,
        anchor: "bubble_top_right@outer",
        offset: { x: clampNumber(row.meta.offsetX, -40, 40, -8), y: clampNumber(row.meta.offsetY, -40, 40, -10) },
        size_dp: clampNumber(row.meta.sizeDp, 12, 48, 24),
        media: { type: "static", url: mediaUrl },
        motion: { type: "float", amplitude_dp: 5, duration_ms: 3000 },
      },
    } as CatalogEntry<unknown>;
  }
  return {
    id: row.id,
    name: row.name,
    custom: true,
    doc: { id: row.id, url: mediaUrl, mode: "cover" },
  } as CatalogEntry<unknown>;
}

export function makeCustomId(kind: CustomKind): string {
  return uid("custom_" + kind);
}
