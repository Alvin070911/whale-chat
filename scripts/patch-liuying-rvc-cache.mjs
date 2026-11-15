import { readFileSync, writeFileSync, copyFileSync, existsSync, statSync } from 'node:fs';
const file = 'C:/Users/Alvin/.dsh/profiles/desktop/node_modules/dsh-liuying-voice/lib/sing.js';
const bak = file + '.whale-bak';
if (existsSync(bak)) copyFileSync(bak, file);
let text = readFileSync(file, 'utf8');

const target = '  // RVC 换声：优先常驻进程（模型已加载），失败再走命令行';
if (!text.includes(target)) { console.error('插入点没找到'); process.exit(1); }

const inject = [
  '  // [whale] RVC 结果缓存：同歌 + 同音高 + 同 f0 算法只转一次',
  '  const songCacheDir = path.join(cacheRoot, String(song.id));',
  "  const rvcKey = 'rvc-' + (settings.pitch ?? 0) + '-' + (settings.f0Method || 'rmvpe') + '.wav';",
  '  const rvcCached = path.join(songCacheDir, rvcKey);',
  '  let rvcReady = false;',
  '  if (existsSync(rvcCached) && statSync(rvcCached).size > 100 * 1024) {',
  '    copyFileSync(rvcCached, rvcOut);',
  '    rvcReady = true;',
  "    console.log('[whale] 命中 RVC 缓存：' + rvcKey);",
  '  }',
  '',
  target,
].join(String.fromCharCode(10));
text = text.replace(target, inject);

// rvcOut 定义在注释之后一行，需要提前：把 rvcOut 声明挪到缓存判断之前
const outLine = text.match(/  const rvcOut = path\.join\(workDir, `rvc-\$\{stamp\}\.wav`\);/);
if (!outLine) { console.error('rvcOut 没找到'); process.exit(1); }
text = text.replace(outLine[0], '');
text = text.replace("  const songCacheDir = path.join(cacheRoot, String(song.id));", outLine[0] + String.fromCharCode(10) + "  const songCacheDir = path.join(cacheRoot, String(song.id));");

text = text.replace('  // 整首歌用命令行更稳（常驻进程适合短句，长音频容易卡）\n  await cliInfer();', '  // 整首歌用命令行更稳（常驻进程适合短句，长音频容易卡）\n  if (!rvcReady) await cliInfer();');

text = text.replace("  // 混音：人声 1.0 + 伴奏 0.8", "  try {\n    if (!rvcReady && existsSync(rvcOut) && statSync(rvcOut).size > 100 * 1024) {\n      mkdirSync(songCacheDir, { recursive: true });\n      copyFileSync(rvcOut, rvcCached);\n    }\n  } catch {}\n\n  // 混音：人声 1.0 + 伴奏 0.8");

writeFileSync(file, text);
console.log('patched ok');