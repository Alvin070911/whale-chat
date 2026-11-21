
const { DatabaseSync } = require('node:sqlite');
const db = new DatabaseSync('C:/Users/Alvin/AppData/Roaming/WhaleChat/whalechat.db');
const rows = db.prepare('SELECT owner_id, selection FROM decorations').all();
const upd = db.prepare('UPDATE decorations SET selection = ? WHERE owner_id = ?');
for (const row of rows) {
  let sel = {};
  try { sel = JSON.parse(row.selection); } catch {}
  const next = { enable: true, frame: null, bubble: null, pendants: [], background: sel.background ?? null };
  upd.run(JSON.stringify(next), row.owner_id);
  console.log(row.owner_id, '→', JSON.stringify(next));
}
