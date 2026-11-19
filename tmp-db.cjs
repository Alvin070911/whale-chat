
const { DatabaseSync } = require('node:sqlite');
const db = new DatabaseSync('C:/Users/Alvin/AppData/Roaming/WhaleChat/whalechat.db', { readOnly: true });
const cols = db.prepare("PRAGMA table_info(messages)").all().map(c => c.name);
console.log('message columns:', cols.join(','));
const rows = db.prepare("SELECT type, payload FROM messages ORDER BY rowid DESC LIMIT 10").all();
for (const r of rows) console.log(r.type, '|', String(r.payload).slice(0, 110));
const stk = db.prepare('SELECT media_id FROM stickers').all().map(r => r.media_id);
console.log('sticker media ids:', stk.length, stk.slice(0,3));
const hit = db.prepare("SELECT type, payload FROM messages").all().filter(r => stk.some(m => String(r.payload).includes(m)));
console.log('命中表情包 mediaId 的消息数:', hit.length);
for (const r of hit.slice(0,3)) console.log('  ', r.type, String(r.payload).slice(0,110));
