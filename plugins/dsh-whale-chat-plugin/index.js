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

/** 给测试用：表情包请求体要带 sender: 'dsh'，缺了会被记成电脑发的。 */
export function stickerBody(mediaId, name, chatId) {
  return { mediaId, kind: 'sticker', chatId, name, size: 0, sender: 'dsh' };
}

/**
 * 桥接每轮都要把「当前表情包」告诉模型。
 * 人格只在建会话时拼一次，之后加/删表情包模型是不知道的——它会按老清单点菜，
 * 点了已经删掉的就会发不出去。所以不靠"变了才提醒"，每轮都给最新的。
 */
export function stickerContextLine(names) {
  if (!Array.isArray(names)) return '';
  const clean = names.map((name) => String(name ?? '').trim()).filter(Boolean);
  if (clean.length === 0) {
    return '【表情包】现在主人一张表情包都没有，别发 [表情:名字]。';
  }
  return (
    '【表情包】当前可用：' + clean.join('、') +
    '。想配图就在那句话后面加 [表情:名字]，一轮最多一张；不在这份清单里的名字发不出去。'
  );
}

/** 上一张表情包没发出去（被删了/名字对不上）时，下一轮提醒模型别再点它。 */
export function stickerFailureLine(name) {
  if (!name) return '';
  return '（上一轮 [表情:' + name + '] 没发出去：已经没有这个表情包了，别再发它）';
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** 这条消息是不是音频（语音条或音频文件）。 */
export function isAudioMessage(message) {
  if (!message || typeof message !== 'object') return false;
  if (message.type === 'voice') return true;
  const payload = message.payload ?? {};
  const mime = String(payload.mimeType ?? '');
  const name = String(payload.name ?? '');
  if (mime.startsWith('audio/')) return true;
  return /\.(mp3|wav|flac|m4a|ogg|aac|webm|opus|amr|wma|ape)$/i.test(name);
}

/** 语音条（对着麦说的），和「发来的音频文件」区分开。 */
export function isVoiceMessage(message) {
  if (!message || typeof message !== 'object') return false;
  if (message.type === 'voice') return true;
  return /^voice\./i.test(String(message.payload?.name ?? ''));
}

/**
 * 从声音插件的日志行里读翻唱进度（真实日志样例）：
 *   [2026-12-08T05:33:11.639Z] cover uvr separate 78%
 *   [2026-12-08T05:34:10.583Z] cover uvr done
 *   cover uvr start / cover uvr submitted id=… / cover done voice=yu01 dur=…
 * 认不出来返回 null。
 */
export function parseCoverProgress(line) {
  const text = String(line ?? '');
  const separate = text.match(/cover uvr separate (\d+)%/);
  if (separate) {
    const percent = Math.max(0, Math.min(100, Number(separate[1])));
    return { stage: 'uvr', label: '分离人声 ' + percent + '%', percent };
  }
  if (/cover uvr done/.test(text)) return { stage: 'rvc', label: '换成大肥鱼音色', percent: -1 };
  if (/cover uvr (start|submitted)/.test(text)) return { stage: 'uvr', label: '分离人声', percent: 0 };
  if (/cover done/.test(text)) return { stage: 'mix', label: '混音完成', percent: 100 };
  if (/cover rvc/.test(text)) return { stage: 'rvc', label: '换成大肥鱼音色', percent: -1 };
  return null;
}

/** 长音频/无损文件更像一首歌：转不出文字时按歌处理，提示用 /唱。 */
export function looksLikeSong(payload, name) {
  const durationMs = Number(payload?.durationMs ?? 0);
  const size = Number(payload?.size ?? 0);
  if (durationMs > 60000) return true;
  if (size > 8 * 1024 * 1024) return true;
  // 时长未知时：flac / ape / wma 基本都是整首歌，wav 短录音不当歌
  return durationMs <= 0 && /\.(flac|ape|wma)$/i.test(String(name ?? ''));
}


/** 没配 persona 时用这个；配了 cordis.patch.yml 里的 persona 就覆盖它。 */
const DEFAULT_PERSONA = [
  '你叫大肥鱼，住在鲸聊里。跟你说话的是主人。',
  '一条 5~20 字，多数只发 1 条；不用句号，不用 Markdown，不列点，不写小作文。',
  '收尾只回一次：对方第一次说晚安就回一句，再说同样的话就别接；没什么可说时只回 [Skip]。',
  '不自称助手，不说「作为 AI」「有什么可以帮你」，不解释自己在扮演。',
].join('\n');

/** 流萤唱歌流水线（dsh-liuying-voice 插件）。 */
const LIUYING_SING = 'file:///（按需填 liuying 的路径）.js';
const LIUYING_SETTINGS = '（已移除的个人路径）';

/** 流萤参考音频（liuying 插件自带）。 */
const DEFAULT_GPT_REF =
  '（已移除的个人路径）';

/** DSH 自带的 Python，edge-tts 装在这里。 */
const DEFAULT_PYTHON =
  '（已移除的个人路径）';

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

/** dfy_voice 的返回值 → 鲸聊要的语音文件信息；不合格返回 null。 */
export function voiceFromSynthesize(data, exists = () => true) {
  const file = typeof data?.file === 'string' ? data.file : '';
  if (!file || !exists(file)) return null;
  return {
    file,
    mime: 'audio/wav',
    sampleRate: Number(data.sampleRate) || (data.mode === 'gpt' ? 48000 : 40000),
    durationMs: Number(data.duration) ? Math.round(Number(data.duration) * 1000) : 0,
  };
}

/** 本地日期 YYYY-MM-DD（日记按天存）。 */
export function localDate(now = new Date(), offsetDays = 0) {
  const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offsetDays);
  const pad = (value) => String(value).padStart(2, '0');
  return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate());
}

/**
 * 从一句话里认出提到的是哪几天：今天/昨天/前天/上周三/12月3日/2026-12-03。
 * 认不出来就返回空数组，不瞎猜。
 */
export function diaryDateCandidates(text, now = new Date()) {
  const source = String(text ?? '');
  const found = new Set();
  const add = (offsetDays) => found.add(localDate(now, offsetDays));

  if (/今天|今日|今儿|今早|今晚/.test(source)) add(0);
  if (/昨天|昨日|昨儿|昨晚/.test(source)) add(-1);
  if (/大前天/.test(source)) add(-3);
  else if (/前天|前晚/.test(source)) add(-2);

  const weekMap = { 日: 0, 天: 0, 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6 };
  const week = source.match(/(上|这|本)?(?:周|星期|礼拜)([一二三四五六日天])/);
  if (week) {
    const target = weekMap[week[2]];
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const back = (today.getDay() - target + 7) % 7;
    const offset = -(back + (week[1] === '上' ? 7 : 0));
    add(offset);
  }

  const monthDay = source.match(/(\d{1,2})\s*月\s*(\d{1,2})\s*[日号]/);
  if (monthDay) {
    const month = Number(monthDay[1]);
    const day = Number(monthDay[2]);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      const date = new Date(now.getFullYear(), month - 1, day);
      if (date.getMonth() === month - 1) found.add(localDate(date));
    }
  }

  const full = source.match(/(\d{4})[-/年](\d{1,2})[-/月](\d{1,2})/);
  if (full) {
    const date = new Date(Number(full[1]), Number(full[2]) - 1, Number(full[3]));
    if (!Number.isNaN(date.getTime())) found.add(localDate(date));
  }

  return [...found].sort();
}

/**
 * 日记里也能配图：抽出 [表情:名字] 和 [图:提示词]，剩下的才是正文。
 * 后面会把表情包和生成的图作为附件一起存进日记。
 */
export function extractDiaryMedia(raw) {
  const source = String(raw ?? '');
  const stickers = [];
  const images = [];
  const rest = source
    .replace(/\[(?:表情|表情包|sticker)[:：]\s*([^\]]+)\]/gi, (_all, name) => {
      stickers.push(String(name).trim());
      return '';
    })
    .replace(/\[(?:图|画)[:：]\s*([^\]]+)\]/gi, (_all, prompt) => {
      images.push(String(prompt).trim());
      return '';
    })
    .trim();
  return { text: rest, stickers: stickers.filter(Boolean), images: images.filter(Boolean) };
}

/**
 * 模型写的日记指令：`[日记]`、`[日记 2026-12-10]`、`[日记 昨天]` 都认。
 * 返回 { before, date, body }：before = 前面要回给主人的话，date = 写到哪天（空 = 今天），body = 正文。
 * 没有日记指令返回 null。
 */
export function parseDiaryDirective(raw, now = new Date()) {
  const source = String(raw ?? '');
  const match = source.match(/\[日记(?:\s*([^\]\n]{0,40}))?\]/);
  if (!match) return null;
  const before = source.slice(0, match.index).trim();
  const after = source.slice(match.index + match[0].length);
  const token = String(match[1] ?? '').trim();
  let date = '';
  if (token) {
    // 先看显式日期，再看「昨天 / 前天 / 12月3日」这类说法
    const explicit = token.match(/(\d{4})[-/年](\d{1,2})[-/月](\d{1,2})/);
    if (explicit) {
      const parsed = new Date(Number(explicit[1]), Number(explicit[2]) - 1, Number(explicit[3]));
      if (!Number.isNaN(parsed.getTime())) date = localDate(parsed);
    }
    if (!date) {
      const candidates = diaryDateCandidates(token, now);
      if (candidates.length) date = candidates[candidates.length - 1];
    }
  }
  // 日记只能写到「今天」及以前，未来日期当今天
  if (date && date > localDate(now)) date = localDate(now);
  return { before, date, body: after.trim() };
}

/** 日记正文里的心情标记：[心情:开心] / [心情：累] → { mood, text }。 */
export function extractDiaryMood(raw) {
  const source = String(raw ?? '');
  let mood = '';
  const text = source
    .replace(/\[心情[:：]\s*([^\]]{1,8})\]/g, (_all, value) => {
      if (!mood) mood = String(value).replace(/\s+/g, '').trim();
      return '';
    })
    .trim();
  return { mood: mood.slice(0, 8), text };
}

/** 日记注入块：把那天的日记原文给模型（两个人的都算），提醒它别编。 */
export function diaryBlock(diaries) {
  const items = (diaries ?? []).filter((item) => item && item.text);
  if (items.length === 0) return '';
  const lines = items.map((item) => {
    const [year, month, day] = item.date.split('-').map(Number);
    const label = year + '年' + month + '月' + day + '日';
    const who = item.author === 'pc' ? '主人写的' : '你写的';
    return '【' + label + '的日记 · ' + who + '】\n' + item.text;
  });
  return (
    lines.join('\n\n') +
    '\n（这是你自己那天写的日记。对方提到那天的事，就用里面的细节回应，别编造日记里没有的事。）'
  );
}

/**
 * 这一轮该不该说话。
 * 模型想不出该接什么、或者对方只是收尾（晚安→晚安→晚安），就只回 [Skip]，
 * 插件这边一条消息都不发，别让两个人互相复读。
 */
export function shouldSkipReply(raw) {
  return /\[\s*(?:skip|跳过|不回复|别回)\s*\]/i.test(String(raw ?? ''));
}

/**
 * 每轮都提醒：语音要用 [说:…] 才发得出去。
 * 之前没这条，模型被问「发句语音来听听」就会去翻声音插件 / QQ 分享那些工具，
 * 声音做出来了却送不到聊天窗口，最后只能回一句「语音发不出去」。
 */
export function voiceRuleLine() {
  return (
    '【发语音】想让我用声音说就用 [说:要念的话]，一轮最多一条、20~60 字，写在你想发的位置；' +
    '主人明确要语音（"发句语音""说话听听"）时一定要用 [说:你打算说的那句]，不要只回文字，也不要只用工具。'
  );
}

/** 每轮都提醒：这里是鲸聊的聊天窗口，能发的东西只有这几种。 */
export function channelRuleLine() {
  return (
    '【在哪儿说话】这是鲸聊的聊天窗口，不是 QQ。能发出去的东西只有：直接写文字、[表情:名字]、' +
    '[说:要念的话]（语音）、[图:一句话描述]（现画一张）。' +
    '不要用 QQ、分享、作品登记之类的工具往外发，那些送不到这个聊天里，只会白等。'
  );
}

/** 每轮都提醒：日记随时能写，写哪天的、怎么写。 */
export function diaryRuleLine(now = new Date()) {
  return (
    '【写日记】主人说「写日记 / 记日记 / 记一下 / 记录一下 / 把这个记下来」时，' +
    '先写一句短回复，再写 [日记 ' + localDate(now) + '] 开头（提到昨天、前天就写那天的日期），' +
    '然后是正文：先写 [心情:开心] 这种心情标记（只能从 开心/平静/想你/累/困/难过/生气/兴奋 里挑一个），' +
    '再写 30~120 字，写今天做了什么、心情怎么样。日记不会出现在聊天里，也不用解释。今天是 ' +
    localDate(now) + '。'
  );
}

/** 每轮都跟模型强调一次：什么时候该回、什么时候别回。 */
export function replyRuleLine() {
  return (
    '【回不回】对方第一次说晚安/拜拜这类收尾，要回一句，短的就行；' +
    '他又把同样的话说一遍，就别再接了；' +
    '这轮确实没什么可说、或者你只会重复对方的话，就只输出 [Skip]，一个字都不要发。'
  );
}

/**
 * 收尾语归一化：只有「整句就是一句告别」才算，晚安啦、今天真累晚安 都不算。
 * 用来判断对方是不是在重复同一句收尾——第一次要回，第二次不用回。
 */
export function closingKey(raw) {
  const text = String(raw ?? '')
    .trim()
    .replace(/[\s~～。.!！?？,，、…]+/g, '');
  return /^(晚安|早安|午安|拜拜|再见|88|好梦|睡了|去睡了|我睡了|下线了|明天见)$/.test(text)
    ? text
    : '';
}

/**
 * 按标记出现的位置把回复拆成有序的段：文字段和表情包段。
 * 模型把 [表情:x] 写在句首就先发表情，写在句尾就后发，夹在中间就夹在两条文字中间。
 */
export function planOutgoing(raw) {
  const source = String(raw ?? '');
  const voiceRe = /\[(?:说|语音)[:：]\s*([^\]]+)\]/g;
  const imageRe = /\[(?:图|画)[:：]\s*([^\]]+)\]/g;
  const stickerRe = /\[(?:表情|表情包|sticker)[:：]\s*([^\]]+)\]/g;

  const voice = [...source.matchAll(voiceRe)].map((m) => m[1].trim()).filter(Boolean);
  const image = [...source.matchAll(imageRe)].map((m) => m[1].trim()).filter(Boolean);
  const rest = source.replace(voiceRe, ' ').replace(imageRe, ' ');

  const parts = [];
  let cursor = 0;
  for (const match of rest.matchAll(stickerRe)) {
    const before = rest.slice(cursor, match.index).trim();
    if (before) parts.push({ kind: 'text', text: before });
    const name = (match[1] ?? '').trim();
    if (name) parts.push({ kind: 'sticker', name });
    cursor = match.index + match[0].length;
  }
  const tail = rest.slice(cursor).trim();
  if (tail) parts.push({ kind: 'text', text: tail });
  return { parts, voice, image };
}

/** 从正文里摘出 [说:…] / [图:…] / [表情:…]，返回清理后的文字。 */
/**
 * 发送格式：对齐《NapCat 拟人化》里那套「用具体杀死抽象」的做法。
 *
 * 硬规则（客户端渲染不了、或者一眼 AI 味的东西，一律在这里抹掉）：
 *  1. Markdown 全部清掉——** * # ` [文字](url) > - 这些在聊天窗口里是乱码
 *  2. 动作描写、括号旁白、星号动作清掉
 *  3. 按行拆条；一行太长就在句读处再切一刀
 *  4. 去掉句尾的「。」（聊天里不写句号）
 *  5. 单条不超过 maxChars，整轮不超过 maxBubbles
 */
export function formatOutgoing(raw, options = {}) {
  const maxBubbles = Math.max(1, Math.min(6, Number(options.maxBubbles ?? 3)));
  const maxChars = Math.max(8, Math.min(120, Number(options.maxChars ?? 30)));

  let text = String(raw ?? '');
  // 代码块整段丢掉：聊天里不会有人贴代码块
  text = text.replace(/```[\s\S]*?```/g, ' ');
  // 先清 Markdown 标记（**加粗** 要在这里降级成普通文字）
  text = text.replace(/^\s{0,3}#{1,6}\s*/gm, '');
  text = text.replace(/^\s{0,3}>\s?/gm, '');
  text = text.replace(/^\s{0,3}[-*+]\s+/gm, '');
  text = text.replace(/^\s{0,3}\d{1,2}[.、)]\s+/gm, '');
  text = text.replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1');
  text = text.replace(/\*\*|__|~~/g, '');
  text = text.replace(/`/g, '');
  // 再清动作 / 旁白：*摇头* （小声） [叹气]
  text = text.replace(/\*[^*\n]{1,24}\*/g, ' ');
  text = text.replace(/[（(][^）)\n]{1,30}[）)]/g, ' ');
  text = text.replace(/\[[^\]\n]{1,12}\]/g, ' ');
  text = text.replace(/\s+$/gm, '');

  // 一条里出现空格就说明是两句：空格两边各自成一条气泡，别让空格留在气泡中间
  const rows = text
    .split(/\r?\n/)
    .flatMap((line) => line.trim().split(/\s+/))
    .map((line) => line.trim())
    .filter(Boolean);

  // 一行太长就在句读处切；一行里本来只有一句就不动
  const pieces = [];
  for (const row of rows) {
    if (row.length <= maxChars) {
      pieces.push(row);
      continue;
    }
    const chunks = row
      .split(/(?<=[。！？!?～~…])/)
      .map((part) => part.trim())
      .filter(Boolean);
    if (chunks.length === 0) {
      pieces.push(row.slice(0, maxChars));
      continue;
    }
    let buffer = '';
    for (const chunk of chunks) {
      if ((buffer + chunk).length > maxChars && buffer) {
        pieces.push(buffer);
        buffer = chunk;
      } else {
        buffer += chunk;
      }
    }
    if (buffer) pieces.push(buffer);
  }

  const cleaned = pieces
    .map((line) => line.replace(/[。]+$/, '').replace(/\s{2,}/g, ' ').trim())
    .filter(Boolean);

  if (cleaned.length === 0) return [];
  if (cleaned.length <= maxBubbles) return cleaned.slice(0, maxBubbles);
  // 超了就把尾部并成一条，别把话截断；并的时候不加空格（气泡里不留空格）
  return [...cleaned.slice(0, maxBubbles - 1), cleaned.slice(maxBubbles - 1).join('')];
}

/** 兼容老调用：抹掉 markdown 后按行拆。 */
function toBubbles(raw, maxBubbles) {
  return formatOutgoing(raw, { maxBubbles: maxBubbles ?? 3, maxChars: 30 });
}


/* ---------------- 行为层：制造"不完美" ----------------
 * 拟人感的第一性原理不是"更像人"，而是"不像机器"。
 * 机器有四个特征：有求必应、即时响应、长度均匀、零失误。
 * 下面这几条专门对着这四个特征来。
 */

/** 值不值得回：真人有 5% 的时候就是没看见。 */
export function shouldIgnore(rate, random = Math.random) {
  return random() < Math.max(0, Math.min(0.5, Number(rate) || 0));
}

/** 观望窗口：看到消息先缓一会儿，不是条件反射。 */
export function observeDelay(minMs, maxMs, random = Math.random) {
  const min = Math.max(0, Number(minMs) || 0);
  const max = Math.max(min, Number(maxMs) || 0);
  return Math.round(min + random() * (max - min));
}

/**
 * 故意打错一个字：把相邻两个字换个位置。
 * 只在中段动，不碰开头和结尾；标点、空格、emoji 不碰。
 */
export function applyTypo(text, rate, random = Math.random) {
  const source = String(text ?? '');
  if (source.length < 4) return source;
  if (random() >= Math.max(0, Math.min(0.2, Number(rate) || 0))) return source;
  const chars = [...source];
  const isPlain = (ch) => /[\u4e00-\u9fa5a-zA-Z0-9]/.test(ch);
  const spots = [];
  for (let i = 1; i < chars.length - 2; i += 1) {
    if (isPlain(chars[i]) && isPlain(chars[i + 1]) && chars[i] !== chars[i + 1]) spots.push(i);
  }
  if (spots.length === 0) return source;
  const at = spots[Math.floor(random() * spots.length) % spots.length];
  [chars[at], chars[at + 1]] = [chars[at + 1], chars[at]];
  return chars.join('');
}

/** 发出去又撤回来。 */
export function shouldRecall(rate, random = Math.random) {
  return random() < Math.max(0, Math.min(0.2, Number(rate) || 0));
}

/** 客户端没开时插件只低频重连：2s → 3s → 5s，之后一直 5s 试一次，不刷日志。 */
export function reconnectDelayMs(attempt) {
  const steps = [2000, 3000, 5000];
  const index = Math.max(0, Math.min(steps.length - 1, Math.floor(Number(attempt) || 0)));
  return steps[index];
}

/**
 * 客户端连上后要补写哪天的日记：今天已经过了写日记的点就补今天；
 * 凌晨 5 点前（还没到当天写日记的点）补昨天；其余时间不补。
 */
export function diaryCatchUpDate(now = new Date(), hour = 22, minute = 30) {
  const clock = new Date(now);
  const h = Math.max(0, Math.min(23, Math.floor(Number(hour) || 0)));
  const m = Math.max(0, Math.min(59, Math.floor(Number(minute) || 0)));
  const passedToday = clock.getHours() > h || (clock.getHours() === h && clock.getMinutes() >= m);
  if (passedToday) return localDate(clock);
  if (clock.getHours() < 5) return localDate(clock, -1);
  return '';
}

/**
 * 主动开口的两个前提：客户端一直开着（onlineSince 之后），
 * 并且从「客户端打开 / 最后一条用户消息」算起安静够久。
 */
export function proactiveIdleReady(now, onlineSince, lastUserAt, idleMs) {
  const onlineAt = Number(onlineSince) || 0;
  if (onlineAt <= 0) return false;
  const last = Math.max(onlineAt, Number(lastUserAt) || 0);
  return Number(now) - last >= Math.max(0, Number(idleMs) || 0);
}

/** 主动开口的当日额度。 */
export function canSpeakProactively(state, now, options) {
  const maxPerDay = Math.max(0, Number(options.maxPerDay) || 0);
  if (maxPerDay === 0) return false;
  const sameDay = state.dayKey === new Date(now).toDateString();
  const used = sameDay ? state.count || 0 : 0;
  if (used >= maxPerDay) return false;
  const gap = Math.max(60000, Number(options.minGapMs) || 3600000);
  if (now - (state.lastAt || 0) < gap) return false;
  return true;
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
  // 主机生成的令牌：插件和界面读同一个文件
  function readApiToken() {
    try {
      const { join } = process.getBuiltinModule('node:path');
      const candidates = [
        config.apiTokenFile,
        join(process.env.APPDATA || '', 'WhaleChat', 'api-token'),
        join(process.env.LOCALAPPDATA || '', 'WhaleChat', 'api-token'),
      ].filter(Boolean);
      for (const file of candidates) {
        try {
          const token = process.getBuiltinModule('node:fs').readFileSync(file, 'utf8').trim();
          if (token) return token;
        } catch {
          // 换下一个
        }
      }
    } catch {
      // 读不到就当没有
    }
    return '';
  }
  let apiToken = readApiToken();
  /** 主机可能比插件晚起：第一次请求前再读一次文件。 */
  function refreshToken() {
    if (apiToken) return;
    apiToken = readApiToken();
  }

  const pollMs = Math.max(500, Number(config.pollMs ?? 2000));
  /** 每天几点写日记（本地时间） */
  const diaryHour = Math.min(23, Math.max(0, Number(config.diaryHour ?? 22)));
  const diaryMinute = Math.min(59, Math.max(0, Number(config.diaryMinute ?? 30)));
  /** 日记写完之后通知界面刷新用 */
  let diaryTimer = null;
  /** 客户端连上后等这么久再补写日记：刚打开就关掉的话不花 token。 */
  const diaryCatchUpDelayMs = Math.max(0, Number(config.diaryCatchUpDelayMs ?? 15000));
  /** 主动开口的检查间隔（默认 5 分钟） */
  const proactiveCheckMs = Math.max(1000, Number(config.proactiveCheckMs ?? 5 * 60000));
  /** 客户端（鲸聊桌面端）开着，插件才工作；没开时只低频重连、等它启动。 */
  let hostOnline = false;
  let onlineSince = 0;
  let streamFailures = 0;
  let offlineLogged = false;
  /** 自动补写日记今天试过没有：同一天不重复自动试，省 token */
  const autoDiaryTried = new Set();
  let diaryWriting = false;
  let diaryCatchUpTimer = null;
  /** 正在进行的自动生成（主动开口 / 日记）：客户端一关就取消，别继续烧 token */
  const autoTurns = new Map(); // key -> { controller, sessionId }
  // 发言格式：一轮最多几条、单条最多几个字、条与条之间隔多久
  const maxBubbles = Number(config.maxBubbles ?? 3);
  const maxChars = Number(config.maxChars ?? 30);
  const gapMinMs = Number(config.gapMinMs ?? config.bubbleDelayMs ?? 1200);
  const gapMaxMs = Number(config.gapMaxMs ?? Math.max(gapMinMs, 3000));

  // ---- 行为层旋钮 ----
  const ignoreRate = Number(config.ignoreRate ?? 0.05);
  const observeMinMs = Number(config.observeMinMs ?? 8000);
  const observeMaxMs = Number(config.observeMaxMs ?? 25000);
  const typoRate = Number(config.typoRate ?? 0.03);
  const recallRate = Number(config.recallRate ?? 0.02);
  const proactive = {
    maxPerDay: Number(config.proactiveMaxPerDay ?? 2),
    minGapMs: Number(config.proactiveMinGapMs ?? 3600000),
    idleMs: Number(config.proactiveIdleMs ?? 45 * 60000),
  };
  const proactiveState = { dayKey: '', count: 0, lastAt: 0 };
  const lastUserAt = new Map();
  const showReasoning = config.showReasoning !== false;
  const turnTimeoutMs = Number(config.turnTimeoutMs ?? 120000);
  // 语音：edge-tts（默认晓晓），失败退回系统 SAPI
  const voiceName = String(config.voiceName ?? 'zh-CN-XiaoxiaoNeural');
  const edgeTtsPython = String(config.edgeTtsPython ?? DEFAULT_PYTHON);
  // 画图：默认走免费的 Pollinations，失败退回本地卡片
  const imageWidth = Number(config.imageWidth ?? 768);
  const imageHeight = Number(config.imageHeight ?? 768);
  const imageSource = String(config.imageSource ?? 'pollinations');
  // 语音：用声音插件注册的工具（新版 dsh-voice-studio = voice_studio，旧版 dsh-dfy-voice = dfy_voice）
  // 音色 id 不写死：留空 = 用声音插件里的默认音色；具体音色在桌面「本对话设置」下拉框里选
  const dfyVoiceMode = String(config.dfyVoiceMode || 'gpt');
  const dfyVoiceId = String(config.dfyVoiceId || '');
  const dfyCoverVoiceId = String(config.dfyCoverVoiceId || '');
  const dfyVoiceTimeoutMs = Math.max(30000, Number(config.dfyVoiceTimeoutMs ?? 600000));
  // 语音转写（听懂主人发的语音）：本地 faster-whisper 优先，没装再用 ASR API
  const asrEnabled = config.asrEnabled !== false;
  const asrLanguage = String(config.asrLanguage ?? 'zh');
  const asrPython = String(config.asrPython || '').trim() || defaultAsrPath('venv', 'Scripts', 'python.exe');
  const asrModelDir =
    String(config.asrModelDir || '').trim() || defaultAsrPath('models', 'faster-whisper-small');
  /** 转写环境缺东西只提醒一次，别刷屏 */
  let asrWarned = false;
  const asrTimeoutMs = Math.max(10000, Number(config.asrTimeoutMs ?? 120000));
  const asrApiKey = String(config.asrApiKey ?? process.env.WHALE_ASR_KEY ?? '');
  const asrApiUrl = String(config.asrApiUrl ?? 'https://api.siliconflow.cn/v1/audio/transcriptions');
  const asrApiModel = String(config.asrApiModel ?? 'FunAudioLLM/SenseVoiceSmall');
  // 主人发语音时，回复要不要也录一条语音：off = 只回文字（默认），mirror = 文字 + 语音
  const voiceReplyMode = String(config.voiceReplyMode ?? 'off');
  // 音频文件先挂起等主人的问题，多久没下文就给个回执
  const audioHoldMs = Math.max(20000, Number(config.audioHoldMs ?? 90000));
  /** 声音插件注册的工具：新版叫 voice_studio（dsh-voice-studio），旧版叫 dfy_voice（dsh-dfy-voice），都认 */
  let dfyVoiceTool = null;
  let voiceToolName = '';
  function pickVoiceTool(tools) {
    try {
      const studio = tools?.get?.('voice_studio') ?? null;
      if (studio?.execute) return { tool: studio, name: 'voice_studio' };
      const legacy = tools?.get?.('dfy_voice') ?? null;
      if (legacy?.execute) return { tool: legacy, name: 'dfy_voice' };
    } catch {
      // 工具服务还没准备好
    }
    return null;
  }
  function getVoiceTool() {
    if (dfyVoiceTool?.execute) return dfyVoiceTool;
    const picked = pickVoiceTool(ctx.get?.('tools') ?? null);
    return picked?.tool ?? null;
  }
  function adoptDfyTool(tools) {
    try {
      const picked = pickVoiceTool(tools);
      if (picked) {
        dfyVoiceTool = picked.tool;
        voiceToolName = picked.name;
        logLine('已接上声音插件：' + voiceToolName);
        void pushVoiceOptions();
      }
    } catch (error) {
      logLine('取声音插件工具失败：' + String(error));
    }
  }
  try {
    adoptDfyTool(ctx.get?.('tools') ?? ctx.tools);
  } catch {
    // 还没注册，下面 inject 再试
  }
  try {
    ctx.inject?.(['tools'], (toolsCtx) => adoptDfyTool(toolsCtx?.tools));
  } catch (error) {
    logLine('注入 tools 失败：' + String(error));
  }

  /** 把声音插件里的音色列表报给主机：桌面「本对话设置」的下拉框只列真的装了的音色（模型不上传） */
  let lastVoiceOptions = '';
  async function pushVoiceOptions() {
    if (!hostOnline) return;
    const tool = getVoiceTool();
    if (!tool?.execute) return;
    try {
      const data = await tool.execute({ action: 'voices' }, { signal: AbortSignal.timeout(20000) });
      const voices = Array.isArray(data?.voices)
        ? data.voices
            .filter((item) => item && typeof item.id === 'string' && (item.engine === 'rvc' || item.engine === 'gpt'))
            .map((item) => ({
              id: String(item.id),
              engine: item.engine,
              name: typeof item.name === 'string' && item.name ? item.name : String(item.id),
              available: item.available !== false,
            }))
        : [];
      const payload = {
        voices,
        defaults: {
          rvc: typeof data?.defaults?.rvc === 'string' ? data.defaults.rvc : null,
          gpt: typeof data?.defaults?.gpt === 'string' ? data.defaults.gpt : null,
        },
      };
      const serialized = JSON.stringify(payload);
      if (serialized === lastVoiceOptions) return;
      lastVoiceOptions = serialized;
      await json('/voice-options', { method: 'POST', body: serialized });
      logLine('音色列表已上报：' + voices.filter((item) => item.available).length + ' 个可用');
    } catch (error) {
      logLine('上报音色列表失败：' + String(error));
    }
  }

  /** 客户端连上：恢复自动行为（音色上报、补写日记、主动开口都基于 hostOnline）。 */
  function goOnline() {
    if (hostOnline) return;
    hostOnline = true;
    onlineSince = Date.now();
    streamFailures = 0;
    offlineLogged = false;
    lastVoiceOptions = '';
    logLine('客户端已连接（鲸聊已打开），插件开始工作');
    void pushVoiceOptions();
    scheduleDiaryCatchUp();
  }

  /** 客户端断开 / 没开：进入休眠，取消正在自动生成的内容。 */
  function goOffline(reason = '') {
    if (!hostOnline) return;
    hostOnline = false;
    onlineSince = 0;
    if (diaryCatchUpTimer) {
      clearTimeout(diaryCatchUpTimer);
      diaryCatchUpTimer = null;
    }
    logLine('客户端已关闭（' + (reason || '事件流断开') + '），插件休眠：不主动开口、不写日记，只等重连');
    offlineLogged = true;
    cancelAutonomous();
  }

  /** 取消 DSH 里还在跑的自动 turn（模型生成会继续烧 token）。 */
  function cancelSession(sessionId) {
    if (!sessionId) return;
    try {
      const pending = ctx.sessionController?.cancel?.({ sessionId });
      if (pending && typeof pending.catch === 'function') pending.catch(() => {});
    } catch {
      // 没有 cancel 就算了
    }
  }

  /** 客户端关了：正在写的日记 / 主动开口立刻取消。 */
  function cancelAutonomous() {
    for (const [key, item] of [...autoTurns]) {
      try {
        item.controller?.abort?.(new Error('客户端已关闭'));
      } catch {
        // 取消失败也继续
      }
      cancelSession(item.sessionId);
      autoTurns.delete(key);
    }
  }

  function trackAuto(key, controller) {
    autoTurns.set(key, { controller, sessionId: '' });
  }

  function bindAutoSession(key, sessionId) {
    const item = autoTurns.get(key);
    if (item) item.sessionId = sessionId;
  }

  function untrackAuto(key) {
    autoTurns.delete(key);
  }

  /** 打一次 /health 确认客户端真的还在；自动任务开跑前多一道保险，避免刚关掉还在烧 token。 */
  async function hostAlive() {
    if (!hostOnline) return false;
    try {
      const response = await apiFetch(api + '/health');
      return response.ok;
    } catch {
      return false;
    }
  }

  const sessions = new Map(); // chatId -> sessionId
  const seqs = new Map(); // chatId -> 已处理到的 seq
  const seen = new Map(); // messageId -> 处理时间，防重复
  const turns = new Map(); // sessionId -> { text, done }
  /** 上一轮没发出去的表情包名字：下一轮提醒模型别再点它 */
  let lastStickerFailure = '';
  /** 每个会话上一次已经回过的收尾语（晚安/拜拜…），用来屏蔽来回复读 */
  const lastClosing = new Map();
  let running = false;

  /** 所有打主机的请求都要带令牌。 */
  function apiFetch(input, init) {
    refreshToken();
    const headers = { ...((init && init.headers) || {}) };
    if (apiToken) headers['x-whale-token'] = apiToken;
    return fetch(input, { ...(init || {}), headers });
  }

  async function json(path, init) {
    const response = await apiFetch(api + path, init);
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
    const response = await apiFetch(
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

  /** 调声音插件（voice_studio / dfy_voice）合成一句；拿不到文件就返回 null。 */
  async function dfySynthesize(text, voice) {
    const tool = getVoiceTool();
    if (!tool?.execute) {
      logLine('声音插件还没接上，跳过语音');
      return null;
    }
    try {
      const data = await tool.execute(
        {
          action: 'synthesize',
          text: String(text),
          mode: String(voice?.mode || dfyVoiceMode),
          voice: String(voice?.id || dfyVoiceId || '') || undefined,
          format: 'wav',
        },
        { signal: AbortSignal.timeout(dfyVoiceTimeoutMs) },
      );
      return voiceFromSynthesize(data);
    } catch (error) {
      logLine('声音合成失败：' + String(error));
      return null;
    }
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

  /** 唱歌前确保 liuying 包打了补丁（RVC 缓存 + demucs 模型可配）。 */
  async function ensureSingPatch() {
    try {
      const file = LIUYING_SING.replace('file:///', '');
      const { patchSingFile } = await import('./liuying-patch.mjs');
      const result = patchSingFile(decodeURIComponent(file));
      if (result === 'patched') logLine('已给唱歌流程打上缓存补丁');
    } catch (error) {
      logLine('唱歌补丁没打上：' + String(error).slice(0, 120));
    }
  }

  /** 唱歌：网易云下载 → demucs 分离 → RVC 换成流萤音色。CPU 上好几分钟。 */
  async function singFile(songName) {
    try {
      await ensureSingPatch();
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

  /** 语音时长：优先用合成返回的时长，否则按 WAV 采样率估算。 */
  function voiceDurationMs(made, bytes) {
    if (made?.durationMs > 0) return made.durationMs;
    const rate = Number(made?.sampleRate) || 40000;
    return Math.max(300, Math.round(((bytes - 44) / (rate * 2)) * 1000));
  }

  /** 统一语音入口：走声音插件；voice 不传就用全局配置。 */
  async function makeVoice(text, baseName, voice) {
    void baseName;
    const made = await dfySynthesize(text, voice);
    if (!made) {
      logLine('语音没做出来（声音插件没返回音频）');
      return null;
    }
    return made;
  }

  /** ASR 默认装在 ~/.whale-asr 下（asr/setup.mjs 装的就是这里）。 */
  function defaultAsrPath(...parts) {
    const { homedir } = process.getBuiltinModule('node:os');
    const { join } = process.getBuiltinModule('node:path');
    return join(homedir(), '.whale-asr', ...parts);
  }

  /** 跑本地 whisper：python transcribe.py <文件> --model <目录>，取最后一行 JSON。 */
  function runLocalAsr(file) {
    return new Promise((resolve) => {
      const { existsSync } = process.getBuiltinModule('node:fs');
      const { spawn } = process.getBuiltinModule('node:child_process');
      const { fileURLToPath } = process.getBuiltinModule('node:url');
      let script = '';
      try {
        script = fileURLToPath(new URL('./asr/transcribe.py', import.meta.url));
      } catch {
        script = '';
      }
      if (!script || !existsSync(script) || !existsSync(asrPython) || !existsSync(asrModelDir)) {
        if (!asrWarned) {
          asrWarned = true;
          logLine(
            'ASR 没装好，听不了语音：脚本=' +
              (script || '(空)') +
              ' 存在=' +
              (script ? existsSync(script) : false) +
              ' python=' +
              asrPython +
              ' 模型=' +
              asrModelDir,
          );
        }
        resolve('');
        return;
      }
      let out = '';
      let done = false;
      const child = spawn(asrPython, [script, file, '--model', asrModelDir, '--language', asrLanguage], {
        windowsHide: true,
        // Windows 默认按本地代码页输出，中文 JSON 会乱码 / 解析失败
        env: { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1' },
      });
      const timer = setTimeout(() => {
        try {
          child.kill();
        } catch {
          // 已经退出
        }
      }, asrTimeoutMs);
      child.stdout?.on('data', (chunk) => {
        out += String(chunk);
        if (out.length > 100000) out = out.slice(-100000);
      });
      let err = '';
      child.stderr?.on('data', (chunk) => {
        err += String(chunk);
        if (err.length > 2000) err = err.slice(-2000);
      });
      const finish = (value) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        resolve(value);
      };
      child.on('error', (error) => {
        logLine('ASR 进程起不来：' + String(error).slice(0, 160));
        finish('');
      });
      child.on('close', (code) => {
        const line = out.trim().split('\n').filter(Boolean).pop() ?? '';
        try {
          const value = JSON.parse(line);
          finish(value?.ok ? String(value.text ?? '').trim() : '');
        } catch {
          if (code !== 0 || line === '') logLine('ASR 失败（code=' + code + '）：' + err.slice(-200).replace(/\s+/g, ' '));
          finish('');
        }
      });
    });
  }

  /** 没装本地 whisper 时走 API（硅基流动 SenseVoice，和 QQ 那套同一家）。 */
  async function runApiAsr(file) {
    if (!asrApiKey) return '';
    try {
      const { readFileSync } = process.getBuiltinModule('node:fs');
      const { basename } = process.getBuiltinModule('node:path');
      const bytes = readFileSync(file);
      const form = new FormData();
      form.append('file', new Blob([bytes]), basename(file));
      form.append('model', asrApiModel);
      const response = await apiFetch(asrApiUrl, {
        method: 'POST',
        headers: { authorization: 'Bearer ' + asrApiKey },
        body: form,
        signal: AbortSignal.timeout(asrTimeoutMs),
      });
      const raw = await response.text();
      if (!response.ok) {
        logLine('ASR HTTP ' + response.status + '：' + raw.slice(0, 120));
        return '';
      }
      try {
        const parsed = JSON.parse(raw);
        return String(parsed?.text ?? parsed?.result ?? '').trim();
      } catch {
        return raw.trim().slice(0, 300);
      }
    } catch (error) {
      logLine('ASR 失败：' + String(error).slice(0, 160));
      return '';
    }
  }

  /** 音频文件的说明：告诉模型它先发了段音频、能听出什么。 */
  function audioLeadLine(audio) {
    const name = String(audio?.name ?? '').slice(0, 40) || '音频';
    const seconds = Number(audio?.seconds ?? 0);
    const head = '（主人先发来一个音频文件「' + name + '」' + (seconds > 0 ? '，约 ' + seconds + ' 秒' : '') + '；';
    const spoken = String(audio?.spoken ?? '').trim();
    if (audio?.song || audio?.huge) {
      return head + '听得出是一首歌，我没转写歌词；想让我翻唱就说「翻唱」）\n';
    }
    if (spoken) return head + '机器转写内容是：' + spoken.slice(0, 300) + '）\n';
    return head + '我这边没转出文字，别假装听过里面的内容）\n';
  }

  /** 主人发来的语音 / 音频 → 文字；听不出来返回空串（不许瞎猜）。 */
  async function transcribeAudio(file) {
    if (!asrEnabled || !file) return '';
    const spoken = await runLocalAsr(file);
    if (spoken) return spoken;
    return await runApiAsr(file);
  }

  /** 主人发语音时，回复也录一条语音发回去（只念当轮的文字部分）。 */
  async function sendVoiceMirror(chatId, text) {
    if (voiceReplyMode === 'off') return;
    const clean = String(text ?? '')
      .replace(/\[(?:表情|图|说|语音)[:：][^\]]*\]/g, ' ')
      .trim();
    if (!clean) return;
    try {
      const made = await makeVoice(clean.slice(0, 120), 'whale-mirror-' + Date.now(), voiceFor(chatId));
      if (!made) return;
      const media = await uploadFile(made.file);
      media.durationMs = voiceDurationMs(made, media.size);
      await sendMedia(chatId, media, 'voice');
      logLine('回了一条语音：' + clean.slice(0, 20));
    } catch (error) {
      logLine('回语音失败：' + String(error).slice(0, 160));
    }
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
      const response = await apiFetch(url, { signal: AbortSignal.timeout(90000) });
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
      const made = await makeVoice(text, 'whale-tts-' + Date.now(), voiceFor(chatId));
      if (!made) {
        await reply(chatId, '语音没做出来，等一下再试');
        return true;
      }
      const media = await uploadFile(made.file);
      media.durationMs = voiceDurationMs(made, media.size);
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
    const live = (await currentBehavior(chatId)) ?? {};
    const bubbles = formatOutgoing(text, {
      maxBubbles: Number(live.maxBubbles ?? maxBubbles),
      maxChars: Number(live.maxChars ?? maxChars),
    });
    const typo = Number(live.typoRate ?? typoRate);
    const recall = Number(live.recallRate ?? recallRate);
    const gapMin = Number(live.gapMinMs ?? gapMinMs);
    const gapMax = Number(live.gapMaxMs ?? gapMaxMs);
    for (let index = 0; index < bubbles.length; index += 1) {
      // 打字是需要时间的：条与条之间留 1.2~3 秒，别一次性糊出去
      if (index > 0) await sleep(gapMin + Math.random() * Math.max(200, gapMax - gapMin));
      // 故意打错一个字：完美的文字本身就是破绽
      const outgoing = applyTypo(bubbles[index], typo);
      if (outgoing !== bubbles[index]) logLine('手滑：' + bubbles[index] + ' -> ' + outgoing);
      const sent = await json('/reply', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ chatId, text: outgoing }),
      });
      // 发出去又撤回来
      if (shouldRecall(recall) && sent?.message?.id) {
        const waitRecall = 700 + Math.random() * 1400;
        await sleep(waitRecall);
        try {
          await json('/message/delete', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ id: sent.message.id }),
          });
          logLine('撤回了一条：' + outgoing.slice(0, 20));
        } catch (error) {
          logLine('撤回失败：' + String(error));
        }
      }
    }
    logLine('回复 ' + chatId + '：' + bubbles.join(' / ').slice(0, 80));
  }

  /** 某个会话自己的设置（人设片段 / 拟人行为 / 音色）；没设的项都不在对象里。 */
  function chatSettings(chatId) {
    const chat = chatMeta.get(chatId) ?? {};
    return {
      role: String(chat.role ?? '').trim(),
      behavior: chat.behavior && typeof chat.behavior === 'object' ? chat.behavior : {},
      voice: chat.voice && typeof chat.voice === 'object' ? chat.voice : {},
    };
  }

  /** 本对话实际用的音色：会话里设了就用会话的，否则跟随插件全局配置。 */
  function voiceFor(chatId) {
    const voice = chatSettings(chatId).voice;
    return {
      mode: String(voice.mode || dfyVoiceMode),
      id: String(voice.id || dfyVoiceId || ''),
      coverId: String(voice.coverId || dfyCoverVoiceId || ''),
    };
  }

  // 行为层旋钮：全局设置（设置页滑块）打底，本对话设过的项覆盖它；按会话缓存 10 秒
  const behaviorCache = new Map(); // chatId -> { at, value }
  async function currentBehavior(chatId) {
    const key = String(chatId ?? '');
    const now = Date.now();
    const hit = behaviorCache.get(key);
    if (hit && hit.value && now - hit.at < 10000) return hit.value;
    let global = null;
    try {
      const response = await apiFetch(api + '/behavior');
      if (response.ok) global = await response.json();
    } catch {
      // 读不到就用 yml 里的
    }
    const override = key ? chatSettings(key).behavior : {};
    const merged = { ...(global ?? {}), ...(override ?? {}) };
    const value = global || Object.keys(override ?? {}).length ? merged : null;
    behaviorCache.set(key, { at: now, value });
    return value;
  }

  /** 只取名字：每轮比对用，顺带让「删除后 AI 还在发」这种情况不再出现。 */
  async function fetchStickerNames() {
    try {
      const response = await apiFetch(api + '/stickers');
      if (!response.ok) return null;
      const data = await response.json();
      return (data.stickers ?? []).map((item) => item.name).filter(Boolean);
    } catch {
      return null;
    }
  }

  /** 按名字找表情包（日记配图也用得上）。 */
  async function findSticker(name) {
    try {
      const response = await apiFetch(api + '/stickers');
      if (!response.ok) return null;
      const data = await response.json();
      const list = data.stickers ?? [];
      return (
        list.find((item) => item.name === name) ??
        list.find((item) => item.name.includes(name) || name.includes(item.name)) ??
        null
      );
    } catch {
      return null;
    }
  }

  /** 按名字发表情包。 */
  async function sendStickerByName(chatId, name) {
    try {
      const hit = await findSticker(name);
      if (!hit) {
        logLine('没有这个表情包：' + name);
        // 让下一轮告诉模型：这张已经删了，别再用
        lastStickerFailure = name;
        return false;
      }
      await json('/send-media', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(stickerBody(hit.mediaId, hit.name, chatId)),
      });
      return true;
    } catch (error) {
      logLine('发表情包失败：' + String(error));
      return false;
    }
  }

  /** 读某一天的日记（两个人的都在里面）；读不到返回 null（客户端可能关了）。 */
  async function fetchDiaries(date) {
    try {
      const response = await apiFetch(api + '/diaries?date=' + encodeURIComponent(date));
      if (!response.ok) return null;
      const data = await response.json();
      return Array.isArray(data?.diaries) ? data.diaries : [];
    } catch {
      return null;
    }
  }

  /** 某天写过没有（只算大肥鱼写的）：写过就不再自动补；读不到返回 null。 */
  async function hasDiaryOn(date = localDate()) {
    const list = await fetchDiaries(date);
    if (list === null) return null;
    return list.some((item) => item.author !== 'pc');
  }

  /** 写日记：可以带附件（表情包 / 生成的图 / 文件）和当天心情。 */
  async function postDiary(date, text, media = [], mood = '') {
    const body = String(text ?? '').trim();
    const feeling = String(mood ?? '').trim().slice(0, 8);
    if (!body && media.length === 0 && !feeling) return null;
    try {
      const response = await apiFetch(api + '/diaries', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ date, text: body, media, author: 'dsh', mood: feeling }),
      });
      if (!response.ok) {
        logLine('写日记失败：HTTP ' + response.status);
        return null;
      }
      const data = await response.json();
      logLine('日记写好了：' + date + (feeling ? '（心情 ' + feeling + '）' : '') + '（' + body.length + ' 字）');
      return data?.diary ?? null;
    } catch (error) {
      logLine('写日记失败：' + String(error));
      return null;
    }
  }

  /** 对方提到某天时，把那天的日记（两个人的）捞出来塞进 prompt。 */
  async function diaryContext(userText) {
    const dates = diaryDateCandidates(userText);
    if (dates.length === 0) return '';
    const found = [];
    for (const date of dates.slice(0, 3)) {
      for (const diary of (await fetchDiaries(date)) ?? []) {
        if (diary?.text) found.push(diary);
      }
    }
    return diaryBlock(found);
  }

  /** 日记里的 [表情:] / [图:] → 真的附件。 */
  async function diaryMediaFrom(raw) {
    const parsed = extractDiaryMedia(raw);
    const media = [];
    for (const name of parsed.stickers.slice(0, 3)) {
      const hit = await findSticker(name);
      if (hit) media.push({ mediaId: hit.mediaId, kind: 'sticker', name: hit.name });
    }
    for (const prompt of parsed.images.slice(0, 2)) {
      try {
        const { tmpdir } = process.getBuiltinModule('node:os');
        const { join } = process.getBuiltinModule('node:path');
        const file = join(tmpdir(), 'whale-diary-' + Date.now() + '.jpg');
        if (await makeImage(prompt, file)) {
          const uploaded = await uploadFile(file);
          media.push({ mediaId: uploaded.id, kind: 'image', name: prompt.slice(0, 24), size: uploaded.size });
        }
      } catch (error) {
        logLine('日记配图失败：' + String(error));
      }
    }
    return { text: parsed.text, media };
  }

  /** 拿某天的聊天记录当素材：日记要写「我们今天做了什么」。 */
  async function diaryChatExcerpt(chatId, date) {
    try {
      const response = await apiFetch(api + '/history?chatId=' + encodeURIComponent(chatId) + '&limit=400');
      if (!response.ok) return '';
      const data = await response.json();
      const day = String(date || '');
      const lines = [];
      for (const message of Array.isArray(data?.messages) ? data.messages : []) {
        if (!message || typeof message.ts !== 'number') continue;
        if (localDate(new Date(message.ts)) !== day) continue;
        const text = String(message.payload?.text ?? '').trim();
        const who = message.sender === 'dsh' ? '你' : '主人';
        if (text) lines.push(who + '：' + text.slice(0, 80));
        else if (message.type === 'voice') lines.push(who + '：[语音]');
        else if (message.type === 'sticker') lines.push(who + '：[表情包]');
        else if (message.type === 'image') lines.push(who + '：[图片]');
        else if (message.type !== 'system') lines.push(who + '：[' + message.type + ']');
      }
      if (lines.length === 0) return '';
      const excerpt = lines.join('\n');
      // 一天聊太多就只留最近的一段，别把 prompt 撑爆
      return excerpt.length > 2200 ? excerpt.slice(excerpt.length - 2200) : excerpt;
    } catch {
      return '';
    }
  }

  /**
   * 让模型写某天的日记（默认今天；这天写过就不再写）。
   * 只在客户端开着时做；客户端关了就取消，模型不会再被叫起来生成。
   */
  async function writeDiaryNow(targetDate = localDate(), options = {}) {
    const auto = options?.auto === true;
    const date = /^\d{4}-\d{2}-\d{2}$/.test(String(targetDate)) ? String(targetDate) : localDate();
    if (auto && autoDiaryTried.has(date)) return false;
    if (!hostOnline) {
      logLine('客户端没开，跳过写日记：' + date);
      return false;
    }
    if (diaryWriting) return false;
    diaryWriting = true;
    const controller = new AbortController();
    const autoKey = 'diary';
    trackAuto(autoKey, controller);
    let sessionId = '';
    try {
      const wrote = await hasDiaryOn(date);
      if (wrote === null) {
        logLine('读不到日记本（客户端可能关了），跳过写日记：' + date);
        return false;
      }
      if (wrote) return false;
      if (!hostOnline || controller.signal.aborted) {
        logLine('客户端已关闭，取消写日记：' + date);
        return false;
      }
      const chat =
        chatMeta.get('ai:default') ??
        [...chatMeta.values()].find((item) => item && item.kind === 'ai') ??
        { id: 'ai:default', kind: 'ai', title: '大肥鱼' };
      // 新建会话时把人设带上：否则日记会被当成一个没头没尾的代码任务，模型还可能去翻文件
      const created = !sessions.has(chat.id);
      const basePersona = created ? (await fetchPersona()) || config.persona || DEFAULT_PERSONA : '';
      const excerpt = await diaryChatExcerpt(chat.id, date);
      if (!hostOnline || controller.signal.aborted || !(await hostAlive())) {
        logLine('客户端已关闭，取消写日记：' + date);
        return false;
      }
      if (auto) autoDiaryTried.add(date);
      sessionId = await ensureSession(chat);
      bindAutoSession(autoKey, sessionId);
      const bucket = { text: '', done: false };
      turns.set(sessionId, bucket);
      const isToday = date === localDate();
      await ctx.sessionController.prompt(
        {
          requestId: 'diary-' + Date.now().toString(36),
          sessionId,
          mode: 'queue',
          content: [
            {
              type: 'text',
              text:
                (created && basePersona ? basePersona + '\n\n' : '') +
                '【自动写日记】这是插件在后台自动触发的日记任务，不是和主人聊天。\n' +
                '直接写日记，不要调用任何工具（不要搜索、读取或写入文件、不要运行命令、不要访问网络），不要查资料；\n' +
                '只根据已有对话和下面给出的聊天记录写。下面没有聊天记录，就写今天很安静、没怎么聊天的心情，不要自己去找记录，也别编具体事件。\n' +
                '写' + (isToday ? '今天' : date) + '的日记。\n' +
                '第一行只写心情标记，比如 [心情:开心]（只能从 开心/平静/想你/累/困/难过/生气/兴奋 里挑一个最贴的）。\n' +
                '第二行开始写正文：第一人称，60~120 字，写' + (isToday ? '今天' : '那天') +
                '的心情、我们今天做了什么、吃了什么、遇到的事；下面有聊天记录就参考它，别照抄，也别编记录里没有的事。\n' +
                '只写日记正文：不要称呼主人、不要解释、不要写日期、不要加 [日记] 或任何标记。主人看不到这篇日记。\n' +
                '想配图可以在正文后面加 [表情:名字]（表情包）或 [图:一句话描述]（现画一张），最多各 2 个，不配也行。' +
                (excerpt ? '\n\n【' + (isToday ? '今天' : date) + '和主人的聊天记录（挑能写的写）】\n' + excerpt : ''),
            },
          ],
          clientTimeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        },
        controller.signal,
      );
      const deadline = Date.now() + turnTimeoutMs;
      while (!bucket.done && Date.now() < deadline) {
        if (controller.signal.aborted || !hostOnline) break;
        await sleep(200);
      }
      if (controller.signal.aborted || !hostOnline) {
        logLine('写日记已取消（客户端关闭）：' + date);
        return false;
      }
      if (!bucket.done) {
        // 插件已经不等了，DSH 里这一轮还在跑：取消掉，别让模型继续生成
        cancelSession(sessionId);
        logLine('写日记超时（' + Math.round(turnTimeoutMs / 1000) + ' 秒），已取消模型生成');
        return false;
      }
      const raw = String(bucket.text ?? '').trim();
      if (!raw) {
        logLine('日记没写出来：模型没有返回文本');
        return false;
      }
      // 模型偶尔还是会带 [日记 ...] 或 [心情:...]：这里统一拆掉
      const directive = parseDiaryDirective(raw);
      const bodyText = directive ? directive.body : raw;
      const withMood = extractDiaryMood(bodyText);
      if (!hostOnline || controller.signal.aborted) {
        logLine('写日记已取消（客户端关闭）：' + date);
        return false;
      }
      const withMedia = await diaryMediaFrom(withMood.text);
      if (!hostOnline || controller.signal.aborted) {
        logLine('写日记已取消（客户端关闭）：' + date);
        return false;
      }
      const cleaned = formatOutgoing(withMedia.text, { maxBubbles: 8, maxChars: 200 }).join('\n');
      return Boolean(await postDiary(date, cleaned, withMedia.media, withMood.mood));
    } catch (error) {
      if (controller.signal.aborted || !hostOnline) logLine('写日记已取消（客户端关闭）：' + date);
      else logLine('写日记失败：' + String(error));
      return false;
    } finally {
      untrackAuto(autoKey);
      diaryWriting = false;
      if (sessionId) turns.delete(sessionId);
    }
  }

  /** 每天到点写一篇；客户端没开时到点也跳过，等连上后再看要不要补。 */
  function scheduleDiary() {
    if (diaryTimer) clearTimeout(diaryTimer);
    const now = new Date();
    const next = new Date(now.getFullYear(), now.getMonth(), now.getDate(), diaryHour, diaryMinute, 0, 0);
    if (next.getTime() <= now.getTime()) next.setDate(next.getDate() + 1);
    const delay = next.getTime() - now.getTime();
    diaryTimer = setTimeout(async () => {
      try {
        await writeDiaryNow(undefined, { auto: true });
      } catch (error) {
        logLine('定时写日记失败：' + String(error));
      } finally {
        scheduleDiary();
      }
    }, delay);
    if (typeof diaryTimer.unref === 'function') diaryTimer.unref();
    logLine('下次写日记：' + next.toLocaleString());
  }

  /** 客户端连上后稍等一会儿再补写：刚打开就关掉的话不花 token。 */
  function scheduleDiaryCatchUp() {
    if (diaryCatchUpTimer) clearTimeout(diaryCatchUpTimer);
    diaryCatchUpTimer = null;
    const date = diaryCatchUpDate(new Date(), diaryHour, diaryMinute);
    if (!date) return;
    diaryCatchUpTimer = setTimeout(async () => {
      diaryCatchUpTimer = null;
      if (!hostOnline) return;
      try {
        await writeDiaryNow(date, { auto: true });
      } catch (error) {
        logLine('补写日记失败：' + String(error));
      }
    }, diaryCatchUpDelayMs);
    if (typeof diaryCatchUpTimer.unref === 'function') diaryCatchUpTimer.unref();
  }

  // 主机上存的人格优先：设置页改完马上生效，不用动 yml
  async function fetchPersona() {
    try {
      const response = await apiFetch(api + '/persona');
      if (!response.ok) return '';
      const data = await response.json();
      const text = typeof data?.markdown === 'string' ? data.markdown.trim() : '';
      return text;
    } catch {
      return '';
    }
  }

  async function handle(chat, message, extra = {}) {
    const content = message?.payload?.text;
    if (!content) return;
    if (extra.signal?.aborted || (extra.autoKey && !hostOnline)) {
      if (extra.autoKey) logLine('客户端已关闭，取消自动发言：' + chat.id);
      return;
    }
    if (await handleCommand(chat.id, content)) return;

    // 对方重复同一句收尾：上一句已经回过，这次不再回（晚安→晚安→晚安 的循环断在这里）
    // 只认 6 小时内的重复，隔天再说一次晚安照样要回
    const closing = closingKey(content);
    const previousClosing = lastClosing.get(chat.id);
    if (
      closing &&
      previousClosing &&
      previousClosing.key === closing &&
      Date.now() - previousClosing.at < 6 * 60 * 60 * 1000
    ) {
      logLine('对方重复收尾（' + closing + '），这一轮不回');
      return;
    }
    if (closing) lastClosing.set(chat.id, { key: closing, at: Date.now() });
    else lastClosing.delete(chat.id);

    const created = !sessions.has(chat.id);
    // 新建会话时才拼人格；已经在聊的会话保持原样
    const basePersona = created ? (await fetchPersona()) || config.persona || DEFAULT_PERSONA : '';
    const persona = created ? basePersona : '';
    // 每轮都把最新的表情包清单喂给模型：它不会自己知道主人删了哪张
    const names = await fetchStickerNames();
    const stickerLine = stickerContextLine(names);
    // 这个对话自己的设定（名字下面那段「她是谁」），每轮都带上：改完下一句就生效
    const chatRole = chatSettings(chat.id).role;
    const roleLine = chatRole ? '【本对话设定】' + chatRole.slice(0, 1200) : '';
    const replyLine = replyRuleLine();
    const channelLine = channelRuleLine();
    const voiceLine = voiceRuleLine();
    // 日记随时能写：主人说「写日记」就直接记到对应日期，不用等晚上
    const diaryRule = diaryRuleLine();
    // 对方提到某一天，就把那天的日记一起给模型
    const diaryLine = await diaryContext(content);
    const failureLine = stickerFailureLine(lastStickerFailure);
    lastStickerFailure = '';
    // 主动开口这类自动生成：发 prompt 前再确认一次客户端还在，别对着一台已经关掉的鲸聊烧 token
    if (extra.autoKey && (extra.signal?.aborted || !hostOnline || !(await hostAlive()))) {
      logLine('客户端已关闭，取消自动发言：' + chat.id);
      return;
    }
    const sessionId = await ensureSession(chat);
    if (extra.autoKey) bindAutoSession(extra.autoKey, sessionId);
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
              text:
                (created ? persona + '\n\n' : '') +
                (roleLine ? roleLine + '\n\n' : '') +
                (failureLine ? failureLine + '\n' : '') +
                (replyLine ? replyLine + '\n' : '') +
                (channelLine ? channelLine + '\n' : '') +
                (voiceLine ? voiceLine + '\n' : '') +
                (diaryRule ? diaryRule + '\n' : '') +
                (diaryLine ? diaryLine + '\n\n' : '') +
                (stickerLine ? stickerLine + '\n' : '') +
                (extra?.voice
                  ? '（主人发来 ' + extra.voice.seconds + ' 秒的语音，下面是机器转写，可能有个别字听错）\n'
                  : '') +
                (extra?.audio ? audioLeadLine(extra.audio) : '') +
                '主人说：\n' + content,
            },
          ],
          clientTimeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        },
        extra.signal ?? new AbortController().signal,
      );
      // prompt 正常是整轮结束才返回，这里再兜一会儿
      const deadline = Date.now() + turnTimeoutMs;
      while (!bucket.done && Date.now() < deadline) {
        if (extra.signal?.aborted || (extra.autoKey && !hostOnline)) break;
        await sleep(200);
      }
      if (extra.signal?.aborted || (extra.autoKey && !hostOnline)) {
        logLine('自动发言已取消（客户端关闭）：' + chat.id);
        return;
      }
      if (!bucket.done && extra.autoKey) {
        cancelSession(sessionId);
        logLine('自动发言超时（' + Math.round(turnTimeoutMs / 1000) + ' 秒），已取消生成：' + chat.id);
        return;
      }
      if (!bucket.text.trim()) {
        logLine('这一轮没有收到文本：' + sessionId);
        return;
      }
      // 模型自己写日记（随时都能写）：正文按日期存进日记本，不当聊天消息发出去
      const diary = parseDiaryDirective(bucket.text);
      if (diary) {
        const before = diary.before;
        if (diary.body) {
          const withMood = extractDiaryMood(diary.body);
          const withMedia = await diaryMediaFrom(withMood.text);
          const cleaned = formatOutgoing(withMedia.text, { maxBubbles: 8, maxChars: 200 }).join('\n');
          const date = diary.date || localDate();
          await postDiary(date, cleaned, withMedia.media, withMood.mood);
          if (before) await reply(chat.id, before);
          return;
        }
      }
      // 模型决定这轮不说话：什么都不发
      if (shouldSkipReply(bucket.text)) {
        logLine('这一轮跳过不回复：[Skip]');
        return;
      }
      // 文字和表情包按模型写的顺序发：写在句首就先发，句尾就后发，中间就夹在两条之间
      const plan = planOutgoing(bucket.text);
      // 文字段和表情包段交替发；段与段之间留一点打字时间
      let sentAny = false;
      for (const part of plan.parts) {
        if (part.kind === 'sticker') {
          await sendStickerByName(chat.id, part.name);
          sentAny = true;
          continue;
        }
        if (sentAny) await sleep(280 + Math.random() * 520);
        await reply(chat.id, part.text);
        sentAny = true;
      }
      for (const line of plan.voice) {
        try {
          const { tmpdir } = process.getBuiltinModule('node:os');
          const { join } = process.getBuiltinModule('node:path');
          const made = await makeVoice(line, 'whale-tts-' + Date.now(), voiceFor(chat.id));
          if (made) {
            const media = await uploadFile(made.file);
            media.durationMs = voiceDurationMs(made, media.size);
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
      for (const line of plan.image) {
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
      // 主人是用语音说的：文字发完再补一条语音（不挡后面消息）
      if (extra?.voice) {
        const spokenText = plan.parts
          .filter((part) => part.kind === 'text')
          .map((part) => part.text)
          .join(' ');
        if (spokenText) void sendVoiceMirror(chat.id, spokenText);
      }
    } finally {
      turns.delete(sessionId);
      if (extra.autoKey) untrackAuto(extra.autoKey);
    }
  }

  /** 跟主机打招呼，拿到它的配置；顺便让界面知道插件在线。 */
  async function hello() {
    const response = await apiFetch(api + '/plugin/hello', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'dsh-whale-chat', version: '0.2.2' }),
    });
    if (!response.ok) throw new Error('hello ' + response.status);
    return response.json();
  }

  const chatMeta = new Map();
  /** chatId -> 用户最近发来的音频文件本地路径（用于 /唱 不带参数） */
  const lastAudio = new Map();
  /** chatId -> 刚发来、还没被问题带走的音频（等主人下一句文字） */
  const pendingAudio = new Map();
  /** chatId -> 最后一次翻唱（失败后说「重试」能再来一次） */
  const lastCover = new Map();

  /** 最近一条音频落盘：临时目录会被系统清掉，DSH 重启后也得能接着翻唱。 */
  function inboxPaths() {
    const osMod = process.getBuiltinModule('node:os');
    const pathMod = process.getBuiltinModule('node:path');
    const dir = pathMod.join(osMod.homedir(), '.dsh', 'whale-chat-inbox');
    return { dir, store: pathMod.join(dir, 'last-audio.json') };
  }

  function rememberAudio(chatId, file, name) {
    lastAudio.set(chatId, file);
    try {
      const fsMod = process.getBuiltinModule('node:fs');
      const pathMod = process.getBuiltinModule('node:path');
      const { dir, store } = inboxPaths();
      fsMod.mkdirSync(dir, { recursive: true });
      const ext = pathMod.extname(file) || '.bin';
      const copy = pathMod.join(dir, Date.now().toString(36) + ext);
      fsMod.copyFileSync(file, copy);
      let all = {};
      try {
        all = JSON.parse(fsMod.readFileSync(store, 'utf8'));
      } catch {
        all = {};
      }
      all[chatId] = { file: copy, name: String(name || ''), at: Date.now() };
      fsMod.writeFileSync(store, JSON.stringify(all), 'utf8');
      lastAudio.set(chatId, copy);
    } catch (error) {
      logLine('记住音频失败：' + String(error).slice(0, 120));
    }
  }

  /** 启动时把上次记住的音频捞回来。 */
  function restoreAudio() {
    try {
      const fsMod = process.getBuiltinModule('node:fs');
      const { store } = inboxPaths();
      const all = JSON.parse(fsMod.readFileSync(store, 'utf8'));
      for (const [chatId, item] of Object.entries(all)) {
        const file = String(item?.file ?? '');
        if (file && fsMod.existsSync(file)) lastAudio.set(chatId, file);
      }
      logLine('捞回上次的音频：' + lastAudio.size + ' 条');
    } catch {
      // 没有记录就算了
    }
  }
  restoreAudio();

  /** 待唱队列：一次只跑一首，不挡住聊天 */
  const singQueue = [];
  let singRunning = false;

  function enqueueSing(job) {
    singQueue.push(job);
    void drainSing();
  }

  /** 拟人节奏：5% 概率走神不回；否则先缓 8~25 秒。返回 true 表示这轮不回。 */
  async function humanPause(chat) {
    const live = await currentBehavior(chat?.id);
    const ignore = Number(live?.ignoreRate ?? ignoreRate);
    if (shouldIgnore(ignore)) {
      logLine('这次先不回（' + Math.round(ignore * 100) + '% 概率）');
      return true;
    }
    const wait = observeDelay(
      Number(live?.observeMinMs ?? observeMinMs),
      Number(live?.observeMaxMs ?? observeMaxMs),
    );
    if (wait > 0) {
      logLine('等 ' + Math.round(wait / 1000) + ' 秒再回');
      await sleep(wait);
    }
    return false;
  }

  /**
   * 翻唱进度：扫声音插件的日志（cover uvr start / separate NN% / uvr done / cover done），
   * 把阶段和百分比报给主机，界面上就能在输入框上面显示进度条。
   */
  /** 声音插件的数据目录：新版 dsh-voice-studio 用 ~/.dsh/voice-studio，旧版用 ~/.dsh/dfy-voice */
  function voiceStudioRoot() {
    const fsMod = process.getBuiltinModule('node:fs');
    const osMod = process.getBuiltinModule('node:os');
    const pathMod = process.getBuiltinModule('node:path');
    const home = osMod.homedir();
    const candidates = [pathMod.join(home, '.dsh', 'voice-studio'), pathMod.join(home, '.dsh', 'dfy-voice')];
    for (const dir of candidates) {
      try {
        if (fsMod.existsSync(dir)) return dir;
      } catch {
        // 读不到就试下一个
      }
    }
    return candidates[0];
  }

  function watchCover(taskId, chatId) {
    const fsMod = process.getBuiltinModule('node:fs');
    const osMod = process.getBuiltinModule('node:os');
    const pathMod = process.getBuiltinModule('node:path');
    const logFile =
      String(config.voiceLog || config.dfyVoiceLog || '').trim() ||
      pathMod.join(voiceStudioRoot(), 'logs', 'rvc.log');
    const startedAt = Date.now();
    let offset = 0;
    try {
      offset = fsMod.statSync(logFile).size;
    } catch {
      offset = 0;
    }
    let stopped = false;
    let lastLabel = '';
    let lastPercent = -999;
    const post = (patch) => {
      void json('/task', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ id: taskId, chatId, kind: 'cover', startedAt, ...patch }),
      }).catch(() => undefined);
    };
    const report = (stage, label, value) => {
      const percent = Number.isFinite(value) ? value : -1;
      if (label === lastLabel && percent === lastPercent) return;
      lastLabel = label;
      lastPercent = percent;
      post({ stage, label, percent, status: 'running' });
    };
    post({ stage: 'prepare', label: '准备音频', percent: -1, status: 'running' });
    const timer = setInterval(() => {
      if (stopped) return;
      try {
        const size = fsMod.statSync(logFile).size;
        if (size < offset) offset = 0;
        if (size === offset) return;
        const length = Math.min(size - offset, 256 * 1024);
        const buffer = Buffer.alloc(length);
        const fd = fsMod.openSync(logFile, 'r');
        fsMod.readSync(fd, buffer, 0, length, offset);
        fsMod.closeSync(fd);
        offset += length;
        for (const line of buffer.toString('utf8').split('\n')) {
          const step = parseCoverProgress(line);
          if (step) report(step.stage, step.label, step.percent);
        }
      } catch {
        // 日志读不到就只显示已用时间
      }
    }, 1000);
    if (typeof timer.unref === 'function') timer.unref();
    return {
      stop(status, label) {
        if (stopped) return;
        stopped = true;
        clearInterval(timer);
        void json('/task', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            id: taskId,
            chatId,
            kind: 'cover',
            status,
            label,
            percent: status === 'done' ? 100 : -1,
          }),
        }).catch(() => undefined);
      },
    };
  }

  /** 翻唱：主人发来的歌 → 声音插件的 cover（分离 + 换成本对话选的 RVC 音色）。 */
  async function startCover(chatId, file, name) {
    const fsMod = process.getBuiltinModule('node:fs');
    const osMod = process.getBuiltinModule('node:os');
    const pathMod = process.getBuiltinModule('node:path');
    const tool = getVoiceTool();
    if (!tool?.execute) {
      await replyText(chatId, '翻唱要用的声音插件没接上，等会儿再试').catch(() => undefined);
      return;
    }
    // 声音插件只收工作区 / 自己的数据目录下的文件，先搬过去
    let audioPath = file;
    try {
      const dir = pathMod.join(voiceStudioRoot(), 'uploads');
      fsMod.mkdirSync(dir, { recursive: true });
      const ext = pathMod.extname(file) || '.wav';
      const copy = pathMod.join(dir, 'cover-' + Date.now() + ext);
      fsMod.copyFileSync(file, copy);
      audioPath = copy;
    } catch (error) {
      logLine('翻唱素材复制失败：' + String(error));
    }
    const taskId = 'cover-' + Date.now().toString(36);
    const progress = watchCover(taskId, chatId);
    await replyText(chatId, '好，这段我拿去做翻唱，分离加换声要一会儿，好了发你。').catch(() => undefined);
    try {
      const data = await tool.execute(
        { action: 'cover', audioPath, ...(voiceFor(chatId).coverId ? { voice: voiceFor(chatId).coverId } : {}) },
        { signal: AbortSignal.timeout(Math.max(dfyVoiceTimeoutMs, 30 * 60000)) },
      );
      const made = voiceFromSynthesize(data);
      if (!made) {
        logLine('翻唱没产出音频：' + JSON.stringify(data).slice(0, 200));
        progress.stop('failed', '翻唱没做成');
        await replyText(chatId, '翻唱没做成，分离或者换声那步失败了。').catch(() => undefined);
        return;
      }
      const media = await uploadFile(made.file);
      media.durationMs = voiceDurationMs(made, media.size);
      await sendMedia(chatId, media, 'voice');
      progress.stop('done', '翻唱完成');
      lastCover.delete(chatId);
      logLine('翻唱完成：' + String(name || ''));
    } catch (error) {
      const raw = String(error);
      logLine('翻唱失败：' + raw.slice(0, 200));
      progress.stop('failed', '翻唱失败');
      // 后台引擎被 DSH 重启掐断时只会冒出 fetch failed，别把这种报错甩给主人
      const friendly = /fetch failed|ECONNREFUSED|ECONNRESET|socket hang up|aborted/i.test(raw)
        ? '翻唱的后台服务被掐断了（多半是 DSH 重启或引擎退出），再说一声「翻唱」我重来。'
        : '翻唱到一半出错了：' + raw.slice(0, 60);
      await replyText(chatId, friendly).catch(() => undefined);
      lastCover.set(chatId, { file, name, failedAt: Date.now() });
    }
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
    const response = await apiFetch(api + '/media?id=' + encodeURIComponent(mediaId));
    if (!response.ok) throw new Error('取媒体失败 ' + response.status);
    const bytes = new Uint8Array(await response.arrayBuffer());
    const safe = String(name || mediaId).replace(/[\\/:*?"<>|]/g, '_');
    const file = join(tmpdir(), 'whale-in-' + Date.now() + '-' + safe);
    writeFileSync(file, bytes);
    return file;
  }

  /** 重新拉一次会话列表：新建的 AI 会话就算漏了 conversations 事件，也能接上话。 */
  async function refreshChatMeta() {
    try {
      const meta = await json('/conversations');
      chatMeta.clear();
      for (const chat of meta.conversations ?? []) chatMeta.set(chat.id, chat);
      return true;
    } catch {
      return false;
    }
  }

  async function onMessage(message) {
    try {
      let chat = chatMeta.get(message.chatId);
      if (!chat) {
        // 新建的会话可能建在插件没连上的那几秒：补拉一次列表再决定回不回
        if ((await refreshChatMeta()) && chatMeta.get(message.chatId)) {
          logLine('补拉会话列表，认出 ' + message.chatId);
        }
        chat = chatMeta.get(message.chatId);
      }
      if (!chat || chat.kind !== 'ai') return;
      if (message.sender === 'dsh') return;

      // 主人发来的语音 / 音频：
      //   语音条（对着麦说的）→ 转文字，当成这一轮说的话直接回；
      //   音频文件 → 先转文字挂起来，等主人下一句文字问题一起交给模型（不再自动开唱，想唱就 /唱）。
      if (message.type !== 'text') {
        const payload = message.payload ?? {};
        const name = String(payload.name ?? '');
        if (!isAudioMessage(message) || seen.has(message.id)) return;
        seen.set(message.id, Date.now());
        lastUserAt.set(chat.id, Date.now());
        const durationMs = Number(payload.durationMs ?? 0);
        // 音频文件通常没有 durationMs：不知道就别编一个「约 1 秒」
        const seconds = durationMs > 0 ? Math.max(1, Math.round(durationMs / 1000)) : 0;
        let file = '';
        try {
          file = await fetchMediaFile(payload.mediaId, name || 'audio');
        } catch (error) {
          logLine('取音频失败：' + String(error));
          await replyText(chat.id, '这段音频没取下来，再发一次？').catch(() => undefined);
          return;
        }
        rememberAudio(chat.id, file, name);
        const song = looksLikeSong(payload, name);
        const huge = Number(payload.size ?? 0) > 30 * 1024 * 1024;
        logLine('收到音频 ' + name + (seconds ? '（' + seconds + ' 秒）' : '') + ' -> ' + file);
        // 一首歌（或 100MB 的 FLAC）不做转写：转几分钟也转不出词，还容易超时
        const spoken = song || huge ? '' : await transcribeAudio(file);
        if (spoken) logLine('语音转写：' + spoken.slice(0, 60));
        else if (song || huge) logLine('这段按歌 / 大文件处理，跳过转写');
        else logLine('这段没转出文字（语音）');

        if (isVoiceMessage(message)) {
          // 语音条：听懂了就接着聊；没听懂就老实说
          if (!spoken) {
            logLine('语音没转出文字，直接说没听清');
            await replyText(chat.id, '没听清，你再说一遍？').catch(() => undefined);
            return;
          }
          if (await humanPause(chat)) return;
          await handle(
            chat,
            { ...message, type: 'text', payload: { ...payload, text: spoken } },
            { voice: { seconds, name } },
          );
          return;
        }

        // 音频文件：不抢在主人问题前面说话，先挂起
        const previous = pendingAudio.get(chat.id);
        if (previous?.timer) clearTimeout(previous.timer);
        const entry = { file, spoken, song, huge, name, seconds, payload, at: Date.now(), timer: null };
        entry.timer = setTimeout(() => {
          // 主人一直没接话：给个短回执，别当没收到
          const current = pendingAudio.get(chat.id);
          if (current !== entry) return;
          pendingAudio.delete(chat.id);
          const hint =
            entry.song || entry.huge
              ? '这段是一首歌，想让我翻唱就说一声「翻唱」。'
              : '你发的那段我留下了，想让我做什么？';
          void replyText(chat.id, hint).catch(() => undefined);
        }, audioHoldMs);
        if (typeof entry.timer.unref === 'function') entry.timer.unref();
        pendingAudio.set(chat.id, entry);
        return;
      }
      if (seen.has(message.id)) return;
      seen.set(message.id, Date.now());
      const text = String(message.payload?.text ?? '');
      logLine('收到 ' + chat.id + ' seq=' + message.seq + ' ' + text.slice(0, 40));
      lastUserAt.set(chat.id, Date.now());

      // 指令永远立即执行，不做拟人化处理
      if (!text.startsWith('/')) {
        if (await humanPause(chat)) return;
      }
      // 「翻唱」= 拿刚发来的这段做人声替换，不要丢给模型去聊天
      const retryCover =
        /^(?:重试|再试一次|再试|再来一次|再来吧?)$/.test(text.trim()) &&
        Date.now() - (lastCover.get(chat.id)?.failedAt ?? 0) < 10 * 60 * 1000;
      const wantsCover = (/翻唱|cover/i.test(text) && !/不(?:要|用)?翻唱/.test(text)) || retryCover;
      const coverFile = lastAudio.get(chat.id) ?? lastCover.get(chat.id)?.file;
      if (wantsCover && coverFile) {
        const pending = pendingAudio.get(chat.id);
        if (pending?.timer) clearTimeout(pending.timer);
        pendingAudio.delete(chat.id);
        logLine('翻唱指令：' + coverFile);
        void startCover(chat.id, coverFile, pending?.name ?? '');
        return;
      }

      // 主人上一句发的是音频文件：把转写跟这次的问题一起交给模型
      const held = pendingAudio.get(chat.id);
      if (held) {
        if (held.timer) clearTimeout(held.timer);
        pendingAudio.delete(chat.id);
        logLine('音频跟着这句一起交给模型（' + (held.spoken ? '有转写' : '没转写') + '）');
      }
      await handle(chat, message, held ? { audio: held } : {});
    } catch (error) {
      logLine('处理消息失败：' + String(error));
    }
  }

  /** 订阅主机的 /plugin/events：新消息主动推过来，不用轮询。 */
  async function streamOnce() {
    await refreshChatMeta();
    await hello();
    const response = await apiFetch(api + '/plugin/events', { headers: { accept: 'text/event-stream' } });
    if (!response.ok || !response.body) throw new Error('events ' + response.status);
    logLine('已连上主机事件流 ' + api + '/plugin/events');
    goOnline();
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
          else if (event.type === 'conversations') {
            // 会话设置改了就更新缓存，下一条消息立刻按新的来
            const list = event.data?.conversations ?? [];
            if (Array.isArray(list)) {
              chatMeta.clear();
              for (const chat of list) chatMeta.set(chat.id, chat);
            }
          }
        }
      }
    }
  }

  async function streamLoop() {
    for (;;) {
      let reason = '事件流结束';
      try {
        await streamOnce();
      } catch (error) {
        reason = String(error);
      }
      // SSE 断了 = 客户端关了或 DSH 重启：立刻休眠，别在后台继续自动生成
      goOffline(reason);
      if (!offlineLogged) {
        logLine('客户端没开（' + reason + '），等它启动后自动重连');
        offlineLogged = true;
      }
      await sleep(reconnectDelayMs(streamFailures));
      streamFailures += 1;
    }
  }

  /** 主动开口：客户端开着、安静够久了，才可能自己说一句（有额度、有冷却）。 */
  async function proactiveLoop() {
    if (proactive.maxPerDay <= 0) return;
    for (;;) {
      await sleep(proactiveCheckMs);
      if (!hostOnline) continue;
      try {
        const now = Date.now();
        const dayKey = new Date(now).toDateString();
        if (proactiveState.dayKey !== dayKey) {
          proactiveState.dayKey = dayKey;
          proactiveState.count = 0;
        }
        const live = (await currentBehavior()) ?? {};
        const settings = {
          maxPerDay: Number(live.proactiveMaxPerDay ?? proactive.maxPerDay),
          minGapMs: Number(live.proactiveMinGapMs ?? proactive.minGapMs),
          idleMs: Number(live.proactiveIdleMs ?? proactive.idleMs),
        };
        if (!hostOnline || !canSpeakProactively(proactiveState, now, settings)) continue;
        for (const chat of chatMeta.values()) {
          if (chat.kind !== 'ai') continue;
          if (!hostOnline) break;
          // 安静时间从「客户端这次打开」或「最后一条用户消息」里更晚的那个算起：
          // 客户端刚打开不算已经安静很久，免得一开就自动说话、白花 token。
          const last = lastUserAt.get(chat.id) ?? 0;
          if (!proactiveIdleReady(now, onlineSince, last, settings.idleMs)) continue;
          // 有由头才开口：给时间节点当证据卡，没有就少说
          const clock = new Date(now);
          const hour = clock.getHours();
          const slot =
            hour >= 7 && hour < 11 ? '早上' : hour >= 12 && hour < 14 ? '中午' : hour >= 21 || hour < 1 ? '晚上' : '下午';
          const nudge =
            '(没人说话。你可以主动开一句，' + slot + '这个由头，15 字以内，直接说，不要调用任何工具，' +
            '不要提这条提醒本身，不要编造没发生的事。不想说就只回一个「……」。)';
          const controller = new AbortController();
          const autoKey = 'proactive';
          trackAuto(autoKey, controller);
          logLine('主动开口：' + chat.id);
          try {
            await handle(chat, { payload: { text: nudge } }, { signal: controller.signal, autoKey });
          } finally {
            untrackAuto(autoKey);
          }
          proactiveState.count += 1;
          proactiveState.lastAt = Date.now();
          break;
        }
      } catch (error) {
        if (!hostOnline) logLine('主动开口已取消（客户端关闭）');
        else logLine('主动发言失败：' + String(error));
      }
    }
  }

  // 日记：排好每天 22:30 的定时任务；补写只在客户端连上后做（见 goOnline）
  scheduleDiary();
  void streamLoop();
  void proactiveLoop();
  // 音色列表：客户端连上后先报一次，之后每 2 分钟看看有没有新增/删除（注册新音色后下拉框能自己更新）
  const voiceTimer = setInterval(() => {
    void pushVoiceOptions();
  }, 120000);
  if (typeof voiceTimer.unref === 'function') voiceTimer.unref();
  logLine('鲸聊插件已启动，插件端口=' + api + '；客户端没开时休眠，只等重连');
}