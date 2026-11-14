// 从 napcat 那套桥里搬过来的语言逻辑：气泡拆分 + 本地生成语音/图片。
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

/**
 * 分段规则（照搬 napcat 的 naturalBubbleParts，砍掉群聊相关部分）：
 * - ||| 是强制的气泡分界
 * - 每个换行也是一个气泡（除非这段是代码/列表/链接）
 * - 受保护的内容（代码块、标题、列表、URL）不拆
 * - 超过上限时，最后一段合并
 */
export function naturalBubbleParts(value, { maxBubbles = 0, automaticBreaks = true } = {}) {
  const text = String(value ?? '').trim();
  if (!text) return [];
  const requested = Number(maxBubbles);
  const cap = Number.isFinite(requested) && requested > 0 ? Math.min(12, Math.round(requested)) : Infinity;

  let parts = text.split(/\|\|\|/).map((s) => s.trim()).filter(Boolean);
  parts = parts.flatMap((part) => {
    const protectedPart =
      /```|^\s*(?:#{1,6}\s|[-*•]\s|\d+[.)、]\s?)/m.test(part) || /https?:\/\//.test(part);
    return protectedPart ? [part] : part.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
  });

  const structured = /```|^\s*(?:#{1,6}\s|[-*•]\s|\d+[.)、]\s?)/m.test(text) || /https?:\/\//i.test(text);
  if (automaticBreaks && parts.length === 1 && cap > 1 && !structured && text.length <= 500) {
    const lines = text.split(/\n+/).map((s) => s.trim()).filter(Boolean);
    if (lines.length > 1 && lines.every((s) => s.length <= 140)) parts = lines;
  }
  if (parts.length <= cap) return parts;
  return [...parts.slice(0, cap - 1), parts.slice(cap - 1).join('\n')];
}

/** 把 #、*、反引号这类 markdown 去掉，保留换行。 */
export function stripMarkdown(raw) {
  let text = String(raw ?? '').trim();
  text = text.replace(/```[\s\S]*?```/g, ' ');
  text = text.replace(/^\s*#{1,6}\s*/gm, '');
  text = text.replace(/\*\*|__|\*/g, '');
  text = text.replace(/^\s*[-+*]\s+/gm, '');
  text = text.replace(/^\s*\d+[.)]\s+/gm, '');
  text = text.replace(/`/g, '');
  return text.trim();
}

function runPowerShell(script, timeoutMs = 60000) {
  return new Promise((resolve, reject) => {
    const child = spawn('powershell', ['-NoProfile', '-NonInteractive', '-Command', script], {
      windowsHide: true,
    });
    let err = '';
    const timer = setTimeout(() => child.kill(), timeoutMs);
    child.stderr.on('data', (d) => (err += d.toString()));
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0) resolve();
      else reject(new Error(err.trim() || 'powershell 退出码 ' + code));
    });
  });
}

const PS_ESCAPE = (value) => String(value).replace(/'/g, "''");

/** 用 Windows 自带语音合成，生成 wav。返回是否成功。 */
export async function synthesizeVoice(text, outPath, { voice = '', rate = 0 } = {}) {
  if (!existsSync(dirname(outPath))) mkdirSync(dirname(outPath), { recursive: true });
  const pickVoice = voice ? "'" + PS_ESCAPE(voice) + "'" : '""';
  const script = [
    'Add-Type -AssemblyName System.Speech',
    '$s = New-Object System.Speech.Synthesis.SpeechSynthesizer',
    '$name = ' + pickVoice,
    'if ($name) { try { $s.SelectVoice($name) } catch {} }',
    '$s.Rate = ' + Number(rate || 0),
    "$s.SetOutputToWaveFile('" + PS_ESCAPE(outPath) + "')",
    "$s.Speak('" + PS_ESCAPE(text) + "')",
    '$s.Dispose()',
  ].join('; ');
  try {
    await runPowerShell(script, 90000);
    return existsSync(outPath);
  } catch (error) {
    return false;
  }
}

/** 画一张文字卡片图（800x600，渐变底 + 居中文字）。 */
export async function renderCard(text, outPath, { title = '' } = {}) {
  if (!existsSync(dirname(outPath))) mkdirSync(dirname(outPath), { recursive: true });
  const script = [
    'Add-Type -AssemblyName System.Drawing',
    '$bmp = New-Object System.Drawing.Bitmap 800,600',
    '$g = [System.Drawing.Graphics]::FromImage($bmp)',
    '$g.SmoothingMode = "AntiAlias"',
    '$g.TextRenderingHint = "AntiAlias"',
    '$rect = New-Object System.Drawing.Rectangle 0,0,800,600',
    '$brush = New-Object System.Drawing.Drawing2D.LinearGradientBrush $rect, ([System.Drawing.Color]::FromArgb(251,114,153)), ([System.Drawing.Color]::FromArgb(0,161,214)), 45',
    '$g.FillRectangle($brush, $rect)',
    "$font = New-Object System.Drawing.Font('Microsoft YaHei', 28, [System.Drawing.FontStyle]::Bold)",
    "$small = New-Object System.Drawing.Font('Microsoft YaHei', 16)",
    '$fmt = New-Object System.Drawing.StringFormat',
    '$fmt.Alignment = "Center"; $fmt.LineAlignment = "Center"',
    '$white = [System.Drawing.Brushes]::White',
    "$g.DrawString('" + PS_ESCAPE(text) + "', $font, $white, (New-Object System.Drawing.RectangleF 60,180,680,240), $fmt)",
    "$g.DrawString('" + PS_ESCAPE(title) + "', $small, $white, (New-Object System.Drawing.RectangleF 60,510,680,40), $fmt)",
    "$bmp.Save('" + PS_ESCAPE(outPath) + "', [System.Drawing.Imaging.ImageFormat]::Png)",
    '$g.Dispose(); $bmp.Dispose()',
  ].join('; ');
  try {
    await runPowerShell(script, 60000);
    return existsSync(outPath);
  } catch (error) {
    return false;
  }
}

/** 从 AI 的回复里摘出 [说:…] / [图:…] 这种指令。 */
export function extractDirectives(raw) {
  const text = String(raw ?? '');
  const voice = [];
  const image = [];
  const cleaned = text
    .replace(/\[(?:说|语音)[:：]\s*([^\]]+)\]/g, (_all, inner) => {
      voice.push(inner.trim());
      return '';
    })
    .replace(/\[(?:图|画)[:：]\s*([^\]]+)\]/g, (_all, inner) => {
      image.push(inner.trim());
      return '';
    })
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n');
  return { text: cleaned.trim(), voice, image };
}
