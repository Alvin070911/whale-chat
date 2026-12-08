#!/usr/bin/env node
/**
 * 把鲸聊插件装进 DSH 的 desktop profile。
 *
 *   node install.mjs            安装 / 更新
 *   node install.mjs --remove   卸载
 *   node install.mjs --status   看装没装
 */
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const profile = process.env.DSH_PROFILE_DIR ?? join(homedir(), '.dsh', 'profiles', 'desktop');
const target = join(profile, 'node_modules', 'dsh-whale-chat');
const manifest = join(profile, 'package.json');
const PACKAGE_NAME = 'dsh-whale-chat';

function readManifest() {
  if (!existsSync(manifest)) throw new Error('找不到 DSH profile：' + manifest);
  // DSH 自己的文件可能带 BOM，先剥掉
  return JSON.parse(readFileSync(manifest, 'utf8').replace(/^\uFEFF/, ''));
}

function writeManifest(json) {
  // 改 profile 之前先备份，出事能原样放回去
  try {
    writeFileSync(manifest + '.whale-bak', readFileSync(manifest, 'utf8'));
  } catch {
    // 备份失败也继续
  }
  writeFileSync(manifest, JSON.stringify(json, null, 2) + '\n');
}

/** DSH 要求插件包里有 dsh.bundle.patch，少了会直接进恢复模式。 */
function assertPackaged() {
  const local = JSON.parse(readFileSync(join(here, 'package.json'), 'utf8'));
  const patch = local?.dsh?.bundle?.patch;
  if (!patch) throw new Error('插件 package.json 缺少 dsh.bundle.patch，装了会让 DSH 进恢复模式');
  if (!existsSync(join(here, patch))) throw new Error('找不到 patch 文件：' + patch);
}

function isEnabled(json) {
  return (json?.dsh?.profile?.bundles ?? []).includes(PACKAGE_NAME);
}

function setEnabled(json, enabled) {
  json.dsh = json.dsh ?? {};
  json.dsh.profile = json.dsh.profile ?? {};
  const bundles = new Set(json.dsh.profile.bundles ?? []);
  if (enabled) bundles.add(PACKAGE_NAME);
  else bundles.delete(PACKAGE_NAME);
  json.dsh.profile.bundles = [...bundles];
  return json;
}

const action = process.argv.includes('--remove')
  ? 'remove'
  : process.argv.includes('--status')
    ? 'status'
    : 'install';

const json = readManifest();

if (action === 'status') {
  console.log(JSON.stringify({
    profile,
    installed: existsSync(target),
    enabled: isEnabled(json),
    path: target,
  }, null, 2));
  process.exit(0);
}

if (action === 'remove') {
  rmSync(target, { recursive: true, force: true });
  setEnabled(json, false);
  writeManifest(json);
  console.log('已卸载。重启 DSH Desktop 生效。');
  process.exit(0);
}

// install
assertPackaged();
rmSync(target, { recursive: true, force: true });
mkdirSync(target, { recursive: true });
for (const file of ['package.json', 'index.js', 'cordis.patch.yml', 'README.md']) {
  const source = join(here, file);
  if (existsSync(source)) cpSync(source, join(target, file));
}
// 语音转写的 python 脚本要跟着走，不然装完听不懂语音
const asrDir = join(here, 'asr');
if (existsSync(asrDir)) cpSync(asrDir, join(target, 'asr'), { recursive: true });
setEnabled(json, true);
writeManifest(json);
console.log('已安装到 ' + target);
console.log('已加入 profile bundles。重启 DSH Desktop 后生效。');
console.log('日志：' + join(homedir(), '.dsh', 'whale-chat-plugin.log'));
