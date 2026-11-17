
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");

const url = "https://github.com/BtbN/FFmpeg-Builds/releases/download/latest/ffmpeg-n9.0-latest-win64-lgpl-shared-9.0.zip";
const tmp = path.join(os.tmpdir(), "whale-ff-test");
fs.mkdirSync(tmp, { recursive: true });
const zip = path.join(tmp, "ff.zip");

(async () => {
  const t0 = Date.now();
  const res = await fetch(url);
  console.log("http", res.status, res.headers.get("content-length"));
  const buf = Buffer.from(await res.arrayBuffer());
  fs.writeFileSync(zip, buf);
  console.log("downloaded", (buf.length / 1048576).toFixed(1), "MB in", ((Date.now() - t0) / 1000).toFixed(0), "s");
  execFileSync("tar", ["-xf", zip, "-C", tmp]);
  const root = fs.readdirSync(tmp).find((n) => n.startsWith("ffmpeg"));
  console.log("root", root);
  const bin = path.join(tmp, root, "bin");
  const files = fs.readdirSync(bin);
  console.log("bin files:", files.length, files.slice(0, 6).join(", "));
  const total = files.reduce((sum, f) => sum + fs.statSync(path.join(bin, f)).size, 0);
  console.log("bin total MB", (total / 1048576).toFixed(1));
  const out = execFileSync(path.join(bin, "ffmpeg.exe"), ["-version"], { encoding: "utf8" });
  console.log(out.split("\n")[0]);
})().catch((e) => console.log("FAIL", e.message));
