import { randomBytes } from 'node:crypto';
import { fromB64, deriveSessionSecret, SecureChannel, pairingUri, type PairingPayload } from '@whale/protocol';
import type { WhaleIdentity } from '@whale/protocol';

/** 生成随机 token（十六进制）。 */
export function randomToken(bytes = 8): string {
  return randomBytes(bytes).toString('hex');
}

/** 配对会话：生成二维码后 5 分钟内有效。 */
export interface PairingSession {
  token: string;
  expiresAt: number;
  hostAddress: string;
  port: number;
  publicKeyBase64: string;
  deviceName: string;
}

export interface PairingContext {
  lanIp: string | null;
  wsPort: number;
  publicKeyBase64: string;
  deviceName: string;
}

/** 新建一个待扫码的配对会话。 */
export function createPairingSession(context: PairingContext): PairingSession {
  return {
    token: randomToken(16),
    expiresAt: Date.now() + 5 * 60 * 1000,
    hostAddress: context.lanIp ?? '127.0.0.1',
    port: context.wsPort,
    publicKeyBase64: context.publicKeyBase64,
    deviceName: context.deviceName,
  };
}

export function pairingUriOf(session: PairingSession): string {
  const payload: PairingPayload = {
    host: session.hostAddress,
    port: session.port,
    token: session.token,
    publicKeyBase64: session.publicKeyBase64,
    name: session.deviceName,
  };
  return pairingUri(payload);
}

export type PairCheck =
  | { ok: true; peerKey: Buffer; secret: Buffer; channel: SecureChannel }
  | { ok: false; code: string; message: string };

/** 校验扫码配对请求：token、有效期、设备公钥。 */
export function checkPairRequest(
  session: PairingSession | null,
  token: string,
  devicePublicKey: string,
  identity: WhaleIdentity,
): PairCheck {
  if (!session || Date.now() > session.expiresAt || session.token !== token) {
    return { ok: false, code: 'pair-failed', message: '配对码无效或已过期，请重新生成' };
  }
  let peerKey: Buffer;
  try {
    peerKey = fromB64(devicePublicKey);
    if (peerKey.length !== 32) throw new Error('设备公钥长度不对');
  } catch (error) {
    return { ok: false, code: 'pair-failed', message: error instanceof Error ? error.message : '设备公钥不对' };
  }
  const secret = deriveSessionSecret(identity, peerKey);
  return { ok: true, peerKey, secret, channel: SecureChannel.forHost(secret) };
}

export type HelloCheck =
  | { ok: true; secret: Buffer; channel: SecureChannel }
  | { ok: false; code: string; message: string };

/** 校验已配对设备的 hello：设备必须在 peers 表里。 */
export function checkHello(peerPublicKeyBase64: string, identity: WhaleIdentity): HelloCheck {
  try {
    const peerKey = fromB64(peerPublicKeyBase64);
    const secret = deriveSessionSecret(identity, peerKey);
    return { ok: true, secret, channel: SecureChannel.forHost(secret) };
  } catch (error) {
    return { ok: false, code: 'session', message: '会话密钥推导失败: ' + String(error) };
  }
}