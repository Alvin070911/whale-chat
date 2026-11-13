#!/usr/bin/env node
/**
 * 鲸聊 ↔ DeepSeek Harness 桥。
 *
 * 盯着鲸聊里所有 AI 会话：手机发来一条消息就交给
 * dsh --profile headless "..." 跑一次，把回答写回同一个会话。
 *
 * 用法：
 *   set DEEPSEEK_API_KEY=sk-...    (PowerShell: $env:DEEPSEEK_API_KEY="sk-...")
 *   node plugins/dsh-whale-chat/bridge.mjs
 *
 * 环境变量：WHALE_API / WHALE_STATE / DSH_PROFILE / WHALE_TIMEOUT
 */
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';

const API = process.env.WHALE_API ?? 'http://127.0.0.1:47802';
const STATE_FILE = process.env.WHALE_STATE ?? './whale-bridge-state.json';
const PROFILE = process.env.DSH_PROFILE ?? 'headless';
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

function runDsh(prompt) {
  return new Promise((resolve, reject) => {
    const child = spawn('dsh', ['--profile', PROFILE, prompt], {
      shell: true,
      windowsHide: true,
    });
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
      const text = out.trim();
      if (code === 0 && text) {
        resolve(text);
      } else {
        reject(new Error(err.trim() || ('dsh 退出码 ' + code)));
      }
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
        const answer = await runDsh(buildPrompt(conversation, text));
        console.log('[' + conversation.title + '] 回复：' + answer.slice(0, 60));
        await postJson(API + '/reply', { chatId: conversation.id, text: answer });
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
