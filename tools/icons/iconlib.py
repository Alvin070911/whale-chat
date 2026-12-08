#!/usr/bin/env python3
"""共享几何库：基础图形助手 + 基础图标 BASE（ICONS）+ SVG/VectorDrawable 输出。"""
import math, os, json, sys, shutil
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
import re
f = lambda x: ("%.2f" % x).rstrip("0").rstrip(".")
_NUM = re.compile(r"-?(?:\d+\.?\d*|\.\d+)")
def _n(m):
    t = f(float(m.group()))
    if t in ("-0", ""): t = "0"
    if t.startswith("0."): t = t[1:]
    elif t.startswith("-0."): t = "-" + t[2:]
    return t
def clean_d(d):
    """规范化路径数字：去尾零、去前导 0，保证相邻数字不会粘连"""
    return _NUM.sub(_n, d)

# ---------- 几何助手 ----------
def circ(cx, cy, r):
    return f"M{f(cx-r)} {f(cy)}A{f(r)} {f(r)} 0 1 0 {f(cx+r)} {f(cy)}A{f(r)} {f(r)} 0 1 0 {f(cx-r)} {f(cy)}Z"
def rrect(x, y, w, h, r):
    return (f"M{f(x+r)} {f(y)}H{f(x+w-r)}A{f(r)} {f(r)} 0 0 1 {f(x+w)} {f(y+r)}V{f(y+h-r)}"
            f"A{f(r)} {f(r)} 0 0 1 {f(x+w-r)} {f(y+h)}H{f(x+r)}A{f(r)} {f(r)} 0 0 1 {f(x)} {f(y+h-r)}"
            f"V{f(y+r)}A{f(r)} {f(r)} 0 0 1 {f(x+r)} {f(y)}Z")
def gear(cx=12, cy=12, ro=9.2, rr=7.0, n=8):
    pts = []
    for k in range(n):
        a = 2*math.pi*k/n - math.pi/2
        step = 2*math.pi/n
        for da, r in ((-0.30, rr), (-0.17, ro), (0.17, ro), (0.30, rr)):
            ang = a + da*step*1.5
            pts.append((cx + r*math.cos(ang), cy + r*math.sin(ang)))
    return "M" + "L".join(f"{f(x)} {f(y)}" for x, y in pts) + "Z"
def star(cx=12, cy=12.9, ro=9.2, ri=4.3):
    pts = []
    for k in range(10):
        r = ro if k % 2 == 0 else ri
        a = -math.pi/2 + k*math.pi/5
        pts.append((cx + r*math.cos(a), cy + r*math.sin(a)))
    return "M" + "L".join(f"{f(x)} {f(y)}" for x, y in pts) + "Z"

# ---------- 鲸鱼 ----------
WHALE_BODY = ("M3 13.6C3 9.5 6.4 6.8 10.6 6.8c2.9 0 5 1.3 6.4 3.3.5-1.8 1.4-3.2 2.9-4.1.1 1.2.5 2 1.2 2.6.9-.1 1.6-.5 2-1"
              "-.2 2.2-1 3.9-2.4 5.2.1.7 0 1.5-.3 2.2-1 2.7-3.8 4.4-7.3 4.4C6.7 19.5 3 17.6 3 13.6z")
WHALE_SPOUT = "M9.8 6.6V4.2M9.8 4.2c-.3-.9-1.2-1.4-2.2-1.2M9.8 4.2c.3-.9 1.2-1.4 2.2-1.2"
WHALE_EYE = (7.2, 11.6, 0.95)

S, F, SF, FE, SA = "s", "f", "sf", "fe", "sa"   # SA = 25% 透明描边（加载环底轨）
# (编号, 文件名, 桌面组件名, parts, 备注)
ICONS = [
 ("01", "whale", "WhaleMark", [(WHALE_BODY, S), (WHALE_SPOUT, S), (circ(*WHALE_EYE), F)], "品牌鲸鱼 · 单色 mark（16/24/32 可用）"),
 ("01L","whale-large", "WhaleLarge", [(WHALE_BODY + circ(*WHALE_EYE), FE), (WHALE_SPOUT, S)], "品牌鲸鱼 · 大尺寸实心简化形（32px 以上，主页大图/空态）"),
 ("02", "chat", "ChatIcon", [("M5.5 4h13A1.5 1.5 0 0 1 20 5.5v9a1.5 1.5 0 0 1-1.5 1.5H11l-4.5 4v-4H5.5A1.5 1.5 0 0 1 4 14.5v-9A1.5 1.5 0 0 1 5.5 4z", S)], "聊天 / 单聊"),
 ("03", "contacts", "ContactsIcon", [(circ(9, 8, 3.2), S), ("M3 20v-.5a6 6 0 0 1 12 0v.5", S), ("M15.5 4.9a3.2 3.2 0 0 1 0 6.2", S), ("M17.6 13.9a6 6 0 0 1 3.4 5.6V20", S)], "通讯 / 群"),
 ("04", "globe", "GlobeIcon", [(circ(12, 12, 9), S), ("M3 12h18", S), ("M12 3c2.5 2.5 3.8 5.5 3.8 9S14.5 18.5 12 21c-2.5-2.5-3.8-5.5-3.8-9S9.5 5.5 12 3z", S)], "动态"),
 ("05", "book", "BookIcon", [("M5 19V5a2 2 0 0 1 2-2h12v14H7a2 2 0 0 0-2 2z", S), ("M5 19a2 2 0 0 0 2 2h12v-4", S), ("M9 7.5h6", S)], "日记本"),
 ("06", "user", "UserIcon", [(circ(12, 8, 4), S), ("M4.5 20.5v-1a6 6 0 0 1 6-6h3a6 6 0 0 1 6 6v1", S)], "我的 / 我"),
 ("07", "smartphone", "SmartphoneIcon", [(rrect(6.5, 2.5, 11, 19, 2.5), S), ("M10.5 18.5h3", S)], "手机 / 设备"),
 ("08", "settings", "SettingsIcon", [(gear(), S), (circ(12, 12, 2.8), S)], "设置"),
 ("09", "menu", "MenuIcon", [("M4 7h16M4 12h16M4 17h16", S)], "收起 / 展开列表"),
 ("10", "minimize", "MinimizeIcon", [("M5 12h14", S)], "最小化"),
 ("11", "maximize", "MaximizeIcon", [(rrect(5, 5, 14, 14, 1.5), S)], "最大化"),
 ("12", "close", "CloseIcon", [("M6 6l12 12M18 6L6 18", S)], "关闭 / 移除"),
 ("13", "plus", "PlusIcon", [("M12 5v14M5 12h14", S)], "新建 / 添加"),
 ("14", "search", "SearchIcon", [(circ(10.5, 10.5, 6.5), S), ("M15.5 15.5L20 20", S)], "搜索"),
 ("15", "send", "SendIcon", [("M20.5 3.5L10.2 13.8", S), ("M20.5 3.5L14 20.5l-3.8-6.7L3.5 10z", S)], "发送"),
 ("16", "pencil", "PencilIcon", [("M4 20l.8-4.2L16.6 4a2.1 2.1 0 0 1 3 3L7.8 18.8z", S), ("M14.5 6.2l3.3 3.3", S)], "编辑 / 改"),
 ("17", "trash", "TrashIcon", [("M4 6.5h16", S), ("M9.5 6.5v-2a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1v2", S), ("M6.5 6.5l.8 13a1.5 1.5 0 0 0 1.5 1.4h6.4a1.5 1.5 0 0 0 1.5-1.4l.8-13", S), ("M10 10.5v6M14 10.5v6", S)], "删除"),
 ("18", "download", "DownloadIcon", [("M12 4v11M7.5 10.5L12 15l4.5-4.5", S), ("M4.5 19.5h15", S)], "导出 / 另存为"),
 ("19", "paperclip", "PaperclipIcon", [("M19.5 11.5l-7.8 7.8a4.5 4.5 0 0 1-6.4-6.4l8.3-8.3a3 3 0 0 1 4.2 4.2l-8.3 8.3a1.5 1.5 0 0 1-2.1-2.1l7.6-7.6", S)], "附件"),
 ("20", "qr", "QrIcon", [(rrect(4, 4, 6, 6, 1), S), (rrect(14, 4, 6, 6, 1), S), (rrect(4, 14, 6, 6, 1), S), ("M14.5 14.5h2M19.5 14.5v2M14.5 18v2M18 19.5h1.5", S)], "配对二维码"),
 ("21", "chevron-left", "ChevronLeft", [("M14.5 5l-7 7 7 7", S)], "返回"),
 ("22", "chevron-right", "ChevronRight", [("M9.5 5l7 7-7 7", S)], "进入 / 展开"),
 ("23", "chevron-down", "ChevronDown", [("M5 9.5l7 7 7-7", S)], "展开（原未使用，顺手补齐）"),
 ("24", "image", "ImageIcon", [(rrect(3.5, 4.5, 17, 15, 2.5), S), (circ(9, 10, 1.6), S), ("M3.5 16.5l5-4.5 4 3.5 3-2.5 5 3.5", S)], "图片"),
 ("25", "camera", "CameraIcon", [("M4.5 7.5H7.5L9 5H15L16.5 7.5H19.5A1.5 1.5 0 0 1 21 9V18A1.5 1.5 0 0 1 19.5 19.5H4.5A1.5 1.5 0 0 1 3 18V9A1.5 1.5 0 0 1 4.5 7.5Z", S), (circ(12, 13, 3.5), S)], "相册 / 拍摄"),
 ("26", "video", "VideoIcon", [(rrect(3, 6.5, 12.5, 11, 2.5), S), ("M15.5 10.5l5-2.5v8l-5-2.5", S)], "视频附件"),
 ("27", "mic", "MicIcon", [("M9 6a3 3 0 0 1 6 0v5a3 3 0 0 1-6 0z", S), ("M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21", S)], "语音"),
 ("28", "mic-off", "MicOffIcon", [("M9 6a3 3 0 0 1 6 0v5a3 3 0 0 1-6 0z", S), ("M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21", S), ("M4 4l16 16", S)], "静音（原未使用，顺手补齐）"),
 ("29", "file", "FileIcon", [("M7 3H14L19 8V19A2 2 0 0 1 17 21H7A2 2 0 0 1 5 19V5A2 2 0 0 1 7 3Z", S), ("M14 3V8H19", S)], "文件"),
 ("30", "play", "PlayIcon", [("M8 5.5v13a1 1 0 0 0 1.5.9l10-6.5a1 1 0 0 0 0-1.7l-10-6.5A1 1 0 0 0 8 5.5z", SF)], "播放（实心）"),
 ("31", "pause", "PauseIcon", [(rrect(6.5, 5, 3.8, 14, 1), SF), (rrect(13.7, 5, 3.8, 14, 1), SF)], "暂停（实心）"),
 ("32", "smile", "SmileIcon", [(circ(12, 12, 9), S), ("M8 14c1 1.5 2.4 2.3 4 2.3s3-.8 4-2.3", S), (circ(9, 9.8, 1), F), (circ(15, 9.8, 1), F)], "表情"),
 ("33", "check", "CheckIcon", [("M5 12.5l4.5 4.5L19 7.5", S)], "已发送 / 已选中"),
 ("34", "double-check", "DoubleCheckIcon", [("M2.5 12.5L7 17l8.5-9", S), ("M11.5 14.5L14 17l7.5-9", S)], "已送达 / 已读"),
 ("35", "check-all", "CheckAllIcon", [("M3.5 6.5L5 8l3-3.2M3.5 16.5L5 18l3-3.2", S), ("M12 6.5h8.5M12 16.5h8.5", S)], "多选"),
 ("36", "heart", "HeartIcon", [("M12 20.5S3.5 15.5 3.5 9.3A4.8 4.8 0 0 1 12 6.5a4.8 4.8 0 0 1 8.5 2.8C20.5 15.5 12 20.5 12 20.5z", S)], "点赞 · 空心"),
 ("36F","heart-filled", "HeartFilled", [("M12 20.5S3.5 15.5 3.5 9.3A4.8 4.8 0 0 1 12 6.5a4.8 4.8 0 0 1 8.5 2.8C20.5 15.5 12 20.5 12 20.5z", SF)], "点赞 · 实心"),
 ("37", "thumb-up", "ThumbUpIcon", [(rrect(3.5, 10.5, 4, 10, 1.2), S), ("M7.5 11l3.2-6.5a1.8 1.8 0 0 1 3.4 1.2L13.5 9.5h5a2 2 0 0 1 2 2.4l-1.3 6.6a2.5 2.5 0 0 1-2.4 2H7.5", S)], "点赞（空间）"),
 ("38", "star", "StarIcon", [(star(), S)], "个人档"),
 ("39", "spark", "SparkIcon", [("M12 3c.6 4.8 2.6 7.2 9 9-6.4 1.8-8.4 4.2-9 9-.6-4.8-2.6-7.2-9-9 6.4-1.8 8.4-4.2 9-9z", S)], "AI 思考"),
 ("40", "home", "HomeIcon", [("M3.5 11L12 3.5 20.5 11", S), ("M5.5 9.5V19a1.5 1.5 0 0 0 1.5 1.5h10a1.5 1.5 0 0 0 1.5-1.5V9.5", S), ("M9.5 20.5v-6h5v6", S)], "个人主页"),
 ("41", "note", "NoteIcon", [(rrect(4, 3, 16, 18, 2), S), ("M8 8.5h8M8 12.5h8M8 16.5h4.5", S)], "我的说说"),
 ("42", "chart", "ChartIcon", [("M6 20.5v-7M12 20.5V4M18 20.5v-11", S)], "空间概况"),
 ("43", "walk", "WalkIcon", [(circ(14.5, 4.5, 1.8), S), ("M13.5 8.8l-1.8 5.2", S), ("M13.5 9l3.2 2.6 2.3-.8M13.2 9.3l-3.5 1.7-1.2 2.5", S), ("M11.7 14l3 2.3.8 4.7M11.7 14l-2.2 3-2.8 1.2", S)], "最近访客"),
 ("44", "eye", "EyeIcon", [("M2.5 12s3.5-6.5 9.5-6.5S21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z", S), (circ(12, 12, 2.8), S)], "最近互动"),
 ("45", "laptop", "LaptopIcon", [("M6 5h12a1.5 1.5 0 0 1 1.5 1.5V15.5h-15V6.5A1.5 1.5 0 0 1 6 5z", S), ("M2.5 19h19", S)], "电脑端 / 我"),
 # ---- 新增：重做清单里点名要补的 ----
 ("N01","at", "AtIcon", [(circ(12, 12, 3.5), S), ("M15.5 12v1.5a2.5 2.5 0 0 0 5 0V12a8.5 8.5 0 1 0-3.4 6.8", S)], "新增 · 手机「@提及」，替换文字 @"),
 ("N02","album", "AlbumIcon", [(rrect(3.5, 7.5, 13, 13, 2.5), S), ("M8 4h10.5A2.5 2.5 0 0 1 21 6.5V17", S), (circ(8.2, 12, 1.2), F), ("M3.5 18l4-3.5 3 2.5 2.4-1.7 3.6 2.9", S)], "新增 · 手机相册（与桌面 ImageIcon 区分）"),
 ("N03","settings-appearance", "SettingsAppearance", [("M12 3.5a8.5 8.5 0 1 0 0 17c1.5 0 2.1-1.1 1.6-2.2-.5-1.2.2-2.4 1.6-2.4H17a3.5 3.5 0 0 0 3.5-3.5c0-4.1-3.8-8.9-8.5-8.9z", S), (circ(7.8, 12.3, .95), F), (circ(9.6, 8, .95), F), (circ(14.6, 7.6, .95), F)], "新增 · 设置分区：外观"),
 ("N04","settings-decor", "SettingsDecor", [("M8.5 3.5L3.5 6.5l2 4 2.5-1V20.5h8V9.5l2.5 1 2-4-5-3a3.5 3.5 0 0 1-7 0z", S)], "新增 · 设置分区：装扮"),
 ("N05","settings-sticker", "SettingsSticker", [("M16 3.5H8A4.5 4.5 0 0 0 3.5 8v8A4.5 4.5 0 0 0 8 20.5h4.5L20.5 12.5V8A4.5 4.5 0 0 0 16 3.5z", S), ("M20.5 12.5h-4a2 2 0 0 0-2 2v4", S), (circ(8.6, 9.2, .95), F), (circ(13.4, 9.2, .95), F), ("M8.4 13c.8 1 1.8 1.4 3 1.4", S)], "新增 · 设置分区：表情包"),
 ("N06","settings-ai", "SettingsAi", [(rrect(6, 6, 12, 12, 2.5), S), ("M9.5 3v3M14.5 3v3M9.5 18v3M14.5 18v3M3 9.5h3M3 14.5h3M18 9.5h3M18 14.5h3", S), ("M12 9.3c.3 1.9.9 2.5 2.7 2.7-1.8.2-2.4.8-2.7 2.7-.3-1.9-.9-2.5-2.7-2.7 1.8-.2 2.4-.8 2.7-2.7z", S)], "新增 · 设置分区：AI"),
 ("N07","settings-notify", "SettingsNotify", [("M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 2h-15z", S), ("M12 3.5V5M10 21h4", S)], "新增 · 设置分区：通知"),
 ("N08","settings-sync", "SettingsSync", [("M20 11a8 8 0 0 0-14-4.5L4 8.5M4 4v4.5h4.5", S), ("M4 13a8 8 0 0 0 14 4.5l2-2M20 20v-4.5h-4.5", S)], "新增 · 设置分区：连接与更新"),
]

def vd_name(fn): return "ic_" + fn.replace("-", "_")

# ---------- SVG / VectorDrawable ----------
def svg_of(parts, sw=1.5, color="currentColor", title=None):
    out = [f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="{color}" stroke-width="{sw}" stroke-linecap="round" stroke-linejoin="round">']
    if title: out.append(f"  <title>{title}</title>")
    for d, k in parts:
        d = clean_d(d)
        if k == S:  out.append(f'  <path d="{d}"/>')
        elif k == SA: out.append(f'  <path d="{d}" opacity=".25"/>')
        elif k == F:  out.append(f'  <path d="{d}" fill="{color}" stroke="none"/>')
        elif k == SF: out.append(f'  <path d="{d}" fill="{color}"/>')
        elif k == FE: out.append(f'  <path d="{d}" fill="{color}" fill-rule="evenodd" stroke="none"/>')
    out.append("</svg>")
    return "\n".join(out) + "\n"

def vd_of(parts, sw=1.5):
    out = ['<vector xmlns:android="http://schemas.android.com/apk/res/android"',
           '    android:width="24dp" android:height="24dp"',
           '    android:viewportWidth="24" android:viewportHeight="24">']
    for d, k in parts:
        d = clean_d(d)
        a = [f'android:pathData="{d}"']
        if k in (S, SF, SA):
            a += ['android:strokeColor="#FF000000"', f'android:strokeWidth="{sw}"', 'android:strokeLineCap="round"', 'android:strokeLineJoin="round"']
        if k == SA: a += ['android:strokeAlpha="0.25"']
        if k in (F, SF, FE):
            a += ['android:fillColor="#FF000000"']
        if k == FE: a += ['android:fillType="evenOdd"']
        out.append("    <path " + " ".join(a) + "/>")
    out.append("</vector>")
    return "\n".join(out) + "\n"

def write(p, s, mode="w"):
    p = Path(p); p.parent.mkdir(parents=True, exist_ok=True)
    (p.write_bytes if mode == "wb" else p.write_text)(s) if mode == "wb" else p.write_text(s, encoding="utf-8")

