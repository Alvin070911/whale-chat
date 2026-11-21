
const { DatabaseSync } = require('node:sqlite');
const fs = require('node:fs');
const db = new DatabaseSync('C:/Users/Alvin/AppData/Roaming/WhaleChat/whalechat.db');
db.exec('DELETE FROM moments; DELETE FROM moment_comments; DELETE FROM guestbook; DELETE FROM photos; DELETE FROM space_visits;');
try { db.exec('DELETE FROM moment_likes;'); } catch (e) { console.log('moment_likes:', e.message); }
const now = Date.now();
const A = '453ad02d43a85d61be6ad4e8cc241b684a77921a9a891cb783950e41f7e5ba15';
const ids = fs.readFileSync('C:/Agent-Project/whale-chat/tmp-ids.txt', 'utf8').split(/\r?\n/).filter(Boolean);
const ins = db.prepare('INSERT INTO moments(id, author, text, images, created_at) VALUES(?,?,?,?,?)');
ins.run('mo_seed_1', 'pc', '周末去了趟海边，风很大，但云好看', JSON.stringify([A, ids[0], ids[1]]), now - 3600 * 1000 * 20);
ins.run('mo_seed_2', 'dsh', '今天想吃火锅，谁陪我', '[]', now - 3600 * 1000 * 3);
ins.run('mo_seed_3', 'pc', '新到的键盘，手感不错', '[]', now - 60 * 1000 * 40);
console.log('moments:', db.prepare('SELECT COUNT(*) AS n FROM moments').get().n);
