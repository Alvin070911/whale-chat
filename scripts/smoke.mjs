import WebSocket from 'ws';
import { WhaleIdentity, deriveSessionSecret, SecureChannel } from '@whale/protocol';

const API = process.env.WHALE_API || 'http://127.0.0.1:47802';
const steps = [];
const ok = (name, detail = '') => { steps.push({ name, ok: true }); console.log('  ✓ ' + name + (detail ? ' — ' + detail : '')); };
const fail = (name, detail = '') => { steps.push({ name, ok: false }); console.log('  ✗ ' + name + (detail ? ' — ' + detail : '')); };
const json = async (path, init) => (await fetch(API + path, init)).json();
const post = (path, body) => json(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body ?? {}) });
const patch = (path, body) => json(path, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body ?? {}) });

async function pairDevice(name) {
  const begin = await post('/pair/begin');
  const identity = WhaleIdentity.generate();
  const ws = new WebSocket('ws://' + begin.host + ':' + begin.port);
  const deviceId = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('配对超时')), 15000);
    ws.on('open', () => ws.send(JSON.stringify({ v: 1, type: 'pair.request', body: { token: begin.token, deviceName: name, devicePublicKey: identity.publicKeyBase64 } })));
    ws.on('message', (raw) => {
      const frame = JSON.parse(raw.toString());
      if (frame.type === 'pair.ok') { clearTimeout(timer); resolve({ deviceId: frame.body.deviceId, identity, begin, ws }); }
      if (frame.type === 'error') { clearTimeout(timer); reject(new Error(JSON.stringify(frame.body))); }
    });
    ws.on('error', reject);
  });
  return { ...deviceId, begin };
}

async function main() {
  console.log('鲸聊回归测试 @ ' + API);
  const health = await json('/health');
  health.ok ? ok('主机在线', 'ws 进度=' + health.cursor) : fail('主机没起来');

  // ---- 未配对设备应被拒 ----
  {
    const begin = await post('/pair/begin');
    const identity = WhaleIdentity.generate();
    const ws = new WebSocket('ws://' + begin.host + ':' + begin.port);
    const rejected = await new Promise((resolve) => {
      const timer = setTimeout(() => resolve(false), 8000);
      ws.on('open', () => {
        const secret = deriveSessionSecret(identity, Buffer.from(begin.publicKey, 'base64'));
        const channel = SecureChannel.forClient(secret);
        ws.send(JSON.stringify(channel.seal({ v: 1, type: 'msg', body: { message: { id: 'x', chatId: 'chat', sender: 'mobile', ts: Date.now(), seq: 1, status: 'sent', payload: { type: 'text', text: 'x' } } } })));
      });
      ws.on('message', (raw) => {
        const frame = JSON.parse(raw.toString());
        if (frame.type === 'error' && frame.body?.code === 'unpaired') { clearTimeout(timer); resolve(true); }
      });
      ws.on('close', () => { clearTimeout(timer); resolve(true); });
      ws.on('error', () => { clearTimeout(timer); resolve(true); });
    });
    rejected ? ok('未配对设备被拒') : fail('未配对设备竟然能发帧');
    try { ws.close(); } catch {}
    await post('/pair/cancel');
  }

  // ---- 配对 ----
  const device = await pairDevice('冒烟测试机');
  ok('完成配对握手', device.deviceId);
  const devices = await json('/devices');
  devices.devices.some((d) => d.deviceId === device.deviceId) ? ok('设备列表里有它') : fail('设备列表里找不到');

  // ---- 发消息 + 历史 + 导出 ----
  const text = '冒烟测试 ' + new Date().toISOString().slice(11, 19);
  const sent = await post('/send', { text });
  (sent.ok || sent.message) ? ok('发送消息') : fail('发送失败', JSON.stringify(sent));
  const history = await json('/history?limit=20');
  const mine = history.messages.find((m) => JSON.stringify(m).includes(text));
  mine ? ok('历史里查得到') : fail('历史里没有这条');

  // ---- 删除消息 ----
  if (mine) {
    await post('/message/delete', { id: mine.id });
    const after = await json('/history?limit=20');
    after.messages.some((m) => m.id === mine.id) ? fail('删除后还能查到') : ok('删除消息生效');
  }

  // ---- 空间：说说 增删赞评 ----
  {
    const created = await post('/moments', { text: '冒烟说说 ' + Date.now() });
    const moment = created.moment;
    moment ? ok('发说说') : fail('发说说失败', JSON.stringify(created));
    if (moment) {
      const liked = await post('/moments/like', { id: moment.id });
      liked.moments?.find((m) => m.id === moment.id)?.likes?.includes('pc') ? ok('点赞') : fail('点赞没生效');
      const commented = await post('/moments/comment', { id: moment.id, text: '冒烟评论' });
      commented.moments?.find((m) => m.id === moment.id)?.comments?.length ? ok('评论') : fail('评论没生效');
      await json('/moments?id=' + encodeURIComponent(moment.id), { method: 'DELETE' });
      const list = await json('/moments');
      list.moments.some((m) => m.id === moment.id) ? fail('删除说说没生效') : ok('删说说');
    }
  }

  // ---- 群聊：建群 + 改成员 ----
  {
    const created = await post('/conversations', { title: '冒烟群', kind: 'group' });
    const group = created.conversation;
    group?.kind === 'group' ? ok('建群', group.id) : fail('建群失败');
    if (group) {
      group.members?.includes('dsh') ? ok('默认成员含大肥鱼') : fail('默认成员不对', JSON.stringify(group.members));
      const updated = await patch('/conversations', { id: group.id, members: ['pc', device.deviceId] });
      updated.conversation?.members?.includes(device.deviceId) && !updated.conversation.members.includes('dsh')
        ? ok('改群成员')
        : fail('改群成员没生效', JSON.stringify(updated.conversation?.members));
      await json('/conversations?id=' + encodeURIComponent(group.id), { method: 'DELETE' });
    }
  }


  // ---- 重连：同一设备重新 hello 应该被接受 ----
  {
    const identity = device.identity;
    const begin = device.begin;
    const reconnect = await new Promise((resolve) => {
      const ws = new WebSocket('ws://' + begin.host + ':' + begin.port);
      const timer = setTimeout(() => resolve({ ok: false, reason: '超时' }), 10000);
      ws.on('open', () => {
        ws.send(JSON.stringify({ v: 1, type: 'hello', body: { deviceId: device.deviceId, deviceName: '冒烟测试机', platform: 'node', appVersion: '9.9.9', since: 0 } }));
      });
      ws.on('message', (raw) => {
        const frame = JSON.parse(raw.toString());
        if (frame.type === 'error') { clearTimeout(timer); resolve({ ok: false, reason: JSON.stringify(frame.body) }); }
        try {
          const secret = deriveSessionSecret(identity, Buffer.from(begin.publicKey, 'base64'));
          const channel = SecureChannel.forClient(secret);
          const clear = channel.open(frame);
          if (clear.type === 'welcome') { clearTimeout(timer); resolve({ ok: true, ws }); }
        } catch {
          // 不是加密帧就忽略（welcome 明文也可能）
          if (frame.type === 'welcome') { clearTimeout(timer); resolve({ ok: true, ws }); }
        }
      });
      ws.on('error', (error) => { clearTimeout(timer); resolve({ ok: false, reason: error.message }); });
    });
    reconnect.ok ? ok('重连被接受') : fail('重连失败', reconnect.reason);
    if (reconnect.ws) {
      // ---- 通话信令：发 call 帧不应报协议错 ----
      const callOk = await new Promise((resolve) => {
        const ws = reconnect.ws;
        const secret = deriveSessionSecret(identity, Buffer.from(begin.publicKey, 'base64'));
        const channel = SecureChannel.forClient(secret);
        const timer = setTimeout(() => resolve(true), 1500);
        ws.send(JSON.stringify(channel.seal({ v: 1, type: 'call', body: { callId: 'smoke-call', signal: 'offer', media: 'audio', sdp: 'v=0' } })));
        ws.on('message', (raw) => {
          const frame = JSON.parse(raw.toString());
          if (frame.type === 'error') { clearTimeout(timer); resolve(false); }
        });
      });
      callOk ? ok('通话信令被接受') : fail('通话信令触发协议错误');
      try { reconnect.ws.close(); } catch {}
    }
  }
  // ---- 两台设备同时在线：ack 要按设备聚合 ----
  {
    const second = await pairDevice('冒烟测试机二');
    const devicesNow = await json('/devices');
    const online = devicesNow.devices.filter((d) => d.online);
    online.length >= 2 ? ok('两台设备同时在线', online.length + ' 台') : fail('只有 ' + online.length + ' 台在线');

    const sentOne = await post('/send', { text: '多设备回执 ' + Date.now() });
    const messageId = sentOne.message?.id;
    const secretA = deriveSessionSecret(device.identity, Buffer.from(device.begin.publicKey, 'base64'));
    const channelA = SecureChannel.forClient(secretA);
    const secretB = deriveSessionSecret(second.identity, Buffer.from(second.begin.publicKey, 'base64'));
    const channelB = SecureChannel.forClient(secretB);

    if (messageId) {
      device.ws.send(JSON.stringify(channelA.seal({ v: 1, type: 'ack', body: { messageId, status: 'delivered', chatId: 'chat' } })));
      await new Promise((r) => setTimeout(r, 400));
      const acksA = await json('/acks?id=' + encodeURIComponent(messageId));
      acksA.acks.some((a) => a.deviceId === device.deviceId && a.status === 'delivered')
        ? ok('A 的 delivered 记录了')
        : fail('A 的回执没记上', JSON.stringify(acksA.acks));

      second.ws.send(JSON.stringify(channelB.seal({ v: 1, type: 'ack', body: { messageId, status: 'read', chatId: 'chat' } })));
      await new Promise((r) => setTimeout(r, 400));
      const acksB = await json('/acks?id=' + encodeURIComponent(messageId));
      const hasA = acksB.acks.some((a) => a.deviceId === device.deviceId);
      const hasB = acksB.acks.some((a) => a.deviceId === second.deviceId && a.status === 'read');
      hasA && hasB
        ? ok('两台测试机的回执都在', JSON.stringify(acksB.acks.map((a) => a.status)))
        : fail('回执不完整', JSON.stringify(acksB.acks));

      const hist = await json('/history?limit=20');
      const target = hist.messages.find((m) => m.id === messageId);
      target?.status === 'read' ? ok('聚合状态为 read') : fail('聚合状态不对', target?.status);
    }
    try { second.ws.close(); } catch {}
    await post('/unpair', { deviceId: second.deviceId });
  }
  // ---- 媒体上传鉴权：配了新设备，老设备也不能 401 ----
  {
    const mediaPort = health.mediaPort ?? 47801;
    const tokenOf = (dev) => deriveSessionSecret(dev.identity, Buffer.from(dev.begin.publicKey, 'base64')).toString('base64');
    const upload = async (token) => {
      const form = new FormData();
      form.append('file', new Blob([Buffer.alloc(2048, 3)], { type: 'audio/mp4' }), 'smoke.m4a');
      const res = await fetch('http://127.0.0.1:' + mediaPort + '/upload?name=smoke.m4a&mime=audio/mp4', {
        method: 'POST',
        headers: { authorization: 'Bearer ' + token },
        body: form,
      });
      return res.status;
    };
    const statusA = await upload(tokenOf(device));
    statusA === 200 ? ok('已配对设备能上传媒体') : fail('上传被拒', String(statusA));

    // 再配一台，然后解除它：老设备的 token 必须依然有效
    const extra = await pairDevice('媒体测试机');
    const statusExtra = await upload(tokenOf(extra));
    statusExtra === 200 ? ok('新设备也能上传') : fail('新设备上传失败', String(statusExtra));
    await post('/unpair', { deviceId: extra.deviceId });
    try { extra.ws.close(); } catch {}
    const statusAfter = await upload(tokenOf(device));
    statusAfter === 200 ? ok('解除别的设备后老设备仍可上传') : fail('老设备被误伤', String(statusAfter));
    const statusDead = await upload(tokenOf(extra));
    statusDead === 401 ? ok('被解除设备的上传已失效') : fail('被解除设备还能上传', String(statusDead));

    const statusBogus = await upload('bm90LWEtcmVhbC10b2tlbg==');
    statusBogus === 401 ? ok('伪造 token 被拒') : fail('伪造 token 竟然通过', String(statusBogus));
    const logsAfter = await json('/logs?tail=40');
    logsAfter.lines.some((line) => line.includes('媒体鉴权被拒'))
      ? ok('鉴权失败写进日志')
      : fail('日志里没有鉴权失败记录');
  }
  // ---- 日志 ----
  const logs = await json('/logs?tail=20');
  logs.lines?.length > 0 ? ok('日志可读', logs.lines.length + ' 行') : fail('日志为空');

  // ---- 清理 ----
  try { device.ws.close(); } catch {}
  const revoked = await post('/unpair', { deviceId: device.deviceId });
  revoked.devices?.some((d) => d.deviceId === device.deviceId) ? fail('解除后设备还在') : ok('测试设备已解除');

  // ---- 解除配对后，同一设备再连必须被拒 ----
  {
    const identity = device.identity;
    const begin = device.begin;
    const refused = await new Promise((resolve) => {
      const ws = new WebSocket('ws://' + begin.host + ':' + begin.port);
      const timer = setTimeout(() => resolve(false), 8000);
      ws.on('open', () => {
        ws.send(JSON.stringify({ v: 1, type: 'hello', body: { deviceId: device.deviceId, deviceName: '冒烟测试机', platform: 'node', appVersion: '9.9.9', since: 0 } }));
      });
      ws.on('message', (raw) => {
        const frame = JSON.parse(raw.toString());
        if (frame.type === 'error' && frame.body?.code === 'unpaired') { clearTimeout(timer); resolve(true); }
      });
      ws.on('close', () => { clearTimeout(timer); resolve(true); });
      ws.on('error', () => { clearTimeout(timer); resolve(true); });
    });
    refused ? ok('解除后重连被拒') : fail('解除后竟然还能连上');
  }

  const failed = steps.filter((s) => !s.ok);
  console.log('');
  console.log(failed.length === 0 ? '全部通过（' + steps.length + ' 项）' : failed.length + ' 项失败：' + failed.map((s) => s.name).join('、'));
  process.exit(failed.length === 0 ? 0 : 1);
}

main().catch((error) => { console.error('回归失败：' + error.message); process.exit(1); });