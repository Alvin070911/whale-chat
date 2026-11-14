import { build } from "esbuild";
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
console.log("host.mjs rebuilt");
