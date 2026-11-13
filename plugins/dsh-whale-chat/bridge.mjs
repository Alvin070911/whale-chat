#!/usr/bin/env node
/**
 * 鲸聊 ↔ DeepSeek Harness 桥。
 *
 * 盯着鲸聊里所有 AI 会话：手机发来一条消息就交给
 * dsh --profile headless "..." 跑一次，把回答（以及能拿到的思考过程）写回同一个会话。
 *
 * 用法：
 *   $env:DEEPSEEK_API_KEY = "sk-..."
 *   node plugins/dsh-whale-chat/bridge.mjs
 *
 * 环境变量：
 *   WHALE_API       本地 API，默认 http://127.0.0.1:47802
 *   WHALE_STATE     游标文件，默认 ./whale-bridge-state.json
 *   DSH_BIN         dsh 可执行文件，默认 dsh（测试时可以指到假的脚本）
 *   DSH_PROFILE     profile，默认 headless
 *   DSH_ARGS        额外参数，空格分隔
 *   WHALE_JSON      设成 1 时用 --json 事件流，能顺带拿到思考过程
 *   WHALE_TIMEOUT   单次等待上限毫秒，默认 180000
 */
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// 支持在脚本旁边放一个 bridge.env（KEY=VALUE），省得每次开终端都 export。
const here = dirname(fileURLToPath(import.meta.url));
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
const PROFILE = process.env.DSH_PROFILE ?? 'headless';
const EXTRA_ARGS = (process.env.DSH_ARGS ?? '').split(' ').filter(Boolean);
const USE_JSON = process.env.WHALE_JSON === '1';
const TIMEOUT_MS = Number(process.env.WHALE_TIMEOUT ?? 180000);

const state = existsSync(STATE_FILE)
  ? JSON.parse(readFileSync(STATE_FILE, 'utf8'))
  : {};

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
  const title = conversation.title ?? 'AI';
  const persona = role
    ? '你在扮演「' + title + '」。角色设定：' + role
    : '你是「' + title + '」。';
  return [
    persona,
    '',
    '下面是对方（通过手机鲸聊）发来的消息，请用符合角色的自然口吻回复，控制在三句话以内，不要解释你是谁：',
    '',
    text,
  ].join('\n');
}

/** 从 --json 事件流里尽量抠出思考过程与最终回答。 */
function parseEvents(raw) {
  let reasoning = '';
  let answer = '';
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
    const payload = event.delta ?? event.text ?? event.content ?? event.message ?? '';
    if (typeof payload !== 'string') continue;
    if (/reason|think/i.test(type)) {
      reasoning += payload;
    } else if (/final|answer|assistant|message|result/i.test(type)) {
      answer += payload;
    }
  }
  return { reasoning: reasoning.trim(), answer: answer.trim() };
}

function runDsh(prompt) {
  return new Promise((resolve, reject) => {
    const args = ['--profile', PROFILE];
    if (USE_JSON) args.push('--json');
    args.push(...EXTRA_ARGS, prompt);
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
      }
      const text = out.trim();
      if (!text) {
        reject(new Error(err.trim() || 'dsh 没有输出'));
        return;
      }
      resolve({ reasoning: '', answer: text });
    });
  });
}

async function tick() {
  const data = await getJson(API + '/conversations');
  const aiChats = (data.conversations ?? []).filter((c) => c.kind === 'ai');

  for (const conversation of aiChats) {
    const after = state[conversation.id] ?? 0;
    const url = API + '/messages?chatId=' + encodeURIComponent(conversation.id) +
      '&from=mobile&after=' + after + '&wait=0';
    const result = await getJson(url);
    const messages = result.messages ?? [];

    for (const message of messages) {
      state[conversation.id] = message.seq;
      saveState();
      if (message.type !== 'text') continue;
      const text = message.payload && message.payload.text;
      if (!text) continue;

      console.log('[' + conversation.title + '] 收到：' + text);
      try {
        const reply = await runDsh(buildPrompt(conversation, text));
        console.log('[' + conversation.title + '] 回复：' + reply.answer.slice(0, 60));
        await postJson(API + '/reply', {
          chatId: conversation.id,
          text: reply.answer,
          ...(reply.reasoning ? { reasoning: reply.reasoning } : {}),
        });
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
