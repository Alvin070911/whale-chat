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