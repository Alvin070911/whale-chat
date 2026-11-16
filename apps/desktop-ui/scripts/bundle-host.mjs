import { build } from "esbuild";
import { cpSync } from "node:fs";
import path from "node:path";
const repo = path.resolve(process.cwd(), "..", "..");
const outDir = path.join(repo, "build", "WhaleChat-win32-x64", "resources");
await build({
  entryPoints: [path.join(repo, "apps", "host-node", "src", "bin.ts")],
  outfile: path.join(outDir, "host.mjs"),
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node22",
  external: ["ws", "bufferutil", "utf-8-validate"],
  logLevel: "warning",
});
// 装扮资源跟着主机走，主机在 host.mjs 同级找 deco/
cpSync(path.join(repo, "apps", "host-node", "assets", "deco"), path.join(outDir, "deco"), { recursive: true });
console.log("host.mjs rebuilt");
