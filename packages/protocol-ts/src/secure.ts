import {
  KeyObject, createCipheriv, createDecipheriv, createPrivateKey, createPublicKey,
  diffieHellman, hkdfSync, randomBytes,
} from "node:crypto";

import { ProtocolError } from "./errors.js";
import { Json, b64, fromB64 } from "./util.js";

const SESSION_INFO = "whalechat/session/v1";

// X25519 裸密钥的 DER 头（PKCS#8 / SPKI）
const PKCS8_PREFIX = Buffer.from("302e020100300506032b656e04220420", "hex");
const SPKI_PREFIX = Buffer.from("302a300506032b656e032100", "hex");

function privateKeyFromBytes(raw: Uint8Array): KeyObject {
  if (raw.length !== 32) throw new ProtocolError("X25519 私钥应为 32 字节", "privateKey");
  return createPrivateKey({
    key: Buffer.concat([PKCS8_PREFIX, Buffer.from(raw)]),
    format: "der",
    type: "pkcs8",
  });
}

function publicKeyFromBytes(raw: Uint8Array): KeyObject {
  if (raw.length !== 32) throw new ProtocolError("X25519 公钥应为 32 字节", "publicKey");
  return createPublicKey({
    key: Buffer.concat([SPKI_PREFIX, Buffer.from(raw)]),
    format: "der",
    type: "spki",
  });
}

function rawPublicBytes(key: KeyObject): Buffer {
  const der = key.export({ type: "spki", format: "der" }) as Buffer;
  return der.subarray(der.length - 32);
}

/** 本机长期身份密钥（X25519），与 Dart 端同格式。 */
export class WhaleIdentity {
  private constructor(
    readonly privateKeyBytes: Uint8Array,
    readonly publicKeyBytes: Uint8Array,
  ) {}

  static fromPrivateKeyBytes(raw: Uint8Array): WhaleIdentity {
    const key = privateKeyFromBytes(raw);
    const publicBytes = rawPublicBytes(createPublicKey(key));
    return new WhaleIdentity(Uint8Array.from(raw), Uint8Array.from(publicBytes));
  }

  static generate(): WhaleIdentity {
    return WhaleIdentity.fromPrivateKeyBytes(randomBytes(32));
  }

  get publicKeyBase64(): string {
    return b64(this.publicKeyBytes);
  }

  get privateKeyBase64(): string {
    return b64(this.privateKeyBytes);
  }
}

/** X25519 + HKDF-SHA256，产出 64 字节会话密钥（前 32 主机发，后 32 手机发）。 */
export function deriveSessionSecret(
  identity: WhaleIdentity,
  peerPublicKey: Uint8Array,
): Buffer {
  const shared = diffieHellman({
    privateKey: privateKeyFromBytes(identity.privateKeyBytes),
    publicKey: publicKeyFromBytes(peerPublicKey),
  });
  const derived = hkdfSync("sha256", shared, Buffer.alloc(0), Buffer.from(SESSION_INFO), 64);
  return Buffer.from(derived);
}

export interface SealedFrame { c: number; e: string; m: string }

function nonceFor(counter: number): Buffer {
  const nonce = Buffer.alloc(12);
  nonce.writeUInt32BE(0, 0);
  nonce.writeBigUInt64BE(BigInt(counter), 4);
  return nonce;
}

/** 配对之后的帧加密：AES-256-GCM + 方向密钥 + 计数器防重放。 */
export class SecureChannel {
  private txCounter = 0;
  private rxCounter = -1;
  private readonly txKey: Buffer;
  private readonly rxKey: Buffer;

  private constructor(masterKey: Buffer, hostSide: boolean) {
    if (masterKey.length !== 64) throw new ProtocolError("会话密钥应为 64 字节", "sessionKey");
    this.txKey = hostSide ? masterKey.subarray(0, 32) : masterKey.subarray(32, 64);
    this.rxKey = hostSide ? masterKey.subarray(32, 64) : masterKey.subarray(0, 32);
  }

  static forHost(masterKey: Buffer | Uint8Array): SecureChannel {
    return new SecureChannel(Buffer.from(masterKey), true);
  }

  static forClient(masterKey: Buffer | Uint8Array): SecureChannel {
    return new SecureChannel(Buffer.from(masterKey), false);
  }

  static isEncrypted(json: Json): boolean {
    return "e" in json && "c" in json;
  }

  seal(frame: Json): SealedFrame {
    const counter = this.txCounter++;
    const nonce = nonceFor(counter);
    const cipher = createCipheriv("aes-256-gcm", this.txKey, nonce);
    const clear = Buffer.from(JSON.stringify(frame), "utf8");
    const encrypted = Buffer.concat([cipher.update(clear), cipher.final()]);
    return {
      c: counter,
      e: encrypted.toString("base64"),
      m: cipher.getAuthTag().toString("base64"),
    };
  }

  open(envelope: Json): Json {
    const counter = envelope["c"];
    const cipherText = envelope["e"];
    const mac = envelope["m"];
    if (typeof counter !== "number" || !Number.isInteger(counter)) {
      throw new ProtocolError("加密帧缺少计数器", "c");
    }
    if (typeof cipherText !== "string" || typeof mac !== "string") {
      throw new ProtocolError("加密帧格式不对", "frame");
    }
    if (counter <= this.rxCounter) {
      throw new ProtocolError(`重放或乱序的帧（c=${counter}）`, "c");
    }
    const decipher = createDecipheriv("aes-256-gcm", this.rxKey, nonceFor(counter));
    decipher.setAuthTag(fromB64(mac));
    let clear: Buffer;
    try {
      clear = Buffer.concat([decipher.update(fromB64(cipherText)), decipher.final()]);
    } catch {
      throw new ProtocolError("解密失败：密钥不匹配或数据被改", "frame");
    }
    this.rxCounter = counter;
    const parsed = JSON.parse(clear.toString("utf8"));
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new ProtocolError("解密后不是 JSON 对象", "frame");
    }
    return parsed as Json;
  }
}
