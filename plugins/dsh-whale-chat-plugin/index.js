/**
 * 鲸聊 DSH 插件
 *
 * 和 QQ 那套（dsh-im-bridge）一个思路：插件跑在 DSH 里，直接调 sessionController，
 * 所以 AI 手里有全套工具（画图、语音、浏览、文件…），而不是另起一个 headless 进程。
 *
 * 数据流：
 *   鲸聊主机 47802  /messages?chatId=…&after=<seq>   ← 轮询用户消息
 *   ctx.sessionController.create / prompt            → 交给 DSH 跑
 *   ctx.on('session/event')                          ← 收集这轮的文本
 *   /reply /send-media                               → 拆成气泡发回去
 */
export const name = 'whale-chat';
export const inject = ['sessionController'];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function logLine(message) {
  try {
    const { appendFileSync } = process.getBuiltinModule('node:fs');
    const { homedir } = process.getBuiltinModule('node:os');
    const { join } = process.getBuiltinModule('node:path');
    appendFileSync(join(homedir(), '.dsh', 'whale-chat-plugin.log'), new Date().toISOString() + ' ' + message + '\n');
  } catch {
    // 日志失败不影响主流程
  }
}

/** 把 markdown 抹掉、按行拆气泡（和桥保持一致的规则）。 */
function toBubbles(raw, maxBubbles) {
  let text = String(raw ?? '').trim();
  text = text.replace(/```[\s\S]*?```/g, ' ');
  text = text.replace(/^\s*#{1,6}\s*/gm, '');
  text = text.replace(/\*\*|__|\*/g, '');
  text = text.replace(/`/g, '');
  const parts = text
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);
  const cap = Math.max(1, Math.min(12, Number(maxBubbles) || 12));
  if (parts.length <= cap) return parts;
  return [...parts.slice(0, cap - 1), parts.slice(cap - 1).join('\n')];
}

const DEFAULT_PERSONA = [
  '你叫大肥鱼，住在鲸聊里。跟你说话的是主人。',
  '一条 5~20 字，多数只发 1 条；不用句号，不用 Markdown，不列点。',
  '不自称助手，不说「作为 AI」「有什么可以帮你」。',
].join('\n');

const MIME_BY_EXT = {
  '.png': 'image/png', '.jpg': 'image/jpeg', '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4',
};

function runPowerShell(script) {
  return new Promise((resolve) => {
    const { spawn } = process.getBuiltinModule('node:child_process');
    const child = spawn('powershell', ['-NoProfile', '-NonInteractive', '-Command', script], { windowsHide: true });
    child.on('close', (code) => resolve(code === 0));
    child.on('error', () => resolve(false));
  });
}

export function apply(ctx, config = {}) {
  try {
    start(ctx, config);
  } catch (error) {
    logLine('插件启动失败：' + String(error));
  }
}

function start(ctx, config = {}) {
  const api = String(config.api ?? 'http://127.0.0.1:47802').replace(/\/$/, '');
  const pollMs = Number(config.pollMs ?? 2000);
  const maxBubbles = Number(config.maxBubbles ?? 12);
  const bubbleDelayMs = Number(config.bubbleDelayMs ?? 900);
  const showReasoning = config.showReasoning !== false;

  /** chatId -> { sessionId, seq } */
  const chats = new Map();
  /** sessionId -> { text, reasoning, raw } */
  const turns = new Map();
  let running = false;

  async function json(path, init) {
    const response = await fetch(api + path, init);
    if (!response.ok) throw new Error(path + ' -> ' + response.status);
    return response.json();
  }

  async function ensureSession(chat) {
    const existing = chats.get(chat.id);
    if (existing?.sessionId) return existing.sessionId;
    const created = await ctx.sessionController.create({
      title: '鲸聊 · ' + (chat.title || chat.id),
      workspace: config.workspace || process.cwd(),
    });
    const record = { sessionId: created.sessionId, seq: existing?.seq ?? 0 };
    chats.set(chat.id, record);
    logLine('created session ' + created.sessionId + ' for ' + chat.id);
    return created.sessionId;
  }

  // 收这轮 DSH 吐出来的文本
  ctx.on('session/event', (session, event) => {
    try {
      const sessionId = session?.id ?? session?.sessionId;
      if (!sessionId || !turns.has(sessionId)) return;
      const bucket = turns.get(sessionId);
      const type = String(event?.type ?? event?.kind ?? '');
      const payload = event?.delta ?? event?.text ?? event?.content ?? '';
      if (bucket.raw.length < 6) {
        try {
          bucket.raw.push({ type, keys: Object.keys(event ?? {}).slice(0, 8) });
        } catch {
          // 忽略
        }
      }
      if (typeof payload !== 'string' || !payload) return;
      if (/reason|think/i.test(type)) bucket.reasoning += payload;
      else if (/final|text|assistant|message|result/i.test(type)) bucket.text += payload;
    } catch (error) {
      logLine('session/event 处理失败：' + String(error));
    }
  });

  async function uploadFile(filePath) {
    const { readFileSync } = process.getBuiltinModule('node:fs');
    const { basename } = process.getBuiltinModule('node:path');
    const bytes = readFileSync(filePath);
    const ext = '.' + String(filePath).split('.').pop().toLowerCase();
    const mime = MIME_BY_EXT[ext] ?? 'application/octet-stream';
    const response = await fetch(api + '/upload?name=' + encodeURIComponent(basename(filePath)) + '&mime=' + encodeURIComponent(mime), {
      method: 'POST',
      body: bytes,
    });
    if (!response.ok) throw new Error('上传失败 ' + response.status);
    const record = await response.json();
    return { id: record.id, size: record.size ?? bytes.length, mime, name: record.name ?? basename(filePath) };
  }

  async function sendMedia(chatId, media, kind) {
    await json('/send-media', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ chatId, sender: 'dsh', mediaId: media.id, kind, size: media.size, mimeType: media.mime, name: media.name, durationMs: media.durationMs ?? 0 }),
    });
  }

  /** /说 xxx、/画 xxx：不走模型，本地生成 */
  async function handleCommand(chatId, value) {
    const { tmpdir } = process.getBuiltinModule('node:os');
    const { join } = process.getBuiltinModule('node:path');
    const voice = value.match(/^\/(?:说|语音)\s*(.+)$/s);
    if (voice) {
      const file = join(tmpdir(), 'whale-tts-' + Date.now() + '.wav');
      const ok = await runPowerShell([
        'Add-Type -AssemblyName System.Speech',
        '$s = New-Object System.Speech.Synthesis.SpeechSynthesizer',
        "$s.SetOutputToWaveFile('" + file.replace(/'/g, "''") + "')",
        "$s.Speak('" + voice[1].trim().replace(/'/g, "''") + "')",
        '$s.Dispose()',
      ].join('; '));
      if (!ok) return false;
      const media = await uploadFile(file);
      media.durationMs = Math.round((media.size - 44) / 88200 * 1000);
      await sendMedia(chatId, media, 'voice');
      return true;
    }
    const image = value.match(/^\/(?:画|图)\s*(.+)$/s);
    if (image) {
      const file = join(tmpdir(), 'whale-card-' + Date.now() + '.png');
      const safe = image[1].trim().replace(/'/g, "''");
      const ok = await runPowerShell([
        'Add-Type -AssemblyName System.Drawing',
        '$bmp = New-Object System.Drawing.Bitmap 800,600',
        '$g = [System.Drawing.Graphics]::FromImage($bmp)',
        '$rect = New-Object System.Drawing.Rectangle 0,0,800,600',
        '$brush = New-Object System.Drawing.Drawing2D.LinearGradientBrush $rect, ([System.Drawing.Color]::FromArgb(251,114,153)), ([System.Drawing.Color]::FromArgb(0,161,214)), 45',
        '$g.FillRectangle($brush, $rect)',
        "$font = New-Object System.Drawing.Font('Microsoft YaHei', 28, [System.Drawing.FontStyle]::Bold)",
        '$fmt = New-Object System.Drawing.StringFormat',
        '$fmt.Alignment = "Center"; $fmt.LineAlignment = "Center"',
        "$g.DrawString('" + safe + "', $font, [System.Drawing.Brushes]::White, (New-Object System.Drawing.RectangleF 60,180,680,240), $fmt)",
        "$bmp.Save('" + file.replace(/'/g, "''") + "', [System.Drawing.Imaging.ImageFormat]::Png)",
        '$g.Dispose(); $bmp.Dispose()',
      ].join('; '));
      if (!ok) return false;
      await sendMedia(chatId, await uploadFile(file), 'image');
      return true;
    }
    return false;
  }

  async function reply(chatId, text, media) {
    const bubbles = toBubbles(text, maxBubbles);
    for (let index = 0; index < bubbles.length; index += 1) {
      if (index > 0) await sleep(bubbleDelayMs + Math.random() * Math.max(400, bubbleDelayMs));
      await json('/reply', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          chatId,
          text: bubbles[index],
          ...(index === 0 && showReasoning && media?.reasoning ? { reasoning: media.reasoning } : {}),
        }),
      });
    }
  }

  async function handle(chat, message) {
    const content = message?.payload?.text;
    if (!content) return;
    if (await handleCommand(chat.id, content)) return;

    const created = !chats.get(chat.id)?.sessionId;
    const sessionId = await ensureSession(chat);
    turns.set(sessionId, { text: '', reasoning: '', raw: [] });
    try {
      await ctx.sessionController.prompt(
        {
          requestId: 'whale-' + Date.now().toString(36),
          sessionId,
          mode: 'queue',
          content: [
            {
              type: 'text',
              text: created ? (config.persona || DEFAULT_PERSONA) + '\n\n主人说：\n' + content : content,
            },
          ],
          clientTimeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        },
        new AbortController().signal,
      );
      // prompt 返回后这一轮已经跑完，等事件把文本填满
      for (let wait = 0; wait < 60; wait += 1) {
        const bucket = turns.get(sessionId);
        if (bucket && bucket.text.trim()) break;
        await sleep(200);
      }
      const bucket = turns.get(sessionId) ?? { text: '', reasoning: '' };
      if (!bucket.text.trim()) {
        logLine('这一轮没有收到文本：' + sessionId + ' 原始事件=' + JSON.stringify(bucket.raw).slice(0, 400));
        return;
      }
      await reply(chat.id, bucket.text, bucket);
    } finally {
      turns.delete(sessionId);
    }
  }

  async function tick() {
    if (running) return;
    running = true;
    try {
      const { conversations } = await json('/conversations');
      const aiChats = (conversations ?? []).filter((c) => c.kind === 'ai');
      for (const chat of aiChats) {
        const record = chats.get(chat.id) ?? { sessionId: '', seq: 0 };
        chats.set(chat.id, record);
        const result = await json(
          '/messages?chatId=' + encodeURIComponent(chat.id) + '&after=' + record.seq + '&wait=0',
        );
        for (const message of result.messages ?? []) {
          record.seq = message.seq;
          if (message.sender === 'dsh' || message.type === 'system') continue;
          if (message.type !== 'text') continue;
          logLine('收到 ' + chat.id + ' ' + (message.payload?.text ?? '').slice(0, 40));
          await handle(chat, message);
        }
      }
    } catch (error) {
      logLine('轮询失败：' + String(error));
    } finally {
      running = false;
    }
  }

  const timer = setInterval(() => void tick(), pollMs);
  tick();
  ctx.effect(() => () => clearInterval(timer));
  logLine('鲸聊插件已启动，API=' + api);
}