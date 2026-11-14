import { WhaleIdentity, fromB64, b64 } from "@whale/protocol";
import { existsSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import { log, HostPaths } from "./paths.js";

/** 读取（或首次生成）本机长期身份密钥，格式与 Flutter 端一致：base64 的 32 字节私钥。 */
export function loadIdentity(paths: HostPaths): WhaleIdentity {
  try {
    if (existsSync(paths.identityPath)) {
      const raw = readFileSync(paths.identityPath, "utf8").trim();
      if (raw) {
        const bytes = fromB64(raw);
        if (bytes.length === 32) return WhaleIdentity.fromPrivateKeyBytes(bytes);
      }
    }
  } catch (error) {
    log(paths, "身份密钥读取失败，重新生成: " + String(error));
  }
  const identity = WhaleIdentity.generate();
  mkdirSync(path.dirname(paths.identityPath), { recursive: true });
  writeFileSync(paths.identityPath, b64(identity.privateKeyBytes), "utf8");
  return identity;
}
