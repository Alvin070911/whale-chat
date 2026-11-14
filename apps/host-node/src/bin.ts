#!/usr/bin/env node
import { HostService, lanAddress } from "./host.js";
import { defaultDataDir, resolvePaths, log } from "./paths.js";

function argValue(name: string): string | null {
  const index = process.argv.indexOf(name);
  if (index >= 0 && process.argv[index + 1]) return process.argv[index + 1]!;
  const prefixed = process.argv.find((item) => item.startsWith(name + "="));
  return prefixed ? prefixed.slice(name.length + 1) : null;
}

async function main(): Promise<void> {
  const dataDir = argValue("--data-dir") ?? defaultDataDir();
  const paths = resolvePaths(dataDir);
  const host = new HostService(paths);
  host.init();
  host.on("event", (event: { type: string }) => {
    if (event.type === "message" || event.type === "status" || event.type === "peer") {
      const health = host.health();
      process.stdout.write(JSON.stringify({ event: event.type, health }) + "\n");
    }
  });
  await host.start();
  const health = host.health();
  process.stdout.write(
    JSON.stringify({
      ready: true,
      ws: host.wsPort,
      media: host.mediaPort,
      api: host.apiPort,
      lan: lanAddress(),
      dataDir: paths.root,
      state: host.state,
      error: host.lastError,
    }) + "\n",
  );
  log(paths, "host 进程就绪 api=" + host.apiPort);

  const shutdown = async (signal: string): Promise<void> => {
    log(paths, "收到信号 " + signal + "，准备退出");
    await host.stop();
    host.dispose();
    process.exit(0);
  };
  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
  process.on("uncaughtException", (error) => {
    log(paths, "未捕获异常: " + String(error));
  });
}

main().catch((error) => {
  process.stderr.write(String(error) + "\n");
  process.exit(1);
});
