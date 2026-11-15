import { readFileSync, writeFileSync, copyFileSync, existsSync } from 'node:fs';

/**
 * 给 dsh-liuying-voice 的 sing.js 打补丁：
 *  1) RVC 结果按歌缓存，重复唱同一首直接复用
 *  2) demucs 模型可通过 settings.demucsModel 切换
 * 包在 node_modules 里，重装会被覆盖，所以每次唱歌前跑一次（幂等）。
 * @returns {'patched'|'already'|'missing'|'unknown-shape'}
 */
export function patchSingFile(file) {
  if (!existsSync(file)) return 'missing';
  let text = readFileSync(file, 'utf8');
  if (text.includes('[whale] RVC 结果缓存')) return 'already';
  const target = '  // RVC 换声：优先常驻进程（模型已加载），失败再走命令行';
  if (!text.includes(target)) return 'unknown-shape';
  copyFileSync(file, file + '.whale-bak');

  const outLine = text.match(/ {2}const rvcOut = path\.join\(workDir, `rvc-\$\{stamp\}\.wav`\);/);
  if (outLine) text = text.replace(outLine[0], '');

  const inject = [
    '  // [whale] RVC 结果缓存：同歌 + 同音高 + 同 f0 算法只转一次',
    outLine ? outLine[0] : '  const rvcOut = path.join(workDir, `rvc-${stamp}.wav`);',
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
  ].join('\n');
  text = text.replace(target, inject);
  text = text.replace('  await cliInfer();', '  if (!rvcReady) await cliInfer();');
  text = text.replace(
    '  // 混音：人声 1.0 + 伴奏 0.8',
    '  try {\n    if (!rvcReady && existsSync(rvcOut) && statSync(rvcOut).size > 100 * 1024) {\n      mkdirSync(songCacheDir, { recursive: true });\n      copyFileSync(rvcOut, rvcCached);\n    }\n  } catch {}\n\n  // 混音：人声 1.0 + 伴奏 0.8',
  );

  if (!text.includes('const demucsModel')) {
    text = text.replace(
      '  const cacheRoot = path.join(settings.outDir || path.join(workDir, ".."), "sing-cache");',
      '  const demucsModel = settings.demucsModel || "htdemucs";\n  const cacheRoot = path.join(settings.outDir || path.join(workDir, ".."), "sing-cache");',
    );
    text = text.replace('"-n", "htdemucs"', '"-n", demucsModel');
    text = text.replace('path.join(sepDir, "htdemucs", path.basename(mp3, ".mp3"))', 'path.join(sepDir, demucsModel, path.basename(mp3, ".mp3"))');
  }

  writeFileSync(file, text);
  return 'patched';
}