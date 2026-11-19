
const { DatabaseSync } = require('node:sqlite');
const db = new DatabaseSync('C:/Users/Alvin/AppData/Roaming/WhaleChat/whalechat.db');
const stk = db.prepare('SELECT media_id FROM stickers').all().map(r => r.media_id);
const msgs = db.prepare("SELECT id, payload FROM messages WHERE type = 'file'").all();
let changed = 0;
for (const m of msgs) {
  const hit = stk.find(id => String(m.payload).includes(id));
  if (!hit) continue;
  const payload = JSON.parse(m.payload);
  payload.type = 'sticker';
  payload.stickerId = payload.mediaId;
  if (!payload.name) payload.name = '表情包';
  db.prepare("UPDATE messages SET type = 'sticker', payload = ? WHERE id = ?").run(JSON.stringify(payload), m.id);
  changed++;
}
console.log('消息改为 sticker:', changed);
// 媒体记录：octet-stream 的修成图片
let media = 0;
for (const id of new Set(stk)) {
  const row = db.prepare('SELECT id, mime FROM media WHERE id = ?').get(id);
  if (!row) continue;
  if (!String(row.mime).startsWith('image/')) {
    db.prepare('UPDATE media SET mime = ? WHERE id = ?').run('image/png', id);
    media++;
  }
}
console.log('媒体 MIME 修正:', media);
