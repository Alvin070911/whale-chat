import { describe, expect, it } from "vitest";
import { WhaleIdentity, SecureChannel, deriveSessionSecret } from "../src/index.js";
import { VECTOR } from "./vectors.js";

const b64 = (value: string) => new Uint8Array(Buffer.from(value, "base64"));

describe("安全通道（与 Dart 端字节兼容）", () => {
  const host = WhaleIdentity.fromPrivateKeyBytes(b64(VECTOR.hostPrivate));
  const phone = WhaleIdentity.fromPrivateKeyBytes(b64(VECTOR.phonePrivate));

  it("同一私钥推出同样的公钥", () => {
    expect(host.publicKeyBase64).toBe(VECTOR.hostPublic);
    expect(phone.publicKeyBase64).toBe(VECTOR.phonePublic);
  });

  it("X25519 + HKDF 得到的会话密钥与 Dart 一致", () => {
    const master = deriveSessionSecret(host, phone.publicKeyBytes);
    expect(master.toString("base64")).toBe(VECTOR.master);

    const reverse = deriveSessionSecret(phone, host.publicKeyBytes);
    expect(reverse.toString("base64")).toBe(VECTOR.master);
  });

  it("同样的密钥和计数器，加密结果与 Dart 逐字节一致", () => {
    const master = Buffer.from(VECTOR.master, "base64");
    const channel = SecureChannel.forHost(master);
    const sealed = channel.seal({ v: 1, type: "ping", body: {} });
    expect(sealed).toEqual(VECTOR.sealed);
  });

  it("能解开 Dart 端加密的帧", () => {
    const master = Buffer.from(VECTOR.master, "base64");
    const phoneSide = SecureChannel.forClient(master);
    expect(phoneSide.open(VECTOR.sealed)).toEqual({ v: 1, type: "ping", body: {} });
  });

  it("篡改密文会被拒绝", () => {
    const master = Buffer.from(VECTOR.master, "base64");
    const phoneSide = SecureChannel.forClient(master);
    const tampered = {
      ...VECTOR.sealed,
      e: Buffer.from(
        Buffer.from(VECTOR.sealed.e, "base64").map((b) => b ^ 0xff),
      ).toString("base64"),
    };
    expect(() => phoneSide.open(tampered)).toThrow();
  });

  it("重放同一帧会被拒绝", () => {
    const master = Buffer.from(VECTOR.master, "base64");
    const phoneSide = SecureChannel.forClient(master);
    phoneSide.open(VECTOR.sealed);
    expect(() => phoneSide.open(VECTOR.sealed)).toThrow();
  });

  it("主机与手机的往返", () => {
    const master = Buffer.from(VECTOR.master, "base64");
    const hostSide = SecureChannel.forHost(master);
    const phoneSide = SecureChannel.forClient(master);
    const reply = phoneSide.seal({ v: 1, type: "pong", body: {} });
    expect(hostSide.open(reply)).toEqual({ v: 1, type: "pong", body: {} });
  });
});
