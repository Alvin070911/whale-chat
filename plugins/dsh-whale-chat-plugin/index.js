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

/** 流萤唱歌流水线（dsh-liuying-voice 插件）。 */
const LIUYING_SING = 'file:///C:/Users/Alvin/.dsh/profiles/desktop/node_modules/dsh-liuying-voice/lib/sing.js';
const LIUYING_SETTINGS = 'C:\\Users\\Alvin\\.dsh\\liuying-voice\\settings.json';

/** 流萤参考音频（liuying 插件自带）。 */
const DEFAULT_GPT_REF =
  'C:\\Users\\Alvin\\.dsh\\profiles\\desktop\\node_modules\\dsh-liuying-voice\\assets\\firefly-ref-hf.wav';

/** DSH 自带的 Python，edge-tts 装在这里。 */
const DEFAULT_PYTHON =
  'C:\\Users\\Alvin\\.dsh\\dsh-runtimes\\dsh-plugin-desktop-primary-runtime\\dependencies\\python\\python.exe';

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
  // 语音：edge-tts（默认晓晓），失败退回系统 SAPI
  const voiceName = String(config.voiceName ?? 'zh-CN-XiaoxiaoNeural');
  const edgeTtsPython = String(config.edgeTtsPython ?? DEFAULT_PYTHON);
  // 画图：默认走免费的 Pollinations，失败退回本地卡片
  const imageWidth = Number(config.imageWidth ?? 768);
  const imageHeight = Number(config.imageHeight ?? 768);
  const imageSource = String(config.imageSource ?? 'pollinations');
  // 语音引擎：gptsovits（流萤音色克隆，慢）/ edge（快）
  const ttsEngine = String(config.ttsEngine ?? 'edge');
  const gptApi = String(config.gptApi ?? 'http://127.0.0.1:9880').replace(/\/$/, '');
  const gptRef = String(
    config.gptRef ?? DEFAULT_GPT_REF,
  );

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

  /** 跑一段 Python（edge-tts 就装在这上面）。 */
  function runPython(args) {
    return new Promise((resolve) => {
      const { spawn } = process.getBuiltinModule('node:child_process');
      const child = spawn(edgeTtsPython, args, { windowsHide: true });
      let stderr = '';
      child.stderr?.on('data', (chunk) => {
        stderr += String(chunk).slice(0, 400);
      });
      child.on('close', (code) => resolve({ ok: code === 0, error: stderr }));
      child.on('error', (error) => resolve({ ok: false, error: String(error) }));
    });
  }

  /** edge-tts 合成 mp3；失败返回 false 让调用方退回 SAPI。 */
  async function edgeTtsFile(text, file) {
    const result = await runPython([
      '-m',
      'edge_tts',
      '--voice',
      voiceName,
      '--text',
      String(text),
      '--write-media',
      file,
    ]);
    if (!result.ok) {
      logLine('edge-tts 失败：' + (result.error || '').slice(0, 120));
      return false;
    }
    const { existsSync, statSync } = process.getBuiltinModule('node:fs');
    return existsSync(file) && statSync(file).size > 1024;
  }

  /** 本地音频文件 → demucs 分离 → 写进唱歌缓存，之后按名字就能复用。 */
  async function prepareLocalSong(file) {
    const fs = process.getBuiltinModule('node:fs');
    const os = process.getBuiltinModule('node:os');
    const path = process.getBuiltinModule('node:path');
    if (!fs.existsSync(file)) return null;
    const name = path.basename(file).replace(/\.[^.]+$/, '');
    const cacheRoot = path.join(os.homedir(), '.dsh', 'liuying-voice', 'out', 'sing-cache');
    const id = 'local-' + Buffer.from(name).toString('hex').slice(0, 16);
    const dir = path.join(cacheRoot, id);
    if (fs.existsSync(path.join(dir, 'vocals.wav'))) return name;

    const work = fs.mkdtempSync(path.join(os.tmpdir(), 'whale-sing-'));
    const result = await runPython(['-m', 'demucs', '--two-stems=vocals', '-n', 'htdemucs', '-o', work, file]);
    if (!result.ok) {
      logLine('本地音频分离失败：' + (result.error || '').slice(0, 160));
      return null;
    }
    const stem = path.join(work, 'htdemucs', path.basename(file).replace(/\.[^.]+$/, ''));
    if (!fs.existsSync(path.join(stem, 'vocals.wav'))) {
      logLine('demucs 没产出 vocals.wav：' + stem);
      return null;
    }
    fs.mkdirSync(dir, { recursive: true });
    fs.copyFileSync(path.join(stem, 'vocals.wav'), path.join(dir, 'vocals.wav'));
    fs.copyFileSync(path.join(stem, 'no_vocals.wav'), path.join(dir, 'no_vocals.wav'));
    fs.writeFileSync(path.join(dir, 'meta.json'), JSON.stringify({ id, name }), 'utf8');
    logLine('本地歌曲已缓存：' + name);
    return name;
  }

  /**
   * 给 dsh-liuying-voice 打补丁：RVC 结果按歌缓存。
   * 那个包在 node_modules 里，重装会覆盖，所以每次唱歌前检查一次。
   */
  function ensureSingPatch() {
    try {
      const { readFileSync, writeFileSync, copyFileSync, existsSync } = process.getBuiltinModule('node:fs');
      const file = LIUYING_SING.replace('file:///', '').replace(/%20/g, ' ');
      if (!existsSync(file)) return;
      let text = readFileSync(file, 'utf8');
      if (text.includes('[whale] RVC 结果缓存')) return;
      const target = '  // RVC 换声：优先常驻进程（模型已加载），失败再走命令行';
      if (!text.includes(target)) return;
      copyFileSync(file, file + '.whale-bak');
      const outLine = text.match(/ {2}const rvcOut = path\.join\(workDir, `rvc-\$\{stamp\}\.wav`\);/);
      if (outLine) text = text.replace(outLine[0], '');
      const inject = [
        '  // [whale] RVC 结果缓存：同歌 + 同音高 + 同 f0 算法只转一次',
        outLine ? outLine[0] : '',
        '  const songCacheDir = path.join(cacheRoot, String(song.id));',
        "  const rvcKey = 'rvc-' + (settings.pitch ?? 0) + '-' + (settings.f0Method || 'rmvpe') + '.wav';",
        '  const rvcCached = path.join(songCacheDir, rvcKey);',
        '  let rvcReady = false;',
        '  if (existsSync(rvcCached) && statSync(rvcCached).size > 100 * 1024) {',
        '    copyFileSync(rvcCached, rvcOut);',
        '    rvcReady = true;',
        "    console.log('[whale] 命中 RVC 缓存：' + rvcKey);",
        '  }',
        '',
        target,
      ].join('\n');
      text = text.replace(target, inject);
      text = text.replace('  await cliInfer();', '  if (!rvcReady) await cliInfer();');
      text = text.replace(
        '  // 混音：人声 1.0 + 伴奏 0.8',
        '  try {\n    if (!rvcReady && existsSync(rvcOut) && statSync(rvcOut).size > 100 * 1024) {\n      mkdirSync(songCacheDir, { recursive: true });\n      copyFileSync(rvcOut, rvcCached);\n    }\n  } catch {}\n\n  // 混音：人声 1.0 + 伴奏 0.8',
      );
      writeFileSync(file, text);
      logLine('已给唱歌流程加上 RVC 缓存');
    } catch (error) {
      logLine('唱歌补丁没打上：' + String(error).slice(0, 120));
    }
  }

  /** 唱歌：网易云下载 → demucs 分离 → RVC 换成流萤音色。CPU 上好几分钟。 */
  async function singFile(songName) {
    try {
      ensureSingPatch();
      const { readFileSync } = process.getBuiltinModule('node:fs');
      const settings = JSON.parse(readFileSync(LIUYING_SETTINGS, 'utf8'));
      const module = await import(LIUYING_SING);
      const result = await module.sing(String(songName), settings);
      return result?.path ?? null;
    } catch (error) {
      logLine('唱歌失败：' + String(error).slice(0, 200));
      return null;
    }
  }

  /** 本地 GPT-SoVITS（流萤音色）。CPU 上很慢，一句要一两分钟。 */
  async function gptTtsFile(text, file) {
    const { writeFileSync } = process.getBuiltinModule('node:fs');
    try {
      const response = await fetch(gptApi + '/tts', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          text: String(text),
          text_lang: 'zh',
          ref_audio_path: gptRef,
          prompt_text: '',
          prompt_lang: 'zh',
          media_type: 'wav',
          streaming_mode: false,
        }),
        signal: AbortSignal.timeout(300000),
      });
      if (!response.ok) {
        logLine('GPT-SoVITS 失败：' + (await response.text()).slice(0, 120));
        return false;
      }
      const bytes = new Uint8Array(await response.arrayBuffer());
      if (bytes.length < 4096) return false;
      writeFileSync(file, bytes);
      return true;
    } catch (error) {
      logLine('GPT-SoVITS 连不上：' + String(error));
      return false;
    }
  }

  /** 统一语音入口：按配置选引擎，失败逐级退回。 */
  async function makeVoice(text, baseName) {
    const { tmpdir } = process.getBuiltinModule('node:os');
    const { join } = process.getBuiltinModule('node:path');
    if (ttsEngine === 'gptsovits') {
      const wav = join(tmpdir(), baseName + '.wav');
      if (await gptTtsFile(text, wav)) return { file: wav, mime: 'audio/wav', sampleRate: 48000 };
    }
    const mp3 = join(tmpdir(), baseName + '.mp3');
    if (await edgeTtsFile(text, mp3)) return { file: mp3, mime: 'audio/mpeg', sampleRate: 0 };
    return null;
  }

  /** Pollinations 免费生图（不用 key）；失败返回 false 让调用方退回本地卡片。 */
  async function pollinationsFile(prompt, file) {
    const { writeFileSync } = process.getBuiltinModule('node:fs');
    const url =
      'https://image.pollinations.ai/prompt/' +
      encodeURIComponent(String(prompt).slice(0, 900)) +
      '?width=' +
      imageWidth +
      '&height=' +
      imageHeight +
      '&nologo=true&seed=' +
      Math.floor(Math.random() * 1e9);
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(90000) });
      if (!response.ok) throw new Error('HTTP ' + response.status);
      const bytes = new Uint8Array(await response.arrayBuffer());
      if (bytes.length < 2048) throw new Error('图片太小');
      writeFileSync(file, bytes);
      return true;
    } catch (error) {
      logLine('生图失败：' + String(error));
      return false;
    }
  }

  /** 统一入口：先真图，再退回卡片。 */
  async function makeImage(prompt, file) {
    if (imageSource !== 'off' && (await pollinationsFile(prompt, file))) return true;
    const card = file.replace(/\.jpg$/i, '.png');
    const ok = await renderCardFile(prompt, card);
    if (ok && card !== file) {
      const { renameSync } = process.getBuiltinModule('node:fs');
      renameSync(card, file);
    }
    return ok;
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
      const text = voice[1].trim();
      const made = await makeVoice(text, 'whale-tts-' + Date.now());
      if (made) {
        const media = await uploadFile(made.file);
        media.durationMs =
          made.mime === 'audio/wav'
            ? Math.round(((media.size - 44) / 96000) * 1000)
            : Math.round(((media.size * 8) / 48000) * 1000);
        await sendMedia(chatId, media, 'voice');
        return true;
      }
      const file = join(tmpdir(), 'whale-tts-' + Date.now() + '.wav');
      const ok = await runPowerShell(
        [
          'Add-Type -AssemblyName System.Speech',
          '$s = New-Object System.Speech.Synthesis.SpeechSynthesizer',
          "$s.SetOutputToWaveFile('" + file.replace(/'/g, "''") + "')",
          "$s.Speak('" + text.replace(/'/g, "''") + "')",
          '$s.Dispose()',
        ].join('; '),
      );
      if (!ok) return false;
      const media = await uploadFile(file);
      media.durationMs = Math.round((media.size - 44) / 88200 * 1000);
      await sendMedia(chatId, media, 'voice');
      return true;
    }
    const singMatch = value.match(/^\/(?:唱|唱歌)(?:\s+(.+))?$/s);
    if (singMatch) {
      let target = (singMatch[1] ?? '').trim();
      const fs = process.getBuiltinModule('node:fs');
      if (!target) {
        const remembered = lastAudio.get(chatId);
        if (!remembered) {
          await json('/reply', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ chatId, text: '先丢个音频给我，或者说 /唱 歌名。' }),
          });
          return true;
        }
        target = remembered;
      }
      if (fs.existsSync(target)) {
        enqueueSing({ chatId, file: target });
        return true;
      }
      enqueueSing({ chatId, name: target });
      return true;
    }
    const image = value.match(/^\/(?:画|图)\s*(.+)$/s);
    if (image) {
      const file = join(tmpdir(), 'whale-pic-' + Date.now() + '.jpg');
      if (await makeImage(image[1].trim(), file)) {
        await sendMedia(chatId, await uploadFile(file), 'image');
        return true;
      }
      const card = join(tmpdir(), 'whale-card-' + Date.now() + '.png');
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
          const made = await makeVoice(line, 'whale-tts-' + Date.now());
          if (made) {
            const media = await uploadFile(made.file);
            media.durationMs =
              made.mime === 'audio/wav'
                ? Math.round(((media.size - 44) / 96000) * 1000)
                : Math.round(((media.size * 8) / 48000) * 1000);
            await sendMedia(chat.id, media, 'voice');
            continue;
          }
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
          const file = join(tmpdir(), 'whale-pic-' + Date.now() + '.jpg');
          const ok = await makeImage(line, file);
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
  /** chatId -> 用户最近发来的音频文件本地路径（用于 /唱 不带参数） */
  const lastAudio = new Map();

  /** 待唱队列：一次只跑一首，不挡住聊天 */
  const singQueue = [];
  let singRunning = false;

  function enqueueSing(job) {
    singQueue.push(job);
    void drainSing();
  }

  async function replyText(chatId, text) {
    return json('/reply', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ chatId, text }),
    });
  }

  async function drainSing() {
    if (singRunning) return;
    singRunning = true;
    try {
      while (singQueue.length > 0) {
        const job = singQueue.shift();
        try {
          let target = job.name ?? '';
          if (job.file) target = (await prepareLocalSong(job.file)) ?? target;
          if (!target) throw new Error('没有可唱的歌');
          await replyText(job.chatId, '开始唱《' + target + '》，分离加换声大概十几分钟，唱好了我发过来。');
          const result = await singFile(target);
          if (!result) {
            await replyText(job.chatId, '这首没唱成，可能没下到完整版或者分离失败。');
            continue;
          }
          const media = await uploadFile(result);
          media.durationMs = Math.round(((media.size * 8) / 128000) * 1000);
          await sendMedia(job.chatId, media, 'voice');
          logLine('唱完了：' + target);
        } catch (error) {
          logLine('唱歌任务失败：' + String(error));
          await replyText(job.chatId, '唱到一半出错了：' + String(error).slice(0, 80)).catch(() => undefined);
        }
      }
    } finally {
      singRunning = false;
    }
  }

  /** 把用户发来的音频取回本地。 */
  async function fetchMediaFile(mediaId, name) {
    const { writeFileSync } = process.getBuiltinModule('node:fs');
    const { tmpdir } = process.getBuiltinModule('node:os');
    const { join } = process.getBuiltinModule('node:path');
    const response = await fetch(api + '/media?id=' + encodeURIComponent(mediaId));
    if (!response.ok) throw new Error('取媒体失败 ' + response.status);
    const bytes = new Uint8Array(await response.arrayBuffer());
    const safe = String(name || mediaId).replace(/[\\/:*?"<>|]/g, '_');
    const file = join(tmpdir(), 'whale-in-' + Date.now() + '-' + safe);
    writeFileSync(file, bytes);
    return file;
  }

  async function onMessage(message) {
    try {
      const chat = chatMeta.get(message.chatId);
      if (!chat || chat.kind !== 'ai') return;
      if (message.sender === 'dsh') return;

      // 用户发来的音频：直接开唱，不用再回 /唱
      if (message.type !== 'text') {
        const payload = message.payload ?? {};
        const mime = String(payload.mimeType ?? '');
        const name = String(payload.name ?? '');
        const isAudio = mime.startsWith('audio/') || /\.(mp3|wav|flac|m4a|ogg|aac)$/i.test(name);
        if (isAudio && !seen.has(message.id)) {
          seen.set(message.id, Date.now());
          try {
            const file = await fetchMediaFile(payload.mediaId, name || 'song');
            lastAudio.set(chat.id, file);
            logLine('收到音频 ' + name + ' -> ' + file);
            // 短语音不当歌；只有长音频（>60 秒）或无损格式才自动开唱
            const duration = Number(payload.durationMs ?? 0);
            const looksLikeSong =
              duration > 60000 || /\.(flac|wav|ape|wma)$/i.test(name) || Number(payload.size ?? 0) > 8 * 1024 * 1024;
            if (looksLikeSong) {
              enqueueSing({ chatId: chat.id, file });
            } else {
              await replyText(chat.id, '收到录音了。要拿它唱歌就说一声 /唱。').catch(() => undefined);
            }
          } catch (error) {
            logLine('取音频失败：' + String(error));
            await replyText(chat.id, '这首歌我没取下来，再发一次试试？').catch(() => undefined);
          }
        }
        return;
      }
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