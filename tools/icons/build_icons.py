#!/usr/bin/env python3
"""鲸聊图标构建脚本。图标源在 iconlib.py 的 ICONS 里。
运行：python tools/build_icons.py  → 重新生成 svg/ svg-sm/ android/ desktop/ brand/ preview.png
依赖：pip install cairosvg pillow
"""
import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
from iconlib import *   # noqa

def build_icons():
    for num, fn, comp, parts, note in ICONS:
        write(ROOT/"svg"/f"{fn}.svg", svg_of(parts, 1.5, title=f"{num} {note}"))
        if any(k in (S, SF) for _, k in parts):
            write(ROOT/"svg-sm"/f"{fn}.svg", svg_of(parts, 1.75, title=f"{num} {note}"))
        write(ROOT/"android"/"drawable"/f"{vd_name(fn)}.xml", vd_of(parts, 1.5))
    # 通知栏小图标：纯 alpha 的鲸鱼剪影
    notify = [d for n, fn, c, d, _ in ICONS if fn == "whale-large"][0]
    write(ROOT/"android"/"drawable"/"ic_notify.xml", vd_of(notify))
    # Icons.tsx
    tsx = ['// 由 tools/build_icons.py 生成，请勿手改。要改图标就改 build_icons.py 里的 ICONS。',
           "import type { SVGProps } from 'react';", "",
           "export type IconProps = Omit<SVGProps<SVGSVGElement>, 'width' | 'height'> & { size?: number; strokeWidth?: number };",
           "type Part = [string, 's' | 'f' | 'sf' | 'fe'];", "",
           "function mk(parts: Part[]) {",
           "  return function Icon({ size = 24, strokeWidth, ...rest }: IconProps) {",
           "    // 尺寸阶梯：≤14px 线宽加粗到 1.75 做视觉补偿",
           "    const sw = strokeWidth ?? (size <= 14 ? 1.75 : 1.5);",
           "    return (",
           '      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width={size} height={size} fill="none"',
           '        stroke="currentColor" strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...rest}>',
           "        {parts.map(([d, k], i) => (",
           "          <path key={i} d={d}",
           "            fill={k === 's' ? 'none' : 'currentColor'}",
           "            fillRule={k === 'fe' ? 'evenodd' : undefined}",
           "            stroke={k === 'f' || k === 'fe' ? 'none' : undefined} />",
           "        ))}", "      </svg>", "    );", "  };", "}", ""]
    for num, fn, comp, parts, note in ICONS:
        tsx.append(f"/** {num} · {note} */")
        tsx.append(f"export const {comp} = mk({json.dumps([[d, k] for d, k in parts], ensure_ascii=False)});")
    tsx += ["",
            "/** 01 · 品牌鲸鱼：≥32px 自动换成大尺寸实心简化形 */",
            "export const WhaleLogo = (p: IconProps) => ((p.size ?? 24) >= 32 ? WhaleLarge(p) : WhaleMark(p));",
            "/** 36 · 点赞：filled 切换空心 / 实心 */",
            "export const HeartIconStateful = ({ filled, ...p }: IconProps & { filled?: boolean }) => (filled ? HeartFilled(p) : HeartIcon(p));", ""]
    write(ROOT/"desktop"/"Icons.tsx", "\n".join(tsx))
    # INDEX
    rows = ["| 编号 | SVG | 桌面组件 | 安卓 drawable | 说明 |", "|---|---|---|---|---|"]
    for num, fn, comp, parts, note in ICONS:
        rows.append(f"| {num} | `svg/{fn}.svg` | `{comp}` | `{vd_name(fn)}.xml` | {note} |")
    write(ROOT/"INDEX.md", "# 图标编号对照表\n\n编号与《图标清单》第三节一一对应；N 开头为新增，L / F 后缀为同一图标的变体。\n\n" + "\n".join(rows) + "\n")

# ---------- 品牌 & App 图标 ----------
def whale_group(scale, cx, cy, body="#FFFFFF", eye="#0B3A8C", spout=None, sw=1.5):
    spout = spout or body
    # 鲸鱼在 24 格内的视觉中心约 (11.4, 12)
    tx, ty = cx - 12.6*scale, cy - 11.3*scale
    return (f'<g transform="translate({tx:.1f} {ty:.1f}) scale({scale})">'
            f'<path d="{WHALE_BODY}" fill="{body}"/>'
            f'<path d="{WHALE_SPOUT}" fill="none" stroke="{spout}" stroke-width="{sw}" stroke-linecap="round"/>'
            f'<path d="{circ(*WHALE_EYE)}" fill="{eye}"/></g>')

GRAD = ('<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">'
        '<stop offset="0" stop-color="#3B82F6"/><stop offset="1" stop-color="#1CC3E6"/></linearGradient></defs>')
def wave(w, y0, op=.18):
    k = w/1024
    return (f'<path d="M0 {y0*k:.0f}C{170*k:.0f} {(y0-60)*k:.0f} {300*k:.0f} {(y0+60)*k:.0f} {512*k:.0f} {y0*k:.0f}'
            f'S{860*k:.0f} {(y0-60)*k:.0f} {w} {y0*k:.0f}V{w}H0Z" fill="#fff" fill-opacity="{op}"/>')

def brand_svgs():
    B = ROOT/"brand"
    # 1024 圆角方图标
    s = (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024">{GRAD}'
         '<clipPath id="c"><rect width="1024" height="1024" rx="230"/></clipPath>'
         '<g clip-path="url(#c)"><rect width="1024" height="1024" fill="url(#g)"/>' + wave(1024, 850) + '</g>'
         + whale_group(33, 512, 500) + '</svg>')
    write(B/"icon.svg", s)
    # 圆形（安卓 round / 托盘用）
    r = s.replace('<rect width="1024" height="1024" rx="230"/></clipPath>', '<circle cx="512" cy="512" r="512"/></clipPath>')
    write(B/"icon-round.svg", r)
    # 托盘：小尺寸专用，鲸鱼更大、无波浪、无喷水（24px 不糊）
    t = (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024">{GRAD}'
         '<rect width="1024" height="1024" rx="200" fill="url(#g)"/>'
         f'<g transform="translate({512-12.6*44:.1f} {540-13.1*44:.1f}) scale(44)"><path d="{WHALE_BODY}" fill="#fff"/><path d="{circ(*WHALE_EYE)}" fill="#0B3A8C"/></g></svg>')
    write(B/"tray.svg", t)
    # 自适应前景 / 背景（432×432，前景鲸鱼在 264px 安全圆内）
    fg = ('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 432 432">' + whale_group(12.2, 216, 212, sw=1.6) + '</svg>')
    bg = (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 432 432">{GRAD}<rect width="432" height="432" fill="url(#g)"/>' + wave(432, 358) + '</svg>')
    write(B/"ic_launcher_foreground.svg", fg)
    write(B/"ic_launcher_background.svg", bg)
    # 单色版（安卓 13 主题图标）：白色鲸鱼，无眼睛
    mono = ('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 432 432"><g transform="translate(%.1f %.1f) scale(12.2)">'
            '<path d="%s" fill="#000" fill-rule="evenodd"/><path d="%s" fill="none" stroke="#000" stroke-width="1.6" stroke-linecap="round"/></g></svg>'
            % (216-12.6*12.2, 212-11.3*12.2, WHALE_BODY + circ(*WHALE_EYE), WHALE_SPOUT))
    write(B/"ic_launcher_monochrome.svg", mono)

def render_all():
    import cairosvg
    from PIL import Image
    B = ROOT/"brand"
    def png(svg, out, size):
        out = Path(out); out.parent.mkdir(parents=True, exist_ok=True)
        cairosvg.svg2png(url=str(svg), write_to=str(out), output_width=size, output_height=size)
    png(B/"icon.svg", B/"icon-1024.png", 1024)
    png(B/"icon.svg", ROOT/"desktop"/"icon-256.png", 256)
    png(B/"icon.svg", B/"icon-512-store.png", 512)
    # exe ico
    big = Image.open(B/"icon-1024.png").convert("RGBA")
    big.save(ROOT/"desktop"/"icon.ico", sizes=[(s, s) for s in (16, 24, 32, 48, 64, 128, 256)])
    # tray ico
    png(B/"tray.svg", B/"tray-256.png", 256)
    Image.open(B/"tray-256.png").convert("RGBA").save(ROOT/"desktop"/"tray.ico", sizes=[(16, 16), (24, 24), (32, 32), (48, 48)])
    # 自适应分层
    A = ROOT/"android"
    png(B/"ic_launcher_foreground.svg", A/"drawable-xxxhdpi"/"ic_launcher_foreground.png", 432)
    png(B/"ic_launcher_background.svg", A/"drawable-xxxhdpi"/"ic_launcher_background.png", 432)
    png(B/"ic_launcher_monochrome.svg", A/"drawable-xxxhdpi"/"ic_launcher_monochrome.png", 432)
    # 旧机型 mipmap
    for d, px in (("mdpi", 48), ("hdpi", 72), ("xhdpi", 96), ("xxhdpi", 144), ("xxxhdpi", 192)):
        png(B/"icon.svg", A/f"mipmap-{d}"/"ic_launcher.png", px)
        png(B/"icon-round.svg", A/f"mipmap-{d}"/"ic_launcher_round.png", px)
    ns = 'xmlns:android="http://schemas.android.com/apk/res/android"'
    for nm in ("ic_launcher", "ic_launcher_round"):
        write(A/"mipmap-anydpi-v26"/f"{nm}.xml",
              f'<?xml version="1.0" encoding="utf-8"?>\n<adaptive-icon {ns}>\n'
              '    <background android:drawable="@drawable/ic_launcher_background"/>\n'
              '    <foreground android:drawable="@drawable/ic_launcher_foreground"/>\n'
              '    <monochrome android:drawable="@drawable/ic_launcher_monochrome"/>\n</adaptive-icon>\n')

def preview():
    import cairosvg
    cols, cell, sc = 10, 120, 2.5
    rows = math.ceil(len(ICONS)/cols)
    W, H = cols*cell, rows*cell + 20
    parts = [f'<svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{H}" viewBox="0 0 {W} {H}"><rect width="{W}" height="{H}" fill="#fff"/>']
    for i, (num, fn, comp, p, note) in enumerate(ICONS):
        x, y = (i % cols)*cell + (cell-24*sc)/2, (i//cols)*cell + 14
        inner = svg_of(p, 1.5, "#1f2937").split("\n", 1)[1].rsplit("</svg>", 1)[0]
        parts.append(f'<g transform="translate({x} {y}) scale({sc})" fill="none" stroke="#1f2937" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">{inner}</g>')
        parts.append(f'<text x="{(i%cols)*cell+cell/2}" y="{y+24*sc+16}" font-size="11" font-family="DejaVu Sans, Arial" text-anchor="middle" fill="#6b7280">{num} {fn}</text>')
    parts.append("</svg>")
    cairosvg.svg2png(bytestring="".join(parts).encode(), write_to=str(ROOT/"preview.png"), scale=1)

if __name__ == "__main__":
    build_icons(); brand_svgs()
    try:
        render_all(); preview()
    except ImportError as e:
        print("跳过 PNG/ICO 生成（缺依赖）:", e)
    print("done:", len(ICONS), "icons")
