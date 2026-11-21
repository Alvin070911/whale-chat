
const { DatabaseSync } = require('node:sqlite');
const db = new DatabaseSync('C:/Users/Alvin/AppData/Roaming/WhaleChat/whalechat.db');
db.exec('DELETE FROM messages; DELETE FROM message_acks;');
const now = Date.now();
const IMG = '453ad02d43a85d61be6ad4e8cc241b684a77921a9a891cb783950e41f7e5ba15';
const VOICE = '6bf1260c26b329bcd40e4c635c06b608feb5358073b2d5575975c644815921b4';
const rows = [
  // 聊天（和手机）
  ['chat','mobile','text',{text:'今晚想吃啥？'}, -22],
  ['chat','pc','text',{text:'火锅吧，楼下那家'}, -21],
  ['chat','mobile','text',{text:'好，我先去排队'}, -19],
  ['chat','pc','image',{type:'image',mediaId:IMG,name:'火锅.png',size:2451460,mimeType:'image/png'}, -16],
  ['chat','mobile','voice',{type:'voice',mediaId:VOICE,durationMs:2000,size:32044,mimeType:'audio/wav'}, -12],
  // 三个人的群
  ['group:buERwg','pc','text',{text:'今晚八点，楼下集合'}, -40],
  ['group:buERwg','mobile','text',{text:'@大肥鱼 你今晚来不来'}, -38],
  ['group:buERwg','dsh','text',{text:'来呀，我带上表情包'}, -37],
  ['group:buERwg','pc','text',{text:'那我先把公告写上去'}, -35],
  // 大肥鱼
  ['ai:default','pc','text',{text:'在吗'}, -60],
  ['ai:default','dsh','text',{text:'在的，主人'}, -59],
  ['ai:default','pc','text',{text:'讲个冷笑话'}, -58],
  ['ai:default','dsh','text',{text:'鱼为什么不上岸？因为怕被说好咸'}, -57],
];
const stmt = db.prepare('INSERT INTO messages(id,chat_id,sender,ts,seq,type,payload,reply_to,status,local_path,reasoning,sender_id) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)');
let seq = 1000;
rows.forEach(([chat,sender,type,payload,offset], index) => {
  stmt.run('m_seed_' + index, chat, sender, now + offset * 60000, seq++, type, JSON.stringify(payload), null, 'sent', null, null, sender);
});
db.prepare("UPDATE conversations SET announce = ? WHERE id = 'group:buERwg'").run('今晚八点，楼下集合，带的记得带表情包');
console.log('已写入消息:', rows.length);
