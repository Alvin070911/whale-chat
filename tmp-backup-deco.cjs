
const { DatabaseSync } = require('node:sqlite');
const fs = require('node:fs');
const path = require('node:path');
const dbPath = 'C:/Users/Alvin/AppData/Roaming/WhaleChat/whalechat.db';
const db = new DatabaseSync(dbPath);
const out = 'C:/Agent-Project/whale-chat/backups/deco-' + new Date().toISOString().slice(0,10);
fs.mkdirSync(path.join(out, 'media'), { recursive: true });

const data = {
  decorations: db.prepare('SELECT * FROM decorations').all(),
  deco_custom: db.prepare('SELECT * FROM deco_custom').all(),
};
fs.writeFileSync(path.join(out, 'deco.json'), JSON.stringify(data, null, 2));

// 备份关联的媒体文件
const mediaDir = 'C:/Users/Alvin/AppData/Roaming/WhaleChat/media';
let copied = 0;
const ids = new Set();
for (const row of data.deco_custom) {
  for (const key of Object.keys(row)) {
    const v = row[key];
    if (typeof v === 'string' && /^[0-9a-f]{64}$/.test(v)) ids.add(v);
  }
}
for (const id of ids) {
  for (const ext of ['', '.png', '.jpg', '.wstk', '.gif', '.webp']) {
    const src = path.join(mediaDir, id + ext);
    if (fs.existsSync(src)) {
      fs.copyFileSync(src, path.join(out, 'media', path.basename(src)));
      copied++;
      break;
    }
  }
}
console.log('备份目录:', out);
console.log('decorations:', data.decorations.length, 'deco_custom:', data.deco_custom.length, '媒体:', copied);
