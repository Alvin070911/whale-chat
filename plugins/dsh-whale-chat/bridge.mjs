#!/usr/bin/env node
/**
 * 鲸聊 ↔ DeepSeek Harness 桥（拟人版）。
 *
 * - 人设：plugins/dsh-whale-chat/persona/dafeiyu.md（可用 WHALE_PERSONA 指定别的）
 * - 只发正文：剥 markdown、去掉思考块，最多拆成 4 条气泡，间隔随机
 * - 思考过程单独放 reasoning 字段（聊天里折叠显示），绝不当消息发出去
 */
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync, existsSync, appendFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));

// 支持脚本旁边的 bridge.env（KEY=VALUE）
const envFile = process.env.WHALE_ENV ?? join(here, 'bridge.env');
if (existsSync(envFile)) {
  for (const line of readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    const value = trimmed.slice(eq + 1).trim().replace(/^["']|["']$/g, '');
    if (!process.env[key]) process.env[key] = value;
  }
}

const API = process.env.WHALE_API ?? 'http://127.0.0.1:47802';
const STATE_FILE = process.env.WHALE_STATE ?? './whale-bridge-state.json';
const DSH_BIN = process.env.DSH_BIN ?? 'dsh';
// 不认 DSH_PROFILE：那是 DSH 自己的变量，从 DSH 里启动桥时会污染成 desktop
const PROFILE = process.env.WHALE_PROFILE ?? 'headless';
const EXTRA_ARGS = (process.env.DSH_ARGS ?? '').split(' ').filter(Boolean);
const USE_JSON = process.env.WHALE_JSON === '1';
const SHOW_REASONING = process.env.WHALE_SHOW_REASONING !== '0';
const MAX_BUBBLES = Number(process.env.WHALE_MAX_BUBBLES ?? 4);
const TIMEOUT_MS = Number(process.env.WHALE_TIMEOUT ?? 180000);

const personaPath = process.env.WHALE_PERSONA ?? join(here, 'persona', 'dafeiyu.md');
const PERSONA = existsSync(personaPath)
  ? readFileSync(personaPath, 'utf8').trim()
  : '你是大肥鱼，说话短、口语，别像助手。';

const state = existsSync(STATE_FILE)
  ? JSON.parse(readFileSync(STATE_FILE, 'utf8').replace(/^\uFEFF/, ''))
  : {};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function saveState() {
  writeFileSync(STATE_FILE, JSON.stringify(state, null, 2));
}

async function getJson(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error('GET ' + url + ' -> ' + res.status);
  return res.json();
}

async function postJson(url, body) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error('POST ' + url + ' -> ' + res.status);
  return res.json();
}

function buildPrompt(conversation, text) {
  const role = (conversation.role ?? '').trim();
  const parts = [PERSONA];
  if (role) parts.push('【这个会话的补充设定】\n' + role);
  parts.push('对方（主人，正在用手机鲸聊）刚刚说：\n' + text);
  parts.push('直接回话。不要解释，不要复述，不要写「大肥鱼：」。');
  return parts.join('\n\n');
}

/** 只留正文：去 markdown、去思考块、按空行/长度切成气泡。 */
export function toBubbles(raw) {
  let text = String(raw ?? '').trim();
  text = text.replace(/```[\s\S]*?```/g, ' ');
  text = text.replace(/^\s*#{1,6}\s*/gm, '');
  text = text.replace(/\*\*|__|\*/g, '');
  text = text.replace(/^\s*[-+*]\s+/gm, '');
  text = text.replace(/^\s*\d+[.)]\s+/gm, '');
  text = text.replace(/`/g, '');
  text = text
    .split(/\r?\n/)
    .filter((line) => !/^\s*(思考|推理|分析|thinking|reasoning)[:：]/i.test(line))
    .join('\n');

  const paras = text
    .split(/\n\s*\n/)
    .map((s) => s.replace(/\s+/g, ' ').trim())
    .filter(Boolean);

  const bubbles = [];
  for (const para of paras) {
    let rest = para;
    while (rest.length > 30) {
      const window = rest.slice(0, 30);
      let cut = Math.max(
        window.lastIndexOf('，'),
        window.lastIndexOf('。'),
        window.lastIndexOf('！'),
        window.lastIndexOf('？'),
        window.lastIndexOf(' '),
      );
      if (cut < 8) cut = 29;
      bubbles.push(rest.slice(0, cut + 1).trim());
      rest = rest.slice(cut + 1).trim();
    }
    if (rest) bubbles.push(rest);
  }
  return bubbles.filter(Boolean).slice(0, MAX_BUBBLES);
}

function parseEvents(raw) {
  let reasoning = '';
  let answer = '';
  let sessionId = '';
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed.startsWith('{')) continue;
    let event;
    try {
      event = JSON.parse(trimmed);
    } catch {
      continue;
    }
    const type = String(event.type ?? event.kind ?? '');
    if (type === 'session' && typeof event.sessionId === 'string') {
      sessionId = event.sessionId;
      continue;
    }
    const payload = event.delta ?? event.text ?? event.content ?? event.message ?? '';
    if (typeof payload !== 'string') continue;
    if (/reason|think/i.test(type)) reasoning += payload;
    else if (/final|answer|assistant|message|result/i.test(type)) answer += payload;
  }
  return { reasoning: reasoning.trim(), answer: answer.trim(), sessionId };
}

function runDsh(prompt, sessionId) {
  return new Promise((resolve, reject) => {
    const args = ['--profile', PROFILE];
    if (USE_JSON) args.push('--json');
    if (sessionId) args.push('--session-id', sessionId);
    args.push(...EXTRA_ARGS, prompt);
    if (process.env.WHALE_DEBUG) {
      try {
        appendFileSync(process.env.WHALE_DEBUG, 'ARGS ' + JSON.stringify(args.slice(0, 4)) + ' promptLen=' + prompt.length + '\n');
      } catch {}
    }
    const child = spawn(DSH_BIN, args, { shell: true, windowsHide: true });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error('dsh 超时'));
    }, TIMEOUT_MS);

    child.stdout.on('data', (d) => (out += d.toString()));
    child.stderr.on('data', (d) => (err += d.toString()));
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0) {
        reject(new Error(err.trim() || 'dsh 退出码 ' + code));
        return;
      }
      if (USE_JSON) {
        const parsed = parseEvents(out);
        if (parsed.answer) {
          resolve(parsed);
          return;
        }
        reject(new Error(err.trim() || 'dsh 没有输出'));
        return;
      }
      const text = out.trim();
      if (!text) {
        reject(new Error(err.trim() || 'dsh 没有输出'));
        return;
      }
      resolve({ reasoning: '', answer: text, sessionId: '' });
    });
  });
}

/** 老版本状态文件里存的是数字（seq），这里兼容迁移。 */
function chatState(id) {
  const current = state[id];
  if (typeof current === 'number') {
    state[id] = { seq: current, session: '' };
    return state[id];
  }
  if (!current || typeof current !== 'object') {
    state[id] = { seq: 0, session: '' };
  }
  return state[id];
}

/** 带会话记忆地问一句：session 失效就退回新会话。 */
async function ask(conversation, text) {
  const entry = chatState(conversation.id);
  const prompt = buildPrompt(conversation, text);
  let reply;
  if (entry.session) {
    try {
      reply = await runDsh(prompt, entry.session);
    } catch (error) {
      console.warn('[' + conversation.title + '] 会话失效，重开：' + error.message);
      entry.session = '';
      reply = await runDsh(prompt);
    }
  } else {
    reply = await runDsh(prompt);
  }
  if (reply.sessionId) entry.session = reply.sessionId;
  saveState();
  return reply;
}

async function tick() {
  if (process.env.WHALE_DEBUG) process.stderr.write('tick start\n');
  const data = await getJson(API + '/conversations');
  if (process.env.WHALE_DEBUG) process.stderr.write('chats ' + (data.conversations ?? []).length + '\n');
  const aiChats = (data.conversations ?? []).filter((c) => c.kind === 'ai');

  for (const conversation of aiChats) {
    const entry = chatState(conversation.id);
    const url = API + '/messages?chatId=' + encodeURIComponent(conversation.id) +
      '&after=' + entry.seq + '&wait=0';
    const result = await getJson(url);
    const messages = result.messages ?? [];
    if (process.env.WHALE_DEBUG) process.stderr.write('poll ' + url + ' -> ' + messages.length + '\n');

    for (const message of messages) {
      entry.seq = message.seq;
      saveState();
      // 自己发的不回，系统提示也不回
      if (message.sender === 'dsh' || message.type === 'system') continue;
      if (message.type !== 'text') continue;
      const text = message.payload && message.payload.text;
      if (!text) continue;

      if (process.env.WHALE_DEBUG) {
        try { appendFileSync(process.env.WHALE_DEBUG, 'DBG ' + message.seq + ' ' + message.sender + ' ' + message.type + '\n'); } catch {}
      }
      console.log('[' + conversation.title + '] 收到：' + text);
      try {
        const reply = await ask(conversation, text);
        const bubbles = toBubbles(reply.answer);
        if (bubbles.length === 0) throw new Error('回复是空的');
        console.log('[' + conversation.title + '] 回复：' + bubbles.join(' / '));

        await sleep(800 + Math.random() * 1500);
        for (let i = 0; i < bubbles.length; i++) {
          if (i > 0) await sleep(600 + Math.random() * 2200);
          await postJson(API + '/reply', {
            chatId: conversation.id,
            text: bubbles[i],
            ...(i === 0 && SHOW_REASONING && reply.reasoning ? { reasoning: reply.reasoning } : {}),
          });
        }
      } catch (error) {
        console.error('[' + conversation.title + '] 失败：' + error.message);
        await postJson(API + '/reply', {
          chatId: conversation.id,
          text: '（DSH 这次没接上：' + error.message + '）',
        }).catch(() => {});
      }
    }
  }
}

async function main() {
  console.log('鲸聊 ↔ DSH 桥已启动，监听', API);
  console.log('人设：', personaPath);
  if (!process.env.DEEPSEEK_API_KEY) {
    console.warn('提示：headless profile 需要 DEEPSEEK_API_KEY，没设的话每条都会失败。');
  }
  for (;;) {
    try {
      await tick();
    } catch (error) {
      console.error('轮询失败：', error.message);
    }
    await new Promise((r) => setTimeout(r, 2000));
  }
}

main();
