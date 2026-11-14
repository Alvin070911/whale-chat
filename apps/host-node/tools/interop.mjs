import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const repo = path.resolve(import.meta.dirname, "..", "..", "..");
const dartExe = process.platform === "win32" ? "dart.exe" : "dart";
const dart = process.env.DART_BIN ?? path.join(repo, "toolchain", "flutter", "bin", "cache", "dart-sdk", "bin", dartExe);
const dataDir = mkdtempSync(path.join(tmpdir(), "whale-interop-"));

const host = spawn(process.execPath, [path.join(repo, "apps", "host-node", "dist", "bin.js"), "--data-dir", dataDir], {
  env: { ...process.env, WHALE_NO_BRIDGE: "1", WHALE_WS_PORT: "47800", WHALE_MEDIA_PORT: "47801", WHALE_API_PORT: "47802" },
  stdio: ["ignore", "pipe", "inherit"],
});

let ready = false;
const timer = setTimeout(() => {
  if (!ready) { console.error("主机启动超时"); host.kill(); process.exit(1); }
}, 15000);

host.stdout.on("data", async (data) => {
  const line = data.toString().split("\n").find((item) => item.includes('"ready":true'));
  if (!line || ready) return;
  ready = true;
  clearTimeout(timer);
  const info = JSON.parse(line);
  try {
    const begin = await fetch("http://127.0.0.1:" + info.api + "/pair/begin", { method: "POST" });
    const session = await begin.json();
    console.log("配对码:", session.code);
    const client = spawn(dart, ["run", "bin/client.dart", session.code], {
      cwd: path.join(repo, "apps", "host-node", "tools", "dart-interop"),
      stdio: ["ignore", "inherit", "inherit"],
    });
    const code = await new Promise((resolve) => client.on("exit", resolve));
    host.kill();
    setTimeout(() => {
      try {
        rmSync(dataDir, { recursive: true, force: true });
      } catch {
        // 文件还被占着，留个临时目录无妨
      }
    }, 500);
    process.exit(code === 0 ? 0 : 1);
  } catch (error) {
    console.error(error);
    host.kill();
    process.exit(1);
  }
});

host.on("exit", (code) => {
  if (!ready) { console.error("主机异常退出", code); process.exit(1); }
});
