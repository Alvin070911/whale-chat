import { readFileSync } from 'node:fs';

// 图标/布局关键样式：被截断时立刻失败，避免「界面上少了一块」悄悄发版
const REQUIRED = [
  '.rail-indicator',
  '.rail-tab.on .rail-icon',
  '.pane-list.spring',
  '.feed-row',
  '.settings-page',
  '.device-row',
  '.msg-sender',
  '.settings-row',
  '.profile-hero',
  '.call-btn.hangup',
];

const file = new URL('../src/styles.css', import.meta.url);
const text = readFileSync(file, 'utf8');
const missing = REQUIRED.filter((selector) => !text.includes(selector));
const open = (text.match(/{/g) ?? []).length;
const close = (text.match(/}/g) ?? []).length;
if (open !== close) {
  console.error('[css] 花括号不配对: { = ' + open + ' } = ' + close);
  process.exit(1);
}
if (missing.length) {
  console.error('[css] 缺少关键样式: ' + missing.join(', '));
  process.exit(1);
}
console.log('[css] ok, ' + text.split('\n').length + ' 行');