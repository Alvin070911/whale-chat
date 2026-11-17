import {
  DecoCatalog,
  DecorationDoc,
  DecoSelection,
  buildDecorationDoc,
  normalizeSelection,
} from "./deco-catalog.js";
import type { Json, WireFrame } from "@whale/protocol";

/**
 * 一端一条 deco 帧处理所有读写（与 space 帧同构）：
 *   op=set      手机把自己的装扮选择发给主机
 *   op=get      要一份最新的自己/对端文档
 *   op=catalog  要装扮目录（手机上挑装扮用）
 * 主机 → 设备：op=state，body 是 { self, peer } 两份文档。
 */
export interface DecoDeps {
  catalog: DecoCatalog;
  enabled(): boolean;
  getSelection(ownerId: string): DecoSelection;
  setSelection(ownerId: string, selection: DecoSelection): void;
  /** viewer 视角下的两份文档：self = 这台设备，peer = 电脑。 */
  stateFor(viewerId: string): { self: DecorationDoc; peer: DecorationDoc };
  pushState(): void;
  /** 设置头像；target 是 "self"（自己）或 "dsh"（大肥鱼）。 */
  setAvatar(target: string, mediaId: string): void;
  hasMedia?(mediaId: string): boolean;
  addCustom?(input: {
    kind: "bubble" | "frame" | "background" | "pendant";
    name: string;
    mediaId: string;
    meta?: Record<string, unknown>;
  }): unknown;
  removeCustom?(id: string): boolean;
  publish(topic: string, payload: unknown): void;
  viewerOf(socket: unknown): string;
  socketOf(socket: unknown): unknown;
  sendTo(socket: unknown, frame: WireFrame): void;
  log(message: string): void;
}

export function docFor(
  catalog: DecoCatalog,
  selection: DecoSelection,
  ownerId: string,
  enabled: boolean,
  now = Date.now(),
): DecorationDoc {
  return buildDecorationDoc(catalog, selection, ownerId, now, enabled);
}

export function handleDeco(
  deps: DecoDeps,
  op: string,
  payload: Record<string, unknown>,
  socket: unknown,
): void {
  const ownerId = deps.viewerOf(socket);
  switch (op) {
    case "set": {
      const next = normalizeSelection(payload);
      deps.setSelection(ownerId, next);
      deps.log("装扮已更新 owner=" + ownerId + " frame=" + (next.frame ?? "-") + " bubble=" + (next.bubble ?? "-"));
      deps.pushState();
      deps.publish("deco", { changedBy: ownerId });
      return;
    }
    case "avatar": {
      const target = payload["target"] === "dsh" ? "dsh" : "self";
      const mediaId = typeof payload["mediaId"] === "string" ? payload["mediaId"] : "";
      deps.setAvatar(target === "self" ? ownerId : target, mediaId);
      deps.log("头像更新 target=" + target + " owner=" + (target === "self" ? ownerId : target));
      return;
    }
    case "custom": {
      // 手机上挑完图、传完媒体之后发过来登记；kind/name/mediaId 由客户端给
      const kind = payload["kind"];
      const mediaId = typeof payload["mediaId"] === "string" ? payload["mediaId"] : "";
      if (kind !== "bubble" && kind !== "frame" && kind !== "background" && kind !== "pendant") return;
      if (!mediaId || !deps.hasMedia?.(mediaId)) return;
      const name = (typeof payload["name"] === "string" && payload["name"].trim()) || "我的装饰";
      deps.addCustom?.({
        kind,
        name: name.slice(0, 24),
        mediaId,
        meta: (payload["meta"] ?? {}) as Record<string, unknown>,
      });
      deps.log("自定义装饰 +1 kind=" + kind + " owner=" + ownerId);
      // 先把新目录回给发起方，手机不用等下一次拉取
      deps.sendTo(socket, { type: "deco", op: "catalog", payload: deps.catalog as unknown as Json });
      deps.pushState();
      deps.publish("deco", { changedBy: ownerId });
      return;
    }
    case "customDelete": {
      const id = typeof payload["id"] === "string" ? payload["id"] : "";
      if (id) deps.removeCustom?.(id);
      deps.pushState();
      return;
    }
    case "get": {
      const state = deps.stateFor(ownerId);
      deps.sendTo(socket, { type: "deco", op: "state", payload: state as unknown as Json });
      return;
    }
    case "catalog": {
      deps.sendTo(socket, {
        type: "deco",
        op: "catalog",
        payload: deps.catalog as unknown as Json,
      });
      return;
    }
    default:
      deps.log("不认识的装扮操作: " + op);
  }
}