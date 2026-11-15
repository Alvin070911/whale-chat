import WebSocket from 'ws';
import { WhaleIdentity, deriveSessionSecret, SecureChannel } from '@whale/protocol';

const API = process.env.WHALE_API || 'http://127.0.0.1:47802';
const steps = [];
function ok(name, detail = '') { steps.push({ name, ok: true, detail }); console.log('  ✓ ' + name + (detail ? ' — ' + detail : '')); }
function fail(name, detail = '') { steps.push({ name, ok: false, detail }); console.log('  ✗ ' + name + (detail ? ' — ' + detail : '')); }

async function main() {
  console.log('鲸聊回归测试 @ ' + API);

  const health = await (await fetch(API + '/health')).json();
  if (!health.ok) throw new Error('主机没起来');
  ok('主机在线', 'ws=' + health.cursor + ' 插件=' + (health.pluginOnline ? '在线' : '离线'));

  const begin = await (await fetch(API + '/pair/begin', { method: 'POST' })).json();
  if (!begin.token) throw new Error('拿不到配对码');
  ok('生成配对码', begin.host + ':' + begin.port);

  const identity = WhaleIdentity.generate();
  const ws = new WebSocket('ws://' + begin.host + ':' + begin.port);
  const deviceId = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('配对超时')), 15000);
    ws.on('open', () => {
      ws.send(JSON.stringify({ v: 1, type: 'pair.request', body: { token: begin.token, deviceName: '冒烟测试机', devicePublicKey: identity.publicKeyBase64 } }));
    });
    ws.on('message', (raw) => {
      const frame = JSON.parse(raw.toString());
      if (frame.type === 'pair.ok') { clearTimeout(timer); resolve(frame.body.deviceId); }
      if (frame.type === 'error') { clearTimeout(timer); reject(new Error(JSON.stringify(frame.body))); }
    });
    ws.on('error', reject);
  });
  ok('完成配对握手', deviceId);

  const devices = await (await fetch(API + '/devices')).json();
  const mine = devices.devices.find((d) => d.deviceId === deviceId);
  mine ? ok('设备列表里有它', devices.devices.length + ' 台') : fail('设备列表里找不到新设备');

  const text = '冒烟测试 ' + new Date().toISOString().slice(11, 19);
  const sent = await (await fetch(API + '/send', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text }) })).json();
  sent.ok || sent.message ? ok('发送消息') : fail('发送失败', JSON.stringify(sent));

  const history = await (await fetch(API + '/history?limit=20')).json();
  const found = history.messages.some((m) => (m.text || m.payload?.text || '').includes(text));
  found ? ok('历史里查得到') : fail('历史里没有这条');

  const exported = await (await fetch(API + '/export?format=txt')).text();
  exported.includes(text) ? ok('导出包含新消息', exported.length + ' 字节') : fail('导出里没有');

  const logs = await (await fetch(API + '/logs?tail=20')).json();
  logs.lines.length > 0 ? ok('日志可读', logs.lines.length + ' 行') : fail('日志为空');

  ws.close();
  const revoked = await (await fetch(API + '/unpair', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ deviceId }) })).json();
  const after = revoked.devices?.some((d) => d.deviceId === deviceId);
  after ? fail('解除后设备还在') : ok('测试设备已解除');

  const failed = steps.filter((s) => !s.ok);
  console.log('');
  console.log(failed.length === 0 ? '全部通过（' + steps.length + ' 项）' : failed.length + ' 项失败');
  process.exit(failed.length === 0 ? 0 : 1);
}

main().catch((error) => { console.error('回归失败：' + error.message); process.exit(1); });