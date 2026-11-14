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
  return JSON.parse(readFileSync(manifest, 'utf8'));
}

function writeManifest(json) {
  writeFileSync(manifest, JSON.stringify(json, null, 2) + '\n');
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
rmSync(target, { recursive: true, force: true });
mkdirSync(target, { recursive: true });
for (const file of ['package.json', 'index.js', 'cordis.patch.yml', 'README.md']) {
  const source = join(here, file);
  if (existsSync(source)) cpSync(source, join(target, file));
}
setEnabled(json, true);
writeManifest(json);
console.log('已安装到 ' + target);
console.log('已加入 profile bundles。重启 DSH Desktop 后生效。');
console.log('日志：' + join(homedir(), '.dsh', 'whale-chat-plugin.log'));
