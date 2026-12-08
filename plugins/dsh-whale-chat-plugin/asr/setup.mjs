#!/usr/bin/env node
/**
 * 鲸聊 · 语音转写环境安装（本地 faster-whisper）
 *
 *   node asr/setup.mjs           安装 / 修复（已装好的步骤会跳过）
 *   node asr/setup.mjs --check   只看状态，不动手
 *
 * 装到 ~/.whale-asr：
 *   venv/                          Python 虚拟环境（faster-whisper + PyAV 解码，不需要外部 ffmpeg）
 *   models/faster-whisper-small/   CTranslate2 模型（约 480MB）
 *
 * 离线机器：把这两份目录拷到别处后设环境变量 WHALE_ASR_ROOT 指过去即可。
 */
import { existsSync, mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join, dirname } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const ROOT = process.env.WHALE_ASR_ROOT || join(homedir(), ".whale-asr");
const VENV = join(ROOT, "venv");
const PY = join(VENV, "Scripts", process.platform === "win32" ? "python.exe" : "python");
const MODEL_DIR = join(ROOT, "models", "faster-whisper-small");
const MODEL_REPO = process.env.WHALE_ASR_MODEL || "Systran/faster-whisper-small";
const HF_MIRROR = process.env.HF_ENDPOINT || "https://hf-mirror.com";
const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), "transcribe.py");

function log(line) {
  console.log("[asr] " + line);
}

function run(command, args, extraEnv = {}) {
  log("$ " + command + " " + args.join(" "));
  const result = spawnSync(command, args, {
    stdio: "inherit",
    env: { ...process.env, ...extraEnv },
  });
  return result.status === 0;
}

function findPython() {
  const list = [];
  if (process.env.WHALE_PYTHON) list.push(process.env.WHALE_PYTHON);
  // DSH 自带运行时
  const dshRuntimes = join(homedir(), ".dsh", "dsh-runtimes");
  if (existsSync(dshRuntimes)) {
    const { readdirSync } = process.getBuiltinModule("node:fs") ?? { readdirSync: () => [] };
    try {
      for (const name of readdirSync(dshRuntimes)) {
        const candidate = join(dshRuntimes, name, "dependencies", "python", "python.exe");
        if (existsSync(candidate)) list.push(candidate);
      }
    } catch {
      // 读不到就算了
    }
  }
  list.push("python", "python3", "py");
  for (const item of list) {
    const probe = spawnSync(item, ["--version"], { encoding: "utf8" });
    if (probe.status === 0) return { command: item, version: String(probe.stdout ?? "").trim() };
  }
  return null;
}

function check() {
  const ok = existsSync(PY);
  const model = existsSync(join(MODEL_DIR, "model.bin"));
  const script = existsSync(SCRIPT);
  log("目录      " + ROOT);
  log("python    " + (ok ? PY : "没装"));
  log("模型      " + (model ? MODEL_DIR : "没下载"));
  log("脚本      " + (script ? SCRIPT : "缺 transcribe.py"));
  log(ok && model && script ? "状态：可用 ✓" : "状态：还没装好，跑 node asr/setup.mjs");
  return ok && model && script;
}

function main() {
  if (process.argv.includes("--check")) {
    process.exit(check() ? 0 : 1);
  }
  if (check()) return;

  mkdirSync(ROOT, { recursive: true });
  const python = findPython();
  if (!python) {
    log("找不到 Python 3.9+。装一个 python 或用 WHALE_PYTHON 指过去再跑一次。");
    process.exit(1);
  }
  log("用 Python：" + python.command + " " + python.version);

  if (!existsSync(PY)) {
    if (!run(python.command, ["-m", "venv", VENV])) {
      log("建虚拟环境失败");
      process.exit(1);
    }
  }
  if (!run(PY, ["-m", "pip", "install", "--upgrade", "pip", "--quiet"])) log("pip 升级失败，继续试");
  // av 固定在 18：19 去掉了 faster-whisper 用到的 metadata_errors 参数
  if (!run(PY, ["-m", "pip", "install", "faster-whisper", "av==18.0.0"])) {
    log("装 faster-whisper 失败");
    process.exit(1);
  }
  if (!existsSync(join(MODEL_DIR, "model.bin"))) {
    mkdirSync(MODEL_DIR, { recursive: true });
    const code =
      "import os,sys;os.environ['HF_ENDPOINT']=sys.argv[1];" +
      "from huggingface_hub import snapshot_download;" +
      "snapshot_download(sys.argv[2], local_dir=sys.argv[3])";
    if (!run(PY, ["-c", code, HF_MIRROR, MODEL_REPO, MODEL_DIR])) {
      log("下模型失败；可以手动把 CTranslate2 模型放到 " + MODEL_DIR);
      process.exit(1);
    }
  }
  if (check()) {
    log("装好了。插件设置里 asrPython / asrModelDir 留空就会用它。");
  }
}

main();
