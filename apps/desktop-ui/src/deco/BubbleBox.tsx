import type { CSSProperties, ReactNode } from "react";
import { mediaUrlOf, type BubbleThemeDoc, type DecorationDoc } from "./model";
import { useReducedMotion } from "../motion";

/**
 * 气泡：九宫格用 border-image 实现（规范 6.3.1）。
 *   border-image-slice 里的 39 是「源图像素」，与 border_width_dp 的 3 倍关系由
 *   服务端断言过；这里直接用，不再二次换算。
 *   padding_css = padding - border_width_dp（4.4.2），否则文本比 Android 多缩进一圈。
 */
/** 气泡文字色（深色主题下没有深色底图时沿用浅色那套，避免白底白字）。 */
export function bubbleInk(doc: DecorationDoc | null, mine: boolean, dark: boolean): string | undefined {
  const theme = doc?.bubble_theme;
  if (!theme) return undefined;
  const side = mine ? theme.outgoing : theme.incoming;
  const hasDarkAsset = !!side.bg_url_dark_web;
  const colorSet = side.text_color?.light ? side.text_color : theme.text_color;
  return dark && hasDarkAsset ? colorSet.dark : colorSet.light || colorSet.dark;
}

export function bubbleStyle(
  doc: DecorationDoc | null,
  mine: boolean,
  dark: boolean,
  base: string,
): { style: CSSProperties; deco: boolean } | null {
  const reduced = useReducedMotion();
  const theme = doc?.bubble_theme;
  if (!theme) return null;
  const side = mine ? theme.outgoing : theme.incoming;
  const border = side.border_width_dp;
  // 没有深色资源时，气泡底图在深色模式下也没变，文字色必须沿用浅色那套，
  // 否则会出现「白底白字」。
  const hasDarkAsset = !!side.bg_url_dark_web;
  const colorSet = side.text_color?.light ? side.text_color : theme.text_color;
  const textColor = dark && hasDarkAsset ? colorSet.dark : colorSet.light || colorSet.dark;
  const pad = (value: number) => Math.max(0, value - border);
  const style: CSSProperties = {
    background: "transparent",
    borderRadius: 0,
    borderStyle: "solid",
    borderWidth: border,
    borderColor: "transparent",
    borderImageSource: "url(" + mediaUrlOf(side.bg_url_web, base) + ")",
    borderImageSlice: side.slice + " fill",
    borderImageWidth: border + "px",
    borderImageRepeat: "stretch",
    borderImageOutset: 0,
    paddingTop: pad(side.padding.top),
    paddingRight: pad(side.padding.right),
    paddingBottom: pad(side.padding.bottom),
    paddingLeft: pad(side.padding.left),
    color: textColor,
  };
  return { style, deco: true };
}

function BubbleLayers({
  theme,
  base,
  reduced,
  children,
}: {
  theme: BubbleThemeDoc | null;
  base: string;
  reduced: boolean;
  children: ReactNode;
}) {
  const animated = theme?.animated;
  return (
    <>
      {animated && (
        // 动图流光：铺在气泡内部，文字在它上面。
        // 直接用原图，不走缩略图缓存 —— createImageBitmap 解 APNG 会给出不透明首帧。
        <span className="bubble-anim" aria-hidden="true" style={{ opacity: animated.opacity }}>
          <img
            src={mediaUrlOf(reduced ? animated.first_frame_url ?? animated.url : animated.url, base)}
            alt=""
            draggable={false}
          />
        </span>
      )}
      <span className="bubble-content">{children}</span>
    </>
  );
}

export function DecoBubble({
  doc,
  mine,
  dark,
  base,
  className = "",
  children,
  style,
  onClick,
}: {
  doc: DecorationDoc | null;
  mine: boolean;
  dark: boolean;
  base: string;
  className?: string;
  children: ReactNode;
  style?: CSSProperties;
  onClick?: () => void;
}) {
  const reduced = useReducedMotion();
  const theme = doc?.bubble_theme;
  const deco = bubbleStyle(doc, mine, dark, base);
  const ink = bubbleInk(doc, mine, dark);
  const skin = theme?.skin?.[mine ? "outgoing" : "incoming"];
  // 有 skin 时：几何、圆角、内边距全部沿用默认气泡，只把颜色和角饰换掉
  if (skin) {
    const ornament = theme?.skin?.ornament_urls;
    const cls =
      "bubble bubble-skin" +
      (className ? " " + className : "") +
      (ornament ? " has-ornament" : "");
    return (
      <div
        className={cls}
        style={{
          background: skin.fill,
          borderColor: skin.border,
          color: ink,
          ...(ornament
            ? ({
                "--orn-left": `url(${mediaUrlOf(ornament.left, base)})`,
                "--orn-right": `url(${mediaUrlOf(ornament.right, base)})`,
              } as CSSProperties)
            : {}),
          ...style,
        }}
        data-orn-left={ornament ? mediaUrlOf(ornament.left, base) : undefined}
        data-orn-right={ornament ? mediaUrlOf(ornament.right, base) : undefined}
        onClick={onClick}
      >
        {BubbleLayers({ theme: theme ?? null, base, reduced, children })}
      </div>
    );
  }
  const cls = "bubble" + (className ? " " + className : "") + (deco ? " deco" : "");
  return (
    <div className={cls} style={deco ? { ...deco.style, ...style } : style} onClick={onClick}>
      {BubbleLayers({ theme: theme ?? null, base, reduced, children })}
    </div>
  );
}