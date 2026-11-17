import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, statSync, existsSync } from 'node:fs';
import path from 'node:path';

const repo = path.resolve(import.meta.dirname, '..');
const pkg = JSON.parse(readFileSync(path.join(repo, 'apps/desktop-ui/package.json'), 'utf8'));
const version = pkg.version;
const setup = path.join(repo, 'dist', 'WhaleChatSetup-' + version + '.exe');
const apkName = 'whalechat-kotlin-' + version + '.apk';
const apk = path.join(repo, 'dist', apkName);

if (!existsSync(setup)) {
  console.error('没有安装包：' + setup + '\n先跑 npm run package');
  process.exit(1);
}

const sha256 = (file) => createHash('sha256').update(readFileSync(file)).digest('hex');
const sizeMb = (file) => (statSync(file).size / 1024 / 1024).toFixed(1);

// 默认走 GitHub Release 的资产地址（发版工作流会把 exe / apk / latest.json 传上去）
const repoSlug = process.env.WHALE_REPO || 'Alvin070911/whale-chat';
const baseUrl = process.env.WHALE_RELEASE_URL || 'https://github.com/' + repoSlug + '/releases/download/v' + version;
const latest = {
  version,
  url: baseUrl + '/WhaleChatSetup-' + version + '.exe',
  sha256: sha256(setup),
  sizeMb: sizeMb(setup),
  notes: process.env.WHALE_RELEASE_NOTES || '鲸聊 ' + version,
  publishedAt: new Date().toISOString(),
};

console.log('安装包  ' + path.basename(setup) + '  ' + latest.sizeMb + ' MB');
console.log('sha256  ' + latest.sha256);
if (existsSync(apk)) console.log('安卓包  ' + path.basename(apk) + '  ' + sizeMb(apk) + ' MB  sha256=' + sha256(apk).slice(0, 16) + '…');
if (existsSync(apk)) {
  latest.apkUrl = baseUrl + '/' + apkName;
  latest.apkSha256 = sha256(apk);
  latest.apkSizeMb = sizeMb(apk);
}
writeFileSync(path.join(repo, 'dist', 'latest.json'), JSON.stringify(latest, null, 2) + '\n', 'utf8');
console.log('已写    dist/latest.json  （url 指向 ' + baseUrl + '）');