
// 生成三套「模型下载」模板：给用户照着画的参考尺寸
import { PNG } from "pngjs";
import { writeFileSync, mkdirSync } from "node:fs";

const dir = "apps/host-node/assets/deco/templates";
mkdirSync(dir, { recursive: true });

function canvas(w, h) {
  const png = new PNG({ width: w, height: h });
  for (let i = 0; i < png.data.length; i += 4) {
    png.data[i] = 0; png.data[i + 1] = 0; png.data[i + 2] = 0; png.data[i + 3] = 0;
  }
  const set = (x, y, r, g, b, a) => {
    if (x < 0 || y < 0 || x >= w || y >= h) return;
    const i = (y * w + x) * 4;
    const na = a / 255, ba = png.data[i + 3] / 255;
    const oa = na + ba * (1 - na);
    if (oa <= 0) return;
    png.data[i] = Math.round((r * na + png.data[i] * ba * (1 - na)) / oa);
    png.data[i + 1] = Math.round((g * na + png.data[i + 1] * ba * (1 - na)) / oa);
    png.data[i + 2] = Math.round((b * na + png.data[i + 2] * ba * (1 - na)) / oa);
    png.data[i + 3] = Math.round(oa * 255);
  };
  const line = (x0, y0, x1, y1, [r, g, b, a], width = 1) => {
    const dx = x1 - x0, dy = y1 - y0;
    const steps = Math.max(Math.abs(dx), Math.abs(dy)) * 2;
    for (let s = 0; s <= steps; s++) {
      const x = x0 + (dx * s) / steps, y = y0 + (dy * s) / steps;
      for (let oy = 0; oy < width; oy++) for (let ox = 0; ox < width; ox++) {
        set(Math.round(x) + ox - (width >> 1), Math.round(y) + oy - (width >> 1), r, g, b, a);
      }
    }
  };
  const circle = (cx, cy, rad, [r, g, b, a], width = 1) => {
    const steps = Math.max(64, Math.round(rad * 6));
    for (let s = 0; s < steps; s++) {
      const t = (s / steps) * Math.PI * 2;
      for (let o = 0; o < width; o++) {
        set(Math.round(cx + Math.cos(t) * (rad + o - (width >> 1))), Math.round(cy + Math.sin(t) * (rad + o - (width >> 1))), r, g, b, a);
      }
    }
  };
  const fillRect = (x0, y0, ww, hh, [r, g, b, a]) => {
    for (let y = y0; y < y0 + hh; y++) for (let x = x0; x < x0 + ww; x++) set(x, y, r, g, b, a);
  };
  return { png, set, line, circle, fillRect };
}

// 1) 头像框模板 512×512
{
  const S = 512, c = canvas(S, S);
  c.circle(S / 2, S / 2, 246, [90, 140, 255, 60], 3);   // 外径
  c.circle(S / 2, S / 2, 190, [90, 140, 255, 90], 2);   // 内圈安全区
  c.circle(S / 2, S / 2, 246, [90, 140, 255, 30], 26);  // 可画区域提示
  c.line(256, 0, 256, 40, [90, 140, 255, 120], 2);
  c.line(256, 472, 256, 511, [90, 140, 255, 120], 2);
  c.line(0, 256, 40, 256, [90, 140, 255, 120], 2);
  c.line(472, 256, 511, 256, [90, 140, 255, 120], 2);
  writeFileSync(dir + "/frame_template.png", PNG.sync.write(c.png));
}

// 2) 气泡模板 96×140（九宫格切片 42）
{
  const W = 96, H = 140, S = 42, c = canvas(W, H);
  c.fillRect(0, 0, W, H, [255, 255, 255, 255]);
  c.line(S, 0, S, H, [255, 90, 90, 160], 1);
  c.line(W - S, 0, W - S, H, [255, 90, 90, 160], 1);
  c.line(0, S, W, S, [255, 90, 90, 160], 1);
  c.line(0, H - S, W, H - S, [255, 90, 90, 160], 1);
  c.circle(S, S, S, [255, 90, 90, 70], 2);
  writeFileSync(dir + "/bubble_template.png", PNG.sync.write(c.png));
}

// 3) 挂件模板 160×160
{
  const S = 160, c = canvas(S, S);
  c.fillRect(0, 0, S, S, [255, 255, 255, 0]);
  c.circle(S / 2, S / 2, 68, [255, 120, 180, 90], 2);
  c.circle(S / 2, S / 2, 58, [255, 120, 180, 55], 1);
  c.line(S / 2, 0, S / 2, 16, [255, 120, 180, 140], 2);
  c.line(S / 2, S - 16, S / 2, S - 1, [255, 120, 180, 140], 2);
  c.line(0, S / 2, 16, S / 2, [255, 120, 180, 140], 2);
  c.line(S - 16, S / 2, S - 1, S / 2, [255, 120, 180, 140], 2);
  writeFileSync(dir + "/pendant_template.png", PNG.sync.write(c.png));
}

// 4) 聊天背景模板 1080×1920
{
  const W = 1080, H = 1920, c = canvas(W, H);
  c.fillRect(0, 0, W, H, [20, 26, 40, 255]);
  c.fillRect(60, 60, W - 120, H - 120, [255, 255, 255, 18]);
  c.line(60, 60, W - 60, 60, [120, 170, 255, 140], 2);
  c.line(60, H - 60, W - 60, H - 60, [120, 170, 255, 140], 2);
  c.line(60, 60, 60, H - 60, [120, 170, 255, 140], 2);
  c.line(W - 60, 60, W - 60, H - 60, [120, 170, 255, 140], 2);
  writeFileSync(dir + "/background_template.png", PNG.sync.write(c.png));
}

console.log("模板已生成 →", dir);
