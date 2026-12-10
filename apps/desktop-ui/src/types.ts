export type MessageType =
  | "text" | "image" | "video" | "voice" | "file" | "sticker"
  | "system" | "call-offer" | "call-answer" | "call-ice";

export type MessageStatus = "sending" | "sent" | "delivered" | "read" | "failed";

export interface Payload {
  type: MessageType;
  text?: string;
  mediaId?: string;
  width?: number;
  height?: number;
  size?: number;
  mimeType?: string;
  caption?: string;
  durationMs?: number;
  thumbMediaId?: string;
  name?: string;
  stickerId?: string;
  packId?: string;
  code?: string;
  callId?: string;
  phase?: "offer" | "answer" | "ice";
  sdp?: string;
  candidate?: string;
}

export interface WhaleMessage {
  id: string;
  chatId: string;
  sender: "pc" | "mobile" | "dsh" | string;
  /** 真正发这条的那台设备（pc / deviceId / dsh），装扮按它归因 */
  senderId?: string;
  ts: number;
  seq: number;
  replyTo?: string;
  status: MessageStatus;
  reasoning?: string;
  /** 编辑过的话是最后一次编辑的时间 */
  editedAt?: number;
  type: MessageType;
  payload: Payload;
}

export interface ConversationInfo {
  id: string;
  title: string;
  kind: "chat" | "ai" | "group";
  members?: string[];
  role: string;
  updatedAt: number;
  /** 本对话独立的拟人行为（缺省跟随全局设置） */
  behavior?: Record<string, number>;
  /** 本对话独立的音色（缺省跟随全局/插件配置） */
  voice?: { mode?: "rvc" | "gpt"; id?: string; coverId?: string };
}

export interface Health {
  ok: boolean;
  device: string;
  cursor: number;
  phoneOnline: boolean;
  peer: string | null;
  protocol: number;
  aiMode?: string;
  pluginOnline?: boolean;
  pluginName?: string;
  lanIp: string | null;
  dataDir: string;
  wsPort: number;
  mediaPort: number;
  apiPort: number;
  /** 数据安全：自检结果与最近一次备份 */
  db?: {
    integrity: string;
    lastBackupAt: number | null;
    lastBackupFile: string | null;
    backups: number;
  };
}

export interface PairingState {
  code: string;
  expiresAt: number;
  host: string;
  port: number;
}

export interface Prefs {
  deviceName?: string;
  closeToTray?: boolean;
  theme?: "dark" | "light";
  accent?: string;
  bubbleRadius?: number;
  /** 图片显示最大宽度（px） */
  imageMaxWidth?: number;
  /** 空间/说说图片最大宽度（px） */
  spaceImageMax?: number;
  /** 表情包显示大小（px） */
  stickerSize?: number;
  fontSize?: number;
  ai?: { maxBubbles?: number; bubbleDelayMs?: number; showReasoning?: boolean };
  decor?: { theme?: string; bubble?: string; ring?: boolean; wallpaper?: string };
  quiet?: { from?: string; to?: string };
  updateFeed?: string;
  [key: string]: unknown;
}

export interface State {
  health: Health;
  conversations: ConversationInfo[];
  messages: WhaleMessage[];
  unread: number;
  unreadByChat: Record<string, number>;
  typing: boolean;
  pairing: PairingState | null;
  prefs: Prefs;
  /** 长任务进度（翻唱这类），插件上报，界面显示在输入框上面 */
  tasks?: TaskInfo[];
}

export interface TaskInfo {
  id: string;
  chatId: string;
  kind: string;
  stage: string;
  label: string;
  /** 0~100；-1 表示进度不确定，只显示动效 */
  percent: number;
  status: "running" | "done" | "failed";
  note?: string;
  startedAt: number;
  updatedAt: number;
}

export interface IncomingFile {
  name: string;
  size: number;
  mimeType: string;
  bytes: Uint8Array;
  kind: "image" | "video" | "voice" | "file";
  durationMs?: number;
  width?: number;
  height?: number;
}

export interface SpaceComment {
  id: string;
  author: string;
  text: string;
  createdAt: number;
}

export interface SpaceMoment {
  id: string;
  author: string;
  text: string;
  images: string[];
  createdAt: number;
  likes: string[];
  comments: SpaceComment[];
}

export interface SpacePhoto {
  id: string;
  mediaId: string;
  caption: string;
  album: string;
  createdAt: number;
}

export interface SpaceNote {
  id: string;
  author: string;
  text: string;
  createdAt: number;
  replyTo?: string;
}

export interface HostEvent {
  type: string;
  data?: unknown;
}
