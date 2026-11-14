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

export function apply(ctx, config = {}) {
  const api = String(config.api ?? 'http://127.0.0.1:47802').replace(/\/$/, '');
  const pollMs = Number(config.pollMs ?? 2000);
  const maxBubbles = Number(config.maxBubbles ?? 12);
  const bubbleDelayMs = Number(config.bubbleDelayMs ?? 900);
  const showReasoning = config.showReasoning !== false;

  /** chatId -> { sessionId, seq } */
  const chats = new Map();
  /** sessionId -> { text, reasoning } */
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
      if (typeof payload !== 'string' || !payload) return;
      if (/reason|think/i.test(type)) bucket.reasoning += payload;
      else if (/final|text|assistant|message|result/i.test(type)) bucket.text += payload;
    } catch (error) {
      logLine('session/event 处理失败：' + String(error));
    }
  });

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
    const sessionId = await ensureSession(chat);
    turns.set(sessionId, { text: '', reasoning: '' });
    try {
      await ctx.sessionController.prompt(
        {
          requestId: 'whale-' + Date.now().toString(36),
          sessionId,
          mode: 'queue',
          content,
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
        logLine('这一轮没有收到文本：' + sessionId);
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
