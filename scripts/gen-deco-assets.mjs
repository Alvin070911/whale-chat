
/**
 * 装扮资源生产：程序化生成头像框 / 九宫格气泡（.9.png + _web.png）/ 挂件，
 * 并输出 catalog.json 给 host 用。
 *
 * 只依赖 pngjs（仓库已装），不引入任何图形库。
 * 运行： node scripts/gen-deco-assets.mjs
 */
import { PNG } from "pngjs";
import { deflateSync } from "node:zlib";
import { mkdirSync, writeFileSync, existsSync, rmSync } from "node:fs";
import path from "node:path";

const ROOT = path.resolve(process.cwd(), "apps/host-node/assets/deco");
const SCALE = 3; // 3x 资源

// ---------------- 画布 ----------------

class Cv {
  constructor(w, h) {
    this.w = w;
    this.h = h;
    this.d = new Float32Array(w * h * 4);
  }
  blend(x, y, r, g, b, a) {
    if (a <= 0 || x < 0 || y < 0 || x >= this.w || y >= this.h) return;
    const i = (y * this.w + x) * 4;
    const d = this.d;
    const da = d[i + 3];
    const oa = a + da * (1 - a);
    if (oa <= 0) return;
    d[i] = (r * a + d[i] * da * (1 - a)) / oa;
    d[i + 1] = (g * a + d[i + 1] * da * (1 - a)) / oa;
    d[i + 2] = (b * a + d[i + 2] * da * (1 - a)) / oa;
    d[i + 3] = oa;
  }
  toRGBA() {
    const out = Buffer.alloc(this.w * this.h * 4);
    for (let i = 0; i < this.w * this.h; i++) {
      out[i * 4] = Math.round(Math.min(1, Math.max(0, this.d[i * 4])) * 255);
      out[i * 4 + 1] = Math.round(Math.min(1, Math.max(0, this.d[i * 4 + 1])) * 255);
      out[i * 4 + 2] = Math.round(Math.min(1, Math.max(0, this.d[i * 4 + 2])) * 255);
      out[i * 4 + 3] = Math.round(Math.min(1, Math.max(0, this.d[i * 4 + 3])) * 255);
    }
    return out;
  }
}

const rgb = (hex) => {
  const v = hex.replace("#", "");
  return [
    parseInt(v.slice(0, 2), 16) / 255,
    parseInt(v.slice(2, 4), 16) / 255,
    parseInt(v.slice(4, 6), 16) / 255,
  ];
};

/** 用有符号距离场画：d<0 在内部，边缘 1px 解析抗锯齿。 */
function paint(cv, sdf, colorFn) {
  for (let y = 0; y < cv.h; y++) {
    for (let x = 0; x < cv.w; x++) {
      const d = sdf(x + 0.5, y + 0.5);
      const cov = Math.min(1, Math.max(0, 0.5 - d));
      if (cov <= 0) continue;
      const c = colorFn(x + 0.5, y + 0.5);
      if (!c) continue;
      cv.blend(x, y, c[0], c[1], c[2], c[3] * cov);
    }
  }
}

const sdCircle = (cx, cy, r) => (x, y) => Math.hypot(x - cx, y - cy) - r;

function sdRoundRect(cx, cy, hw, hh, r) {
  return (x, y) => {
    const qx = Math.abs(x - cx) - hw + r;
    const qy = Math.abs(y - cy) - hh + r;
    return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
  };
}

function sdSegment(ax, ay, bx, by, width) {
  const dx = bx - ax, dy = by - ay;
  const len2 = dx * dx + dy * dy || 1;
  return (x, y) => {
    let t = ((x - ax) * dx + (y - ay) * dy) / len2;
    t = Math.max(0, Math.min(1, t));
    return Math.hypot(x - (ax + dx * t), y - (ay + dy * t)) - width / 2;
  };
}

/** 凸多边形 SDF（自动判绕向）。 */
function sdPoly(points) {
  let area = 0;
  for (let i = 0; i < points.length; i++) {
    const [ax, ay] = points[i];
    const [bx, by] = points[(i + 1) % points.length];
    area += ax * by - bx * ay;
  }
  const sign = area >= 0 ? 1 : -1;
  return (x, y) => {
    let d = -Infinity;
    for (let i = 0; i < points.length; i++) {
      const [ax, ay] = points[i];
      const [bx, by] = points[(i + 1) % points.length];
      const ex = bx - ax, ey = by - ay;
      const len = Math.hypot(ex, ey) || 1;
      const nx = (ey / len) * sign, ny = (-ex / len) * sign;
      d = Math.max(d, (x - ax) * nx + (y - ay) * ny);
    }
    return d;
  };
}

const solid = (color) => {
  const [r, g, b] = rgb(color);
  return () => [r, g, b, 1];
};
const solidA = (color, a) => {
  const [r, g, b] = rgb(color);
  return () => [r, g, b, a];
};
const ring = (cv, cx, cy, radius, width, color, alpha = 1) => {
  const [r, g, b] = rgb(color);
  paint(cv, sdCircle(cx, cy, radius), (x, y) => {
    const d = Math.abs(Math.hypot(x - cx, y - cy) - radius) - width / 2;
    const cov = Math.min(1, Math.max(0, 0.5 - d));
    return [r, g, b, alpha * cov];
  });
};
/** 径向光晕，additive 风格。 */
function glow(cv, cx, cy, r0, r1, color, alpha = 1, power = 2) {
  const [cr, cg, cb] = rgb(color);
  for (let y = 0; y < cv.h; y++) {
    for (let x = 0; x < cv.w; x++) {
      const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
      if (d > r1) continue;
      const t = d <= r0 ? 1 : 1 - (d - r0) / (r1 - r0);
      const a = Math.pow(t, power) * alpha;
      if (a <= 0.002) continue;
      cv.blend(x, y, cr, cg, cb, a);
    }
  }
}

// ---------------- PNG 编码 ----------------

let crcTable = null;
function crc32(buf) {
  if (!crcTable) {
    crcTable = new Int32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      crcTable[n] = c;
    }
  }
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const t = Buffer.from(type, "ascii");
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([t, data])), 0);
  return Buffer.concat([len, t, data, crc]);
}

const SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function ihdr(w, h) {
  const b = Buffer.alloc(13);
  b.writeUInt32BE(w, 0);
  b.writeUInt32BE(h, 4);
  b[8] = 8; // bit depth
  b[9] = 6; // RGBA
  return chunk("IHDR", b);
}

function rawScanlines(rgba, w, h, prev) {
  const stride = w * 4;
  const out = Buffer.alloc((stride + 1) * h);
  for (let y = 0; y < h; y++) {
    out[y * (stride + 1)] = 0; // filter: none
    rgba.copy(out, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  return out;
}

function encodePng(rgba, w, h, extraChunks = []) {
  const body = Buffer.concat([
    SIG,
    ihdr(w, h),
    ...extraChunks,
    chunk("IDAT", deflateSync(rawScanlines(rgba, w, h), { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
  return body;
}

/** APNG：每帧都是完整帧（不依赖 dispose/blend），便于自研解码器。 */
function encodeApng(frames, w, h, delayMs) {
  const parts = [SIG, ihdr(w, h)];
  const actl = Buffer.alloc(8);
  actl.writeUInt32BE(frames.length, 0);
  actl.writeUInt32BE(0, 4);
  parts.push(chunk("acTL", actl));
  let seq = 0;
  for (let i = 0; i < frames.length; i++) {
    const fctl = Buffer.alloc(26);
    fctl.writeUInt32BE(seq++, 0);
    fctl.writeUInt32BE(w, 4);
    fctl.writeUInt32BE(h, 8);
    fctl.writeUInt32BE(0, 12);
    fctl.writeUInt32BE(0, 16);
    fctl.writeUInt16BE(delayMs, 20);
    fctl.writeUInt16BE(1000, 22);
    fctl[24] = 0; // dispose: none
    fctl[25] = 0; // blend: source
    parts.push(chunk("fcTL", fctl));
    const data = deflateSync(rawScanlines(frames[i], w, h), { level: 9 });
    if (i === 0) {
      parts.push(chunk("IDAT", data));
    } else {
      const s = Buffer.alloc(4);
      s.writeUInt32BE(seq++, 0);
      parts.push(chunk("fdAT", Buffer.concat([s, data])));
    }
  }
  parts.push(chunk("IEND", Buffer.alloc(0)));
  return Buffer.concat(parts);
}

/** 把内容图包成 .9.png：四周 1px 黑线 + npTc chunk。 */
function toNinePatch(content, w, h, slice) {
  const W = w + 2, H = h + 2;
  const padded = Buffer.alloc(W * H * 4);
  for (let y = 0; y < h; y++) {
    content.copy(padded, ((y + 1) * W + 1) * 4, y * w * 4, (y + 1) * w * 4);
  }
  const px = (x, y, r, g, b, a) => {
    const i = (y * W + x) * 4;
    padded[i] = r; padded[i + 1] = g; padded[i + 2] = b; padded[i + 3] = a;
  };
  // 上/下边线：只覆盖横向可拉伸区
  for (let x = slice; x < W - slice; x++) {
    px(x, 0, 0, 0, 0, 255);
    px(x, H - 1, 0, 0, 0, 255);
  }
  // 左/右边线：只覆盖纵向可拉伸区
  for (let y = slice; y < H - slice; y++) {
    px(0, y, 0, 0, 0, 255);
    px(W - 1, y, 0, 0, 0, 255);
  }
  // npTc
  const np = Buffer.alloc(4 + 4 + 2 * 4 + 2 * 4);
  np[0] = 1; np[1] = 2; np[2] = 2; np[3] = 0;
  np[4] = 0; np[5] = 0; np[6] = 0; np[7] = 0; // padding 交给协议
  np.writeInt32BE(slice, 8);
  np.writeInt32BE(W - slice, 12);
  np.writeInt32BE(slice, 16);
  np.writeInt32BE(H - slice, 20);
  return { buf: encodePng(padded, W, H, [chunk("npTc", np)]), width: W, height: H };
}

// ---------------- 头像框 ----------------
// 画布 = 48dp * outer_ratio * 3x；头像按 inner_safe_ratio 缩进，环形装饰落在头像外沿。

function glowRing(cv, cx, cy, rIn, rOut, color, alpha = 1, power = 2) {
  const [cr, cg, cb] = rgb(color);
  for (let y = 0; y < cv.h; y++) {
    for (let x = 0; x < cv.w; x++) {
      const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
      if (d < rIn || d > rOut) continue;
      const t = 1 - (d - rIn) / (rOut - rIn);
      const a = Math.pow(t, power) * alpha;
      if (a <= 0.003) continue;
      cv.blend(x, y, cr, cg, cb, a);
    }
  }
}

function frameHalo() {
  const S = 204, c = S / 2;
  const behind = new Cv(S, S);
  glowRing(behind, c, c, 74, 101, "#61E8FF", 0.62, 1.5);
  ring(behind, c, c, 88, 6, "#8CF2FF", 0.85);
  ring(behind, c, c, 96, 2, "#D6FBFF", 0.5);
  // front 走 12 帧追光：一圈星点依次变亮，读起来是「在转」但不真的旋转
  const COUNT = 12;
  const frontFrames = [];
  for (let k = 0; k < COUNT; k++) {
    const front = new Cv(S, S);
    ring(front, c, c, 99, 2.5, "#B9F8FF", 0.95);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 - Math.PI / 2;
      const phase = (k / COUNT - i / 8 + 1) % 1;
      const wave = Math.cos(phase * Math.PI * 2);
      const bright = 0.28 + 0.72 * Math.max(0, wave) * Math.max(0, wave);
      paint(
        front,
        sdCircle(c + Math.cos(a) * 99, c + Math.sin(a) * 99, 3 + 2.2 * bright),
        solidA("#F0FFFF", bright),
      );
    }
    frontFrames.push(front);
  }
  return { behind, front: frontFrames[0], frontFrames, outer: 1.4, innerSafe: 0.78, mask: "circle" };
}

function frameCat() {
  const S = 216, c = S / 2;
  const front = new Cv(S, S);
  ring(front, c, c, 101, 4.5, "#FFB6D8", 0.95);
  const ear = (cx, lean) => {
    paint(front, sdPoly([[cx - 25, 62], [cx + 25, 62], [cx + lean, 8]]), solid("#FF8FC2"));
    paint(front, sdPoly([[cx - 13, 60], [cx + 13, 60], [cx + lean * 0.55, 24]]), solid("#FFDCEB"));
  };
  ear(c - 60, -10);
  ear(c + 60, 10);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.2;
    paint(front, sdCircle(c + Math.cos(a) * 101, c + Math.sin(a) * 101, 3), solidA("#FFEAF4", 0.9));
  }
  return { behind: null, front, outer: 1.5, innerSafe: 0.8, mask: "rounded" };
}

function frameFlame() {
  const S = 230, c = S / 2;
  const behind = new Cv(S, S);
  glowRing(behind, c, c, 82, 114, "#FF7A2F", 0.6, 1.4);
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    const r = 100 + (i % 3) * 5;
    paint(behind, sdCircle(c + Math.cos(a) * r, c + Math.sin(a) * r, 11), solidA("#FF6A2B", 0.42));
  }
  ring(behind, c, c, 96, 7, "#FFAE5C", 0.9);
  const front = new Cv(S, S);
  ring(front, c, c, 106, 3, "#FFD9A0", 0.95);
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2 + 0.4;
    paint(front, sdCircle(c + Math.cos(a) * 106, c + Math.sin(a) * 106, 5), solidA("#FFF3D6", 1));
  }
  return { behind, front, outer: 1.6, innerSafe: 0.76, mask: "circle" };
}

// ---------------- 挂件 ----------------

function pendantStar(scale = 1) {
  const S = 72;
  const c = S / 2;
  const cv = new Cv(S, S);
  glow(cv, c, c, 12 * scale, 34 * scale, "#FFE28A", 0.7 * (0.75 + 0.25 * scale), 2);
  const pts = [];
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2 - Math.PI / 2;
    const r = (i % 2 === 0 ? 28 : 12) * scale;
    pts.push([c + Math.cos(a) * r, c + Math.sin(a) * r]);
  }
  // 星形是非凸的，这里用极坐标覆盖判断
  const sdf = (x, y) => {
    const a = Math.atan2(y - c, x - c);
    const r = Math.hypot(x - c, y - c);
    const k = ((a + Math.PI / 2) / (Math.PI / 5)) % 2;
    const t = Math.abs(k - 1);
    const edge = (12 + (28 - 12) * t) * scale;
    return r - edge;
  };
  paint(cv, sdf, (x, y) => [1, 0.88, 0.44, 1]);
  return cv;
}

function pendantStarFrames() {
  const COUNT = 10;
  const frames = [];
  for (let k = 0; k < COUNT; k++) {
    const t = k / COUNT;
    frames.push(pendantStar(0.9 + 0.18 * (0.5 + 0.5 * Math.cos(t * Math.PI * 2))));
  }
  return frames;
}

function pendantHeart() {
  const S = 72;
  const c = S / 2;
  const cv = new Cv(S, S);
  glow(cv, c, c, 10, 32, "#FF7FA8", 0.6, 2);
  const sdf = (x, y) => {
    const px = (x - c) / 22;
    const py = -(y - c) / 22;
    const a = px * px + py * py - 1;
    return (a * a * a - px * px * py * py * py) * 22 * 0.5;
  };
  paint(cv, sdf, () => [1, 0.36, 0.52, 1]);
  return cv;
}

function pendantSparkle() {
  const S = 72;
  const c = S / 2;
  const cv = new Cv(S, S);
  glow(cv, c, c, 8, 30, "#B9F3FF", 0.65, 2);
  paint(cv, sdSegment(c, 6, c, S - 6, 7), solid("#E9FCFF"));
  paint(cv, sdSegment(6, c, S - 6, c, 7), solid("#E9FCFF"));
  paint(cv, sdCircle(c, c, 7), solid("#FFFFFF"));
  return cv;
}

// ---------------- 九宫格气泡 ----------------
// 硬约束：圆角与角装饰必须完全落在 slice×slice 的四角区内，否则拉伸即变形。
// 画布 96×120（32×40dp @3x）：slice 39px = 13dp，圆角 25px，顶部 14px 留给耳朵/叶子/星点。

const BUB_W = 96, BUB_H = 140, SLICE = 42, BW_DP = 14, RADIUS = 28;

function bubbleImage(theme, outgoing) {
  const cv = new Cv(BUB_W, BUB_H);
  const fill = outgoing ? theme.outFill : theme.inFill;
  const border = outgoing ? theme.outBorder : theme.inBorder;
  const top = theme.bodyTop;
  const cy = (top + BUB_H - 1) / 2;
  const hh = (BUB_H - top) / 2 - 0.5;
  const body = sdRoundRect(BUB_W / 2, cy, BUB_W / 2 - 1, hh, RADIUS);
  const inner = sdRoundRect(BUB_W / 2, cy, BUB_W / 2 - 3, hh - 2, RADIUS - 2);
  paint(cv, body, solid(fill));
  // 描边：外形状内部、内形状外部
  paint(cv, body, (x, y) => {
    const di = inner(x, y);
    if (di <= 0) return null;
    return [...rgb(border), Math.min(1, Math.max(0, 1 - di))];
  });

  const deco = theme.deco;
  if (deco === "ears") {
    // 猫耳：与气泡同材质（填充色）+ 描边，底边压在气泡顶边上，全部落在左右角区内
    for (const sign of [-1, 1]) {
      const bx = sign < 0 ? 20 : BUB_W - 20;
      const lean = sign * 6;
      const tri = [[bx - 16, top + 2], [bx + 16, top + 2], [bx + lean, 0.5]];
      const triInner = [[bx - 12, top + 1], [bx + 12, top + 1], [bx + lean * 0.72, 3.5]];
      paint(cv, sdPoly(tri), solid(border));
      paint(cv, sdPoly(triInner), solid(fill));
    }
  } else if (deco === "leaf") {
    paint(cv, sdPoly([[8, top + 22], [30, top + 2], [24, top + 26]]), solidA(border, 0.9));
    paint(cv, sdSegment(12, top + 20, 26, top + 6, 1.6), solidA(fill, 0.85));
    paint(cv, sdPoly([[BUB_W - 8, top + 22], [BUB_W - 30, top + 2], [BUB_W - 24, top + 26]]), solidA(border, 0.45));
  } else if (deco === "star") {
    const sparkle = (sx, sy, r, a) => {
      paint(cv, sdSegment(sx - r, sy, sx + r, sy, 2.2), solidA(border, a));
      paint(cv, sdSegment(sx, sy - r, sx, sy + r, 2.2), solidA(border, a));
    };
    sparkle(18, top + 16, 6, 0.95);
    sparkle(BUB_W - 18, top + 20, 4, 0.7);
    sparkle(16, BUB_H - 22, 3.5, 0.45);
    sparkle(BUB_W - 15, BUB_H - 18, 3, 0.35);
  }
  // 顶部内高光：只画在左右角区内，避免被横向拉伸
  paint(cv, sdSegment(9, top + 6, 22, top + 6, 2), solidA("#FFFFFF", outgoing ? 0.16 : 0.7));
  paint(cv, sdSegment(BUB_W - 22, top + 6, BUB_W - 9, top + 6, 2), solidA("#FFFFFF", outgoing ? 0.16 : 0.7));
  return cv;
}

const BUBBLE_THEMES = [
  {
    id: "bubble_cloud", name: "云白", deco: "none", bodyTop: 0,
    inFill: "#FFFFFF", inBorder: "#DDE4EF", outFill: "#2E6BE6", outBorder: "#2050B8",
    inText: "#1B2430", outText: "#FFFFFF",
  },
  {
    id: "bubble_mint", name: "薄荷", deco: "leaf", bodyTop: 14,
    inFill: "#F0FBF6", inBorder: "#8FD6BB", outFill: "#12A06E", outBorder: "#0A7C54",
    inText: "#12352A", outText: "#FFFFFF",
  },
  {
    id: "bubble_cat", name: "猫耳", deco: "ears", bodyTop: 14,
    inFill: "#FFF4FA", inBorder: "#F0B4D4", outFill: "#EE5E90", outBorder: "#C93F71",
    inText: "#3A1526", outText: "#FFFFFF",
  },
  {
    id: "bubble_stardust", name: "星尘（动图）", deco: "star", bodyTop: 14, animated: true,
    inFill: "#141A2B", inBorder: "#4E6BB8", outFill: "#1E2B4D", outBorder: "#5A7BC8",
    inText: "#EAF0FF", outText: "#FFFFFF",
  },
  {
    id: "bubble_night", name: "夜航", deco: "star", bodyTop: 14,
    inFill: "#1B2130", inBorder: "#3A4658", outFill: "#2A3A57", outBorder: "#4C6690",
    inText: "#E8EEF9", outText: "#E8EEF9",
  },
];


/** 动图气泡的流光叠层：12 帧，竖向均匀的亮带从左扫到右。 */
function shimmerFrames(count = 12) {
  const S = 96;
  const frames = [];
  for (let k = 0; k < count; k++) {
    const cv = new Cv(S, S);
    const phase = k / count;
    for (let x = 0; x < S; x++) {
      const t = Math.abs(((x / S - phase + 1) % 1) - 0.5) * 2; // 0 = 带中心
      const band = Math.pow(Math.max(0, 1 - t / 0.28), 2);
      if (band <= 0.01) continue;
      for (let y = 0; y < S; y++) {
        cv.blend(x, y, 0.75, 0.92, 1, band * 0.55);
      }
    }
    frames.push(cv);
  }
  return frames;
}


/** 角饰：贴在默认气泡的左右上角，不参与气泡几何。 */
function ornament(kind, side) {
  const W = 34, H = 22;
  const cv = new Cv(W, H);
  if (kind === "ears") {
    // side=left 时耳尖朝左上，right 时镜像
    const x0 = side === "left" ? 6 : W - 6;
    const dir = side === "left" ? 1 : -1;
    paint(cv, sdPoly([[x0, H], [x0 + 16 * dir, H], [x0 + 6 * dir, 1]]), solid("#F0B4D4"));
    paint(cv, sdPoly([[x0 + 3 * dir, H - 2], [x0 + 12 * dir, H - 2], [x0 + 6 * dir, 5]]), solid("#FFE7F3"));
  } else if (kind === "leaf") {
    const x0 = side === "left" ? 2 : W - 20;
    paint(cv, sdPoly([[x0, H - 2], [x0 + 18, 2], [x0 + 16, H - 6]]), solid("#A9DFC8"));
  } else if (kind === "star") {
    const x0 = side === "left" ? 8 : W - 12;
    paint(cv, sdSegment(x0 - 6, 8, x0 + 6, 8, 2.4), solidA("#8FA8E8", 0.95));
    paint(cv, sdSegment(x0, 2, x0, 14, 2.4), solidA("#8FA8E8", 0.95));
  }
  return cv;
}

// ---------------- 输出 ----------------

function write(name, buf) {
  writeFileSync(path.join(ROOT, name), buf);
  return buf;
}

function pngOf(cv) {
  return encodePng(cv.toRGBA(), cv.w, cv.h);
}

function main() {
  if (existsSync(ROOT)) rmSync(ROOT, { recursive: true, force: true });
  mkdirSync(ROOT, { recursive: true });

  const catalog = {
    version: 2,
    base_avatar: 48,
    unit: "dp",
    frames: [],
    bubbles: [],
    pendants: [],
    backgrounds: [],
  };

  // ---- 头像框 ----
  const frames = [
    ["frame_halo", "光环", frameHalo, "behind_glow"],
    ["frame_cat", "猫耳", frameCat, "front_ears"],
    ["frame_flame", "火焰", frameFlame, "behind_flame"],
  ];
  for (const [id, name, build] of frames) {
    const f = build();
    const layers = [];
    let idx = 1;
    if (f.behind) {
      const file = id + "_b_" + idx + ".png";
      write(file, pngOf(f.behind));
      layers.push({
        role: "behind", z: -1,
        media: { type: "static", url: "bundled://deco/" + file },
        decoded_bytes_estimate: f.behind.w * f.behind.h * 4,
      });
    }
    const file = id + "_f_" + idx + ".png";
    write(file, pngOf(f.front));
    if (f.frontFrames && f.frontFrames.length > 1) {
      // 动图：首帧单独存一份（客户端先用它，动图加载好再换，避免闪白）
      const f0 = id + "_f_" + idx + "_f0.png";
      const anim = id + "_f_" + idx + "_anim.png";
      write(f0, pngOf(f.frontFrames[0]));
      const apng = encodeApng(
        f.frontFrames.map((item) => item.toRGBA()),
        f.front.w,
        f.front.h,
        1000 / 6,
      );
      write(anim, apng);
      layers.push({
        role: "front", z: 1,
        media: {
          type: "apng",
          url: "bundled://deco/" + anim,
          first_frame_url: "bundled://deco/" + f0,
          fallback_static_url: "bundled://deco/" + file,
        },
        decoded_bytes_estimate: f.front.w * f.front.h * 4,
      });
    } else {
      layers.push({
        role: "front", z: 1,
        media: { type: "static", url: "bundled://deco/" + file },
        decoded_bytes_estimate: f.front.w * f.front.h * 4,
      });
    }
    catalog.frames.push({
      id, name,
      doc: {
        id, outer_ratio: f.outer, inner_safe_ratio: f.innerSafe,
        mask_shape: f.mask ?? "circle", layers,
        floating: { enabled: true, amplitude_dp: 3, duration_ms: 3000 },
      },
    });
  }

  // ---- 挂件 ----
  const pendants = [
    ["pendant_star", "星星", pendantStar, pendantStarFrames, "bubble_top_right@outer", { x: -8, y: -10 }],
    ["pendant_heart", "爱心", pendantHeart, null, "bubble_top_left@outer", { x: -8, y: -10 }],
    ["pendant_sparkle", "闪光", pendantSparkle, null, "bubble_bottom_right@outer", { x: -6, y: -8 }],
  ];
  for (const [id, name, build, framesOf, anchor, offset] of pendants) {
    const cv = build();
    const file = id + ".png";
    write(file, pngOf(cv));
    let media = { type: "static", url: "bundled://deco/" + file };
    if (framesOf) {
      const frames = framesOf();
      const f0 = id + "_f0.png";
      const anim = id + "_anim.png";
      write(f0, pngOf(frames[0]));
      write(anim, encodeApng(frames.map((item) => item.toRGBA()), frames[0].w, frames[0].h, 1000 / 6));
      media = {
        type: "apng",
        url: "bundled://deco/" + anim,
        first_frame_url: "bundled://deco/" + f0,
        fallback_static_url: "bundled://deco/" + file,
      };
    }
    catalog.pendants.push({
      id, name,
      doc: {
        id, anchor, offset, size_dp: 24,
        media,
        motion: { type: "float", amplitude_dp: 5, duration_ms: 3000 },
      },
    });
  }

  // ---- 气泡 ----
  for (const theme of BUBBLE_THEMES) {
    const out = {};
    for (const dir of ["in", "out"]) {
      const cv = bubbleImage(theme, dir === "out");
      const content = cv.toRGBA();
      const webFile = "b_" + dir + "_" + theme.id.replace("bubble_", "") + "_web.png";
      const apkFile = "b_" + dir + "_" + theme.id.replace("bubble_", "") + ".9.png";
      const web = encodePng(content, BUB_W, BUB_H);
      write(webFile, web);
      const np = toNinePatch(content, BUB_W, BUB_H, SLICE);
      write(apkFile, np.buf);
      out[dir] = {
        bg_url_android: "bundled://deco/" + apkFile,
        bg_url_web: "bundled://deco/" + webFile,
        slice: SLICE,
        border_width_dp: BW_DP,
        padding: { top: theme.bodyTop > 0 ? 19 : 15, right: 17, bottom: 17, left: 17 },
        text_color: { light: dir === "out" ? theme.outText : theme.inText, dark: dir === "out" ? theme.outText : theme.inText },
      };
    }
    const extra = {
      // 新渲染方式：在默认气泡（圆角/内边距都一样）上换色，而不是重画一张九宫格
      skin: {
        incoming: { fill: theme.inFill, border: theme.inBorder },
        outgoing: { fill: theme.outFill, border: theme.outBorder },
        ornament: theme.deco === "ears" ? "ears" : theme.deco === "leaf" ? "leaf" : theme.deco === "star" ? "star" : null,
      },
    };
    // 角饰图片左右各一张
    if (extra.skin.ornament) {
      for (const side of ["left", "right"]) {
        const f = "orn_" + extra.skin.ornament + "_" + side + ".png";
        write(f, pngOf(ornament(extra.skin.ornament, side)));
      }
      extra.skin.ornament_urls = {
        left: "bundled://deco/orn_" + extra.skin.ornament + "_left.png",
        right: "bundled://deco/orn_" + extra.skin.ornament + "_right.png",
      };
    }
    if (theme.animated) {
      // 动图流光：竖带横向扫过，九宫格拉伸不会破
      const frames = shimmerFrames();
      const f0 = "b_anim_" + theme.id + "_f0.png";
      const anim = "b_anim_" + theme.id + ".png";
      write(f0, pngOf(frames[0]));
      write(anim, encodeApng(frames.map((item) => item.toRGBA()), frames[0].w, frames[0].h, 1000 / 10));
      extra.animated = {
        type: "apng",
        url: "bundled://deco/" + anim,
        first_frame_url: "bundled://deco/" + f0,
        opacity: 0.55,
      };
    }
    catalog.bubbles.push({
      id: theme.id, name: theme.name,
      animated: !!theme.animated,
      doc: {
        id: theme.id,
        incoming: out.in,
        outgoing: out.out,
        text_color: { light: theme.inText, dark: theme.inText },
        bubble_max_width_ratio: 0.62,
        gradient_policy: "none",
        ...extra,
      },
    });
  }

  // ---- 背景（程序化，不需要位图） ----
  catalog.backgrounds = [
    { id: "bg_none", name: "无", colors: [] },
    { id: "bg_aurora", name: "极光", colors: ["#3FD2C7", "#7C5CFF", "#22D3EE"] },
    { id: "bg_sunset", name: "落日", colors: ["#FFB86B", "#FF6B9D", "#8B5CF6"] },
    { id: "bg_forest", name: "森林", colors: ["#34D399", "#0EA5A5", "#1E3A34"] },
  ];

  writeFileSync(path.join(ROOT, "catalog.json"), JSON.stringify(catalog, null, 2), "utf8");
  const count = catalog.frames.length + catalog.bubbles.length * 2 * 2 + catalog.pendants.length;
  console.log("装饰资源已生成 → " + ROOT);
  console.log("  头像框 " + catalog.frames.length + "  气泡 " + catalog.bubbles.length + "（每套 4 个文件）  挂件 " + catalog.pendants.length);
}

main();