import type { AckFrame, WhaleMessage, WireFrame } from '@whale/protocol';
import type { MessageStore } from './store.js';

export interface ReceiptDeps {
  store: MessageStore;
  send: (frame: WireFrame) => void;
  publish: (topic: string, payload?: Record<string, unknown>) => void;
  /** 当前内存里的消息数组 */
  messages: () => WhaleMessage[];
  /** 用新对象替换某条消息（保持数组引用不变） */
  replace: (id: string, patch: Partial<WhaleMessage>) => void;
  clearUnread: () => void;
  log: (message: string) => void;
}

/** 收到某台设备的回执：按设备记，消息状态取聚合值（任一设备已读即已读）。 */
export function applyAck(deps: ReceiptDeps, frame: AckFrame, deviceId: string): void {
  let status: WhaleMessage['status'] = frame.status;
  try {
    status = deps.store.recordAck(frame.messageId, deviceId, frame.status);
  } catch (error) {
    deps.log('记录回执失败: ' + String(error));
    deps.store.updateStatus(frame.messageId, frame.status);
  }
  deps.replace(frame.messageId, { status });
  deps.publish('ack', { messageId: frame.messageId, status, deviceId });
}

/** 把手机发来的消息全部标为已读，并回推 ack 帧。 */
export function markAllRead(deps: ReceiptDeps): void {
  const pending = deps.messages().filter((m) => m.sender === 'mobile' && m.status !== 'read');
  deps.clearUnread();
  if (pending.length === 0) {
    deps.publish('read');
    return;
  }
  for (const message of pending) {
    deps.store.updateStatus(message.id, 'read');
    deps.replace(message.id, { status: 'read' });
    deps.send({ type: 'ack', messageId: message.id, status: 'read' });
  }
  deps.publish('read');
}

/** 读到某个 seq 为止（手机滚动到某条时上报）。 */
export function markReadUpTo(deps: ReceiptDeps, seq: number): void {
  for (const message of deps.messages()) {
    if (message.sender === 'mobile' && message.seq <= seq && message.status !== 'read') {
      deps.store.updateStatus(message.id, 'read');
      deps.replace(message.id, { status: 'read' });
      deps.send({ type: 'ack', messageId: message.id, status: 'read' });
    }
  }
  deps.clearUnread();
  deps.publish('read');
}