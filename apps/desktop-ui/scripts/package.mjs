import { execSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { build } from "esbuild";

const repo = path.resolve(import.meta.dirname, "..", "..", "..");
const appDir = path.join(repo, "apps", "desktop-ui");
const hostDir = path.join(repo, "apps", "host-node");
const outRoot = path.join(repo, "build");
const outDir = path.join(outRoot, "WhaleChat-win32-x64");
const electronDist = path.join(repo, "node_modules", "electron", "dist");
const VERSION = JSON.parse(readFileSync(path.join(appDir, "package.json"), "utf8")).version;

if (!existsSync(path.join(electronDist, "electron.exe"))) {
  console.error("没有找到 Electron 运行时，先跑 npm install");
  process.exit(1);
}

console.log("1/6 构建界面与主进程…");
execSync("npm run build", { cwd: appDir, stdio: "inherit" });

console.log("2/6 复制 Electron 运行时…");
rmSync(outDir, { recursive: true, force: true });
rmSync(path.join(outRoot, "resources"), { recursive: true, force: true });
cpSync(electronDist, outDir, { recursive: true });
renameSync(path.join(outDir, "electron.exe"), path.join(outDir, "WhaleChat.exe"));
rmSync(path.join(outDir, "resources", "default_app.asar"), { force: true });

console.log("3/6 打包 Node 主机服务…");
const resources = path.join(outDir, "resources");
await build({
  entryPoints: [path.join(hostDir, "src", "bin.ts")],
  outfile: path.join(resources, "host.mjs"),
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node22",
  external: ["ws", "bufferutil", "utf-8-validate"],
  logLevel: "warning",
});
// ws 是 CJS 包，动态 require 不能内联，跟着主机一起放
cpSync(path.join(repo, "node_modules", "ws"), path.join(resources, "node_modules", "ws"), {
  recursive: true,
  filter: (source) => !/[\\/]test[\\/]/.test(source),
});

console.log("4/6 组装应用目录…");
const appPayload = path.join(outDir, "resources", "app");
mkdirSync(appPayload, { recursive: true });
cpSync(path.join(appDir, "dist"), path.join(appPayload, "dist"), { recursive: true });
cpSync(path.join(appDir, "dist-electron"), path.join(appPayload, "dist-electron"), { recursive: true });
writeFileSync(
  path.join(appPayload, "package.json"),
  JSON.stringify(
    {
      name: "whalechat",
      productName: "鲸聊 WhaleChat",
      version: VERSION,
      description: "局域网加密聊天 + DSH AI 对话",
      main: "dist-electron/main.cjs",
      author: "Alvin",
    },
    null,
    2,
  ),
  "utf8",
);
cpSync(path.join(appDir, "assets", "icon.ico"), path.join(outDir, "resources", "tray.ico"));

const pluginSrc = path.join(repo, "plugins", "dsh-whale-chat");
const pluginDst = path.join(outDir, "resources", "plugins", "dsh-whale-chat");
cpSync(pluginSrc, pluginDst, {
  recursive: true,
  filter: (source) => !/[\\/](test|node_modules)[\\/]/.test(source),
});
// 已经配好的桥配置（本机 API key）一起带上，装完就能用 AI
const dshPluginSrc = path.join(repo, "plugins", "dsh-whale-chat-plugin");
if (existsSync(dshPluginSrc)) {
  cpSync(dshPluginSrc, path.join(outDir, "resources", "plugins", "dsh-whale-chat-plugin"), { recursive: true });
}

const envCandidates = [
  path.join(pluginSrc, "bridge.env"),
  path.join(process.env.LOCALAPPDATA ?? "", "Programs", "WhaleChat", "plugins", "dsh-whale-chat", "bridge.env"),
];
const envSource = envCandidates.find((item) => item && existsSync(item));
if (envSource) {
  cpSync(envSource, path.join(pluginDst, "bridge.env"));
  console.log("   带上已有的 bridge.env");
} else {
  console.log("   没有 bridge.env，AI 需要手动配置");
}

console.log("5/6 生成安装包…");
const iscc = path.join(process.env.LOCALAPPDATA ?? "", "Programs", "Inno Setup 6", "ISCC.exe");
if (process.env.WHALE_SKIP_ISCC === "1") {
  console.log("   跳过安装包（WHALE_SKIP_ISCC=1）");
} else if (!existsSync(iscc)) {
  console.log("   没找到 Inno Setup，跳过：", iscc);
} else {
  mkdirSync(path.join(repo, "dist"), { recursive: true });
  execSync('"' + iscc + '" "' + path.join(repo, "installer", "whalechat-electron.iss") + '"', { stdio: "inherit" });
}

console.log("6/6 完成 →", outDir);
