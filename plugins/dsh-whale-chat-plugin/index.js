/**
 * 鲸聊 DSH 插件
 *
 * 和 QQ 那套（dsh-im-bridge）同一个思路：插件跑在 DSH 里，直接调 sessionController，
 * 所以 AI 手里有全套工具，而不是另起 headless 进程。
 *
 * 数据流：
 *   鲸聊主机 47802  /messages?chatId=…&after=<seq>   轮询用户消息
 *   ctx.sessionController.create / prompt            交给 DSH 跑
 *   ctx.on('session/event')  assistant/message       收模型这轮说的话
 *   /reply、/send-media                              拆气泡发回去
 */
export const name = 'whale-chat';
export const inject = ['sessionController'];

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** 没配 persona 时用这个；配了 cordis.patch.yml 里的 persona 就覆盖它。 */
const DEFAULT_PERSONA = [
  '你叫大肥鱼，住在鲸聊里。跟你说话的是主人。',
  '一条 5~20 字，多数只发 1 条；不用句号，不用 Markdown，不列点，不写小作文。',
  '不自称助手，不说「作为 AI」「有什么可以帮你」，不解释自己在扮演。',
].join('\n');

const MIME_BY_EXT = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.mp4': 'video/mp4',
  '.wav': 'audio/wav',
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
};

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

/** DSH 的 content 是 parts 数组：只取 type=text，思考块不能当正文发出去。 */
function textOfContent(content) {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  let out = '';
  for (const part of content) {
    if (typeof part === 'string') out += part;
    else if (part && part.type === 'text' && typeof part.text === 'string') out += part.text;
  }
  return out;
}

/** 从正文里摘出 [说:…] / [图:…]，返回清理后的文字。 */
function extractDirectives(raw) {
  const voice = [];
  const image = [];
  const text = String(raw ?? '')
    .replace(/\[(?:说|语音)[:：]\s*([^\]]+)\]/g, (_all, inner) => {
      voice.push(inner.trim());
      return '';
    })
    .replace(/\[(?:图|画)[:：]\s*([^\]]+)\]/g, (_all, inner) => {
      image.push(inner.trim());
      return '';
    })
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return { text, voice, image };
}

/** 抹掉 markdown，按行拆气泡。 */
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

export function apply(ctx, config = {}) {
  try {
    start(ctx, config);
  } catch (error) {
    logLine('插件启动失败：' + String(error));
  }
}

function start(ctx, config = {}) {
  const api = String(config.api ?? 'http://127.0.0.1:47802').replace(/\/$/, '');
  const pollMs = Math.max(500, Number(config.pollMs ?? 2000));
  const maxBubbles = Number(config.maxBubbles ?? 12);
  const bubbleDelayMs = Number(config.bubbleDelayMs ?? 900);
  const showReasoning = config.showReasoning !== false;
  const turnTimeoutMs = Number(config.turnTimeoutMs ?? 120000);

  const sessions = new Map(); // chatId -> sessionId
  const seqs = new Map(); // chatId -> 已处理到的 seq
  const seen = new Map(); // messageId -> 处理时间，防重复
  const turns = new Map(); // sessionId -> { text, done }
  let running = false;

  async function json(path, init) {
    const response = await fetch(api + path, init);
    if (!response.ok) throw new Error(path + ' -> ' + response.status);
    return response.json();
  }

  async function ensureSession(chat) {
    const existing = sessions.get(chat.id);
    if (existing) return existing;
    const created = await ctx.sessionController.create({
      title: '鲸聊 · ' + (chat.title || chat.id),
      workspace: config.workspace || process.cwd(),
    });
    const sessionId = created?.sessionId ?? created?.id;
    if (!sessionId) throw new Error('create 没有返回 sessionId：' + JSON.stringify(created).slice(0, 120));
    sessions.set(chat.id, sessionId);
    logLine('created session ' + sessionId + ' for ' + chat.id);
    return sessionId;
  }

  // DSH 这轮说的话：assistant/message 里取 text；turn/end 表示说完了
  ctx.on('session/event', (session, event) => {
    try {
      const sessionId = session?.id ?? session?.sessionId;
      if (!sessionId) return;
      const bucket = turns.get(sessionId);
      if (!bucket) return;
      if (event?.type === 'assistant/message') {
        const text = textOfContent(event.data?.message?.content);
        if (text) bucket.text += text;
      } else if (event?.type === 'turn/end') {
        bucket.done = true;
      }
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
    const response = await fetch(
      api + '/upload?name=' + encodeURIComponent(basename(filePath)) + '&mime=' + encodeURIComponent(mime),
      { method: 'POST', body: bytes },
    );
    if (!response.ok) throw new Error('上传失败 ' + response.status);
    const record = await response.json();
    return { id: record.id, size: record.size ?? bytes.length, mime, name: record.name ?? basename(filePath) };
  }

  async function sendMedia(chatId, media, kind) {
    await json('/send-media', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        chatId,
        sender: 'dsh',
        mediaId: media.id,
        kind,
        size: media.size,
        mimeType: media.mime,
        name: media.name,
        durationMs: media.durationMs ?? 0,
      }),
    });
  }

  function runPowerShell(script) {
    return new Promise((resolve) => {
      const { spawn } = process.getBuiltinModule('node:child_process');
      const child = spawn('powershell', ['-NoProfile', '-NonInteractive', '-Command', script], {
        windowsHide: true,
      });
      child.on('close', (code) => resolve(code === 0));
      child.on('error', () => resolve(false));
    });
  }

  async function renderCardFile(text, file) {
    const safe = String(text).trim().replace(/'/g, "''");
    return runPowerShell(
      [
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
      ].join('; '),
    );
  }

  /** /说 xxx、/画 xxx：不走模型，本地生成 */
  async function handleCommand(chatId, value) {
    const { tmpdir } = process.getBuiltinModule('node:os');
    const { join } = process.getBuiltinModule('node:path');
    const voice = value.match(/^\/(?:说|语音)\s*(.+)$/s);
    if (voice) {
      const file = join(tmpdir(), 'whale-tts-' + Date.now() + '.wav');
      const ok = await runPowerShell(
        [
          'Add-Type -AssemblyName System.Speech',
          '$s = New-Object System.Speech.Synthesis.SpeechSynthesizer',
          "$s.SetOutputToWaveFile('" + file.replace(/'/g, "''") + "')",
          "$s.Speak('" + voice[1].trim().replace(/'/g, "''") + "')",
          '$s.Dispose()',
        ].join('; '),
      );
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
      const ok = await runPowerShell(
        [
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
        ].join('; '),
      );
      if (!ok) return false;
      await sendMedia(chatId, await uploadFile(file), 'image');
      return true;
    }
    return false;
  }

  async function reply(chatId, text) {
    const bubbles = toBubbles(text, maxBubbles);
    for (let index = 0; index < bubbles.length; index += 1) {
      if (index > 0) await sleep(bubbleDelayMs + Math.random() * Math.max(400, bubbleDelayMs));
      await json('/reply', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ chatId, text: bubbles[index] }),
      });
    }
    logLine('回复 ' + chatId + '：' + bubbles.join(' / ').slice(0, 80));
  }

  async function handle(chat, message) {
    const content = message?.payload?.text;
    if (!content) return;
    if (await handleCommand(chat.id, content)) return;

    const created = !sessions.has(chat.id);
    const sessionId = await ensureSession(chat);
    const bucket = { text: '', done: false };
    turns.set(sessionId, bucket);
    try {
      await ctx.sessionController.prompt(
        {
          requestId: 'whale-' + Date.now().toString(36) + '-' + Math.floor(Math.random() * 1000),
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
      // prompt 正常是整轮结束才返回，这里再兜一会儿
      const deadline = Date.now() + turnTimeoutMs;
      while (!bucket.done && Date.now() < deadline) await sleep(200);
      if (!bucket.text.trim()) {
        logLine('这一轮没有收到文本：' + sessionId);
        return;
      }
      const parsed = extractDirectives(bucket.text);
      for (const line of parsed.voice) {
        try {
          const { tmpdir } = process.getBuiltinModule('node:os');
          const { join } = process.getBuiltinModule('node:path');
          const file = join(tmpdir(), 'whale-tts-' + Date.now() + '.wav');
          const ok = await runPowerShell(
            [
              'Add-Type -AssemblyName System.Speech',
              '$s = New-Object System.Speech.Synthesis.SpeechSynthesizer',
              "$s.SetOutputToWaveFile('" + file.replace(/'/g, "''") + "')",
              "$s.Speak('" + line.replace(/'/g, "''") + "')",
              '$s.Dispose()',
            ].join('; '),
          );
          if (ok) {
            const media = await uploadFile(file);
            media.durationMs = Math.round((media.size - 44) / 88200 * 1000);
            await sendMedia(chat.id, media, 'voice');
          }
        } catch (error) {
          logLine('发语音失败：' + String(error));
        }
      }
      for (const line of parsed.image) {
        try {
          const { tmpdir } = process.getBuiltinModule('node:os');
          const { join } = process.getBuiltinModule('node:path');
          const file = join(tmpdir(), 'whale-card-' + Date.now() + '.png');
          const ok = await renderCardFile(line, file);
          if (ok) await sendMedia(chat.id, await uploadFile(file), 'image');
        } catch (error) {
          logLine('发图失败：' + String(error));
        }
      }
      if (parsed.text) await reply(chat.id, parsed.text);
    } finally {
      turns.delete(sessionId);
    }
  }

  /** 跟主机打招呼，拿到它的配置；顺便让界面知道插件在线。 */
  async function hello() {
    const response = await fetch(api + '/plugin/hello', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'dsh-whale-chat', version: '0.1.0' }),
    });
    if (!response.ok) throw new Error('hello ' + response.status);
    return response.json();
  }

  const chatMeta = new Map();

  async function onMessage(message) {
    try {
      const chat = chatMeta.get(message.chatId);
      if (!chat || chat.kind !== 'ai') return;
      if (message.sender === 'dsh' || message.type !== 'text') return;
      if (seen.has(message.id)) return;
      seen.set(message.id, Date.now());
      logLine('收到 ' + chat.id + ' seq=' + message.seq + ' ' + (message.payload?.text ?? '').slice(0, 40));
      await handle(chat, message);
    } catch (error) {
      logLine('处理消息失败：' + String(error));
    }
  }

  /** 订阅主机的 /plugin/events：新消息主动推过来，不用轮询。 */
  async function streamOnce() {
    const meta = await json('/conversations');
    chatMeta.clear();
    for (const chat of meta.conversations ?? []) chatMeta.set(chat.id, chat);
    await hello();
    const response = await fetch(api + '/plugin/events', { headers: { accept: 'text/event-stream' } });
    if (!response.ok || !response.body) throw new Error('events ' + response.status);
    logLine('已连上主机事件流 ' + api + '/plugin/events');
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let index;
      while ((index = buffer.indexOf('\n\n')) >= 0) {
        const chunk = buffer.slice(0, index);
        buffer = buffer.slice(index + 2);
        for (const line of chunk.split('\n')) {
          if (!line.startsWith('data: ')) continue;
          let event;
          try {
            event = JSON.parse(line.slice(6));
          } catch {
            continue;
          }
          if (event.type === 'message') await onMessage(event.data);
        }
      }
    }
  }

  async function streamLoop() {
    for (;;) {
      try {
        await streamOnce();
      } catch (error) {
        logLine('事件流断开（' + String(error) + '），2 秒后重连');
      }
      await sleep(2000);
    }
  }

  void streamLoop();
  logLine('鲸聊插件已启动，插件端口=' + api + '（SSE /plugin/events）');
}