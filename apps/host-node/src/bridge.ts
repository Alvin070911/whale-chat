import { spawn, ChildProcess } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { HostPaths, log } from "./paths.js";

/** 把 plugins/dsh-whale-chat/bridge.mjs 拉起来，AI 会话才有回复。 */
export class BridgeRunner {
  private child: ChildProcess | null = null;
  running = false;
  hint: string | null = null;

  constructor(
    private readonly paths: HostPaths,
    private readonly onChange: () => void,
  ) {}

  static findBridge(paths: HostPaths): string | null {
    const candidates: string[] = [];
    const override = process.env.WHALE_BRIDGE;
    if (override) candidates.push(override);
    const resources = (process as unknown as { resourcesPath?: string }).resourcesPath;
    if (resources) {
      candidates.push(path.join(resources, "plugins", "dsh-whale-chat", "bridge.mjs"));
      candidates.push(path.join(resources, "app.asar.unpacked", "plugins", "dsh-whale-chat", "bridge.mjs"));
    }
    const appDir = path.dirname(process.execPath);
    candidates.push(path.join(appDir, "plugins", "dsh-whale-chat", "bridge.mjs"));
    candidates.push(path.join(appDir, "resources", "plugins", "dsh-whale-chat", "bridge.mjs"));
    // 开发目录：从 dataDir 一路往上找仓库里的 plugins
    let dir = paths.root;
    for (let i = 0; i < 6; i += 1) {
      candidates.push(path.join(dir, "plugins", "dsh-whale-chat", "bridge.mjs"));
      dir = path.dirname(dir);
    }
    candidates.push(path.join(process.cwd(), "plugins", "dsh-whale-chat", "bridge.mjs"));
    candidates.push(path.join(process.cwd(), "..", "..", "plugins", "dsh-whale-chat", "bridge.mjs"));
    for (const candidate of candidates) {
      if (candidate && existsSync(candidate)) return path.resolve(candidate);
    }
    return null;
  }

  start(): void {
    if (process.env.WHALE_NO_BRIDGE === "1") {
      this.hint = "已按环境变量关闭 DSH 桥";
      this.onChange();
      return;
    }
    if (this.child) return;
    const script = BridgeRunner.findBridge(this.paths);
    if (!script) {
      this.hint = "没找到 bridge.mjs";
      log(this.paths, "DSH 桥未启动：没找到 bridge.mjs");
      this.onChange();
      return;
    }
    const envFile = path.join(path.dirname(script), "bridge.env");
    const hasEnvFile = existsSync(envFile);
    const hasKey = Boolean(process.env.DEEPSEEK_API_KEY);
    if (!hasEnvFile && !hasKey) {
      this.hint = "桥需要 bridge.env（填 DEEPSEEK_API_KEY）";
      log(this.paths, "DSH 桥未启动：缺少 bridge.env");
      this.onChange();
      return;
    }
    const runtime = process.versions.electron ? process.execPath : process.execPath;
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      WHALE_API: process.env.WHALE_API ?? "http://127.0.0.1:47802",
    };
    if (process.versions.electron) env.ELECTRON_RUN_AS_NODE = "1";
    try {
      const child = spawn(runtime, [script], {
        cwd: path.dirname(script),
        env,
        stdio: ["ignore", "pipe", "pipe"],
        windowsHide: true,
      });
      this.child = child;
      this.running = true;
      this.hint = null;
      child.stdout?.on("data", (data: Buffer) => {
        if (process.env.WHALE_LOG_STDERR === "1") process.stderr.write(data);
      });
      child.stderr?.on("data", (data: Buffer) => {
        log(this.paths, "桥: " + data.toString().trim());
      });
      child.on("exit", (code) => {
        this.running = false;
        this.child = null;
        this.hint = "桥已退出（code=" + String(code) + "）";
        log(this.paths, "DSH 桥退出 code=" + String(code));
        this.onChange();
      });
      log(this.paths, "DSH 桥已启动 pid=" + String(child.pid) + " script=" + script);
    } catch (error) {
      this.running = false;
      this.child = null;
      this.hint = "桥启动失败：" + String(error);
      log(this.paths, "DSH 桥启动失败: " + String(error));
    }
    this.onChange();
  }

  stop(): void {
    try {
      this.child?.kill();
    } catch {
      // 已退出
    }
    this.child = null;
    this.running = false;
  }

  restart(): void {
    this.stop();
    this.start();
  }

  /** 桥内部有没有读到 key。 */
  static envFileHasKey(script: string): boolean {
    try {
      const file = path.join(path.dirname(script), "bridge.env");
      if (!existsSync(file)) return false;
      return /DEEPSEEK_API_KEY\s*=\s*\S+/.test(readFileSync(file, "utf8"));
    } catch {
      return false;
    }
  }
}
