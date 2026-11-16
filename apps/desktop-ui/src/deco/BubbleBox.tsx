import type { CSSProperties, ReactNode } from "react";
import { mediaUrlOf, type DecorationDoc } from "./model";

/**
 * 气泡：九宫格用 border-image 实现（规范 6.3.1）。
 *   border-image-slice 里的 39 是「源图像素」，与 border_width_dp 的 3 倍关系由
 *   服务端断言过；这里直接用，不再二次换算。
 *   padding_css = padding - border_width_dp（4.4.2），否则文本比 Android 多缩进一圈。
 */
export function bubbleStyle(
  doc: DecorationDoc | null,
  mine: boolean,
  dark: boolean,
  base: string,
): { style: CSSProperties; deco: boolean } | null {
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
  const deco = bubbleStyle(doc, mine, dark, base);
  const cls = "bubble" + (className ? " " + className : "") + (deco ? " deco" : "");
  return (
    <div className={cls} style={deco ? { ...deco.style, ...style } : style} onClick={onClick}>
      {children}
    </div>
  );
}