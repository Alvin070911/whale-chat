import { mediaUrl } from "../api";
import type { ConversationInfo } from "../types";

/**
 * 一个会话该用谁的头像：
 * - AI 会话 → 大肥鱼（dsh）
 * - 单聊 → 对端那台设备（user_id 由主机的装扮文档给出）
 * - 群聊 → 没有头像，继续用群图标
 */
export function avatarOwnerOf(
  item: Pick<ConversationInfo, "kind">,
  peerUserId?: string | null,
): string | null {
  if (item.kind === "ai") return "dsh";
  if (item.kind === "chat") return peerUserId ?? null;
  return null;
}

/** owner → 可直接放进 <img src> 的地址；没设置头像返回 null。 */
export function avatarUrlOf(owner: string | null, avatars: Record<string, string>): string | null {
  if (!owner) return null;
  const media = avatars[owner];
  return media ? mediaUrl(media) : null;
}
