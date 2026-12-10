import type {
  ConversationInfo,
  Health,
  HostEvent,
  Payload,
  Prefs,
  SpaceMoment,
  SpaceNote,
  SpacePhoto,
  State,
  WhaleMessage,
} from "./types";

declare global {
  interface Window {
    whale?: {
      apiToken(): Promise<string>;
      info(): Promise<{ apiBase: string; version: string; platform: string; dataDir: string; dev: boolean }>;
      openFiles(): Promise<{ name: string; path: string; size: number; data: Uint8Array }[]>;
      readFile(filePath: string): Promise<Uint8Array>;
      saveFile(payload: { name: string; data: Uint8Array }): Promise<boolean>;
      openFirewall(): Promise<{ ok: boolean; elevated?: boolean; reason?: string }>;
      openExternal(url: string): Promise<void>;
      ffmpegStatus(): Promise<{ installed: boolean; path: string }>;
      compressVideo(payload: { path: string; maxHeight?: number; crf?: number }): Promise<{
        ok: boolean;
        path?: string;
        reason?: string;
      }>;
      onVideoProgress(handler: (payload: { jobId?: string; timeMs?: number }) => void): () => void;
      dshPlugin(action: "status" | "install" | "remove"): Promise<{
        ok: boolean;
        status?: { installed: boolean; enabled: boolean; path: string; profile: string };
        output?: string;
        reason?: string;
      }>;
      notify(payload: { title: string; body: string; chatId: string }): Promise<boolean>;
      onNotifyOpen(handler: (chatId: string) => void): () => void;
      onTrayMuted(handler: (muted: boolean) => void): () => void;
      winMinimize(): Promise<void>;
      winToggleMaximize(): Promise<boolean>;
      winClose(): Promise<void>;
      reveal(target: string): Promise<void>;
      quit(): Promise<void>;
      setLoginItem(enabled: boolean): Promise<boolean>;
      loginItemState(): Promise<boolean>;
      checkUpdate(feedUrl: string): Promise<{
        ok: boolean;
        upToDate?: boolean;
        updated?: boolean;
        version?: string;
        reason?: string;
      }>;
      pathForFile(file: string): string;
      onHostState(handler: (payload: { running: boolean; code?: number }) => void): () => void;
    };
  }
}

let apiBase = "http://127.0.0.1:47802";
/** 主机生成的本机令牌，改状态的请求要带上。 */
let apiToken = "";
export function setApiToken(value: string) {
  apiToken = value;
}
let tokenPromise: Promise<void> | null = null;

/** 令牌没到位就先等一次，避免启动瞬间的 POST 被 401。 */
export function ensureToken(): Promise<void> {
  if (apiToken || !window.whale?.apiToken) return Promise.resolve();
  tokenPromise ??= window.whale
    .apiToken()
    .then((value) => {
      if (value) apiToken = value;
    })
    .catch(() => undefined);
  return tokenPromise;
}

export function tokenHeaders(): Record<string, string> {
  return apiToken ? { "x-whale-token": apiToken } : {};
}

export function setApiBase(base: string): void {
  apiBase = base;
}

export function getApiBase(): string {
  return apiBase;
}

/** 给绕过 request() 的裸 fetch 用：自动带上令牌。 */
export function fetchWithToken(url: string, init?: RequestInit): Promise<Response> {
  return ensureToken().then(() => fetch(url, {
    ...init,
    headers: { ...(init?.headers as Record<string, string> | undefined), ...tokenHeaders() },
  }));
}

async function request<T>(route: string, init?: RequestInit): Promise<T> {
  await ensureToken();
  const response = await fetchWithToken(apiBase + route, {
    ...init,
    headers: {
      ...tokenHeaders(),
      ...(init?.body && !(init.body instanceof Uint8Array) ? { "content-type": "application/json" } : {}),
      ...(init?.headers ?? {}),
    },
  });
  if (!response.ok) {
    let detail = "";
    try {
      detail = (await response.json()).error ?? "";
    } catch {
      detail = await response.text();
    }
    throw new Error(detail || "请求失败 " + response.status);
  }
  return (await response.json()) as T;
}

export const api = {
  state: () => request<State>("/state"),
  health: () => request<Health>("/health"),
  history: (chatId: string, limit = 400) =>
    request<{ messages: WhaleMessage[] }>("/history?chatId=" + encodeURIComponent(chatId) + "&limit=" + limit),
  editMessage: (id: string, text: string) =>
    request<{ message: WhaleMessage }>("/messages/edit", {
      method: "POST",
      body: JSON.stringify({ id, text }),
    }),
  undoDelete: (ids: string[]) =>
    request<{ restored: number }>("/messages/undo-delete", {
      method: "POST",
      body: JSON.stringify({ ids }),
    }),
  batchDelete: (ids: string[]) =>
    request<{ removed: number }>("/messages/batch-delete", {
      method: "POST",
      body: JSON.stringify({ ids }),
    }),
  send: (text: string, chatId: string, replyTo?: string) =>
    request<{ message: WhaleMessage }>("/send", {
      method: "POST",
      body: JSON.stringify({ text, chatId, ...(replyTo ? { replyTo } : {}) }),
    }),
  reply: (chatId: string, text: string, reasoning?: string) =>
    request<{ message: WhaleMessage }>("/reply", {
      method: "POST",
      body: JSON.stringify({ chatId, text, reasoning }),
    }),
  read: (seq: number) => request("/read", { method: "POST", body: JSON.stringify({ seq }) }),
  typing: (typing: boolean) => request("/typing", { method: "POST", body: JSON.stringify({ typing }) }),
  /** 新建会话：群聊已经去掉，只会建 AI 会话 */
  createConversation: (title: string, role: string) =>
    request<{ conversation: ConversationInfo }>("/conversations", {
      method: "POST",
      body: JSON.stringify({ title, role }),
    }),
  updateConversation: (
    id: string,
    patch: {
      title?: string;
      role?: string;
      announce?: string;
      members?: string[];
      behavior?: Record<string, number>;
      voice?: { mode?: "rvc" | "gpt"; id?: string; coverId?: string };
    },
  ) =>
    request<{ conversation: ConversationInfo }>("/conversations", {
      method: "PATCH",
      body: JSON.stringify({ id, ...patch }),
    }),
  deleteConversation: (id: string) =>
    request("/conversations?id=" + encodeURIComponent(id), { method: "DELETE" }),
  deleteMessage: (id: string) =>
    request("/message/delete", { method: "POST", body: JSON.stringify({ id }) }),
  search: (query: string) =>
    request<{ messages: WhaleMessage[] }>("/search?q=" + encodeURIComponent(query)),
  upload: (bytes: Uint8Array, name: string, mime: string) =>
    fetchWithToken(apiBase + "/upload?name=" + encodeURIComponent(name) + "&mime=" + encodeURIComponent(mime), {
      method: "POST",
      body: bytes as unknown as BodyInit,
    }).then((response) => {
      if (!response.ok) throw new Error("上传失败 " + response.status);
      return response.json() as Promise<{ id: string; name: string; size: number; mime: string }>;
    }),
  removeSticker: (id: string) => request<{ ok: boolean }>("/stickers?id=" + encodeURIComponent(id), { method: "DELETE" }),
  addSticker: (name: string, mediaId: string) =>
    request<{ sticker: { id: string; name: string; mediaId: string } }>("/stickers", {
      method: "POST",
      body: JSON.stringify({ name, mediaId }),
    }),
  stickers: () =>
    request<{ stickers: { id: string; name: string; mediaId: string }[] }>("/stickers").then((data) => data.stickers ?? []),
  /** 日记：两个人各写各的，可带图片/表情包/文件。 */
  diaries: (limit = 200) =>
    request<{ diaries: DiaryEntry[] }>("/diaries?limit=" + limit).then((data) => data.diaries ?? []),
  addDiary: (entry: {
    text: string;
    date?: string;
    /** 当天心情：一个短词（开心/平静/累…），空 = 没记 */
    mood?: string;
    media?: DiaryMedia[];
    author?: "pc" | "dsh";
  }) =>
    request<{ diary: DiaryEntry }>("/diaries", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ...entry, author: entry.author ?? "pc" }),
    }).then((data) => data.diary),
  removeDiary: (id: string) =>
    request<{ ok: boolean }>("/diaries?id=" + encodeURIComponent(id), { method: "DELETE" }),
  /** 本机声音插件（dsh-voice-studio）里实际有的音色；模型不上传，读不到就是空列表 */
  voiceOptions: () =>
    request<{
      voices: { id: string; engine: "rvc" | "gpt"; name: string; available: boolean }[];
      defaults?: { rvc?: string | null; gpt?: string | null };
      updatedAt?: number;
      pluginOnline?: boolean;
    }>("/voice-options"),
  storageStats: () => request<{
    mediaCount: number;
    mediaBytes: number;
    dirBytes: number;
    dbBytes: number;
    orphanCount: number;
    orphanBytes: number;
  }>("/storage"),
  cleanStorage: () => request<{ ok: boolean; removed: number; freedBytes: number }>("/storage", { method: "POST" }),
  sendMedia: (payload: Record<string, unknown>) =>
    request<{ message: WhaleMessage }>("/send-media", { method: "POST", body: JSON.stringify(payload) }),
  pairBegin: () =>
    request<{ code: string; token: string; host: string; port: number; expiresAt: number }>("/pair/begin", {
      method: "POST",
    }),
  pairCancel: () => request("/pair/cancel", { method: "POST" }),
  patchConversation: (id: string, patch: { title?: string; role?: string; members?: string[] }) =>
    request<{ conversation: ConversationInfo }>("/conversations", {
      method: "PATCH",
      body: JSON.stringify({ id, ...patch }),
    }),
  logs: (tail = 200) => request<{ path: string; lines: string[] }>("/logs?tail=" + tail),
  devices: () => request<{ devices: { deviceId: string; name: string; pairedAt: number; online: boolean }[]; phoneOnline: boolean }>("/devices"),
  unpairDevice: (deviceId: string) =>
    request<{ ok: boolean }>("/unpair", { method: "POST", body: JSON.stringify({ deviceId }) }),
  unpair: () => request("/unpair", { method: "POST" }),
  prefs: () => request<{ prefs: Prefs }>("/prefs"),
  savePrefs: (patch: Prefs) =>
    request<{ prefs: Prefs }>("/prefs", { method: "PUT", body: JSON.stringify(patch) }),
  // ---- 空间 ----
  recordVisit: (visitor = "pc") =>
    request<{ visits: { visitor: string; at: number }[] }>("/space/visit", {
      method: "POST",
      body: JSON.stringify({ visitor }),
    }),
  moments: () => request<{ moments: SpaceMoment[] }>("/moments"),
  postMoment: (text: string, images: string[], author = "pc") =>
    request<{ moment: SpaceMoment }>("/moments", { method: "POST", body: JSON.stringify({ text, images, author }) }),
  deleteMoment: (id: string) => request(`/moments?id=${encodeURIComponent(id)}`, { method: "DELETE" }),
  deleteComment: (id: string) =>
    request<{ moments: SpaceMoment[] }>("/moments/comment/delete", {
      method: "POST",
      body: JSON.stringify({ id }),
    }),
  likeMoment: (id: string) =>
    request<{ liked: boolean; moments: SpaceMoment[] }>("/moments/like", {
      method: "POST",
      body: JSON.stringify({ id }),
    }),
  commentMoment: (id: string, text: string, author = "pc") =>
    request<{ moments: SpaceMoment[] }>("/moments/comment", {
      method: "POST",
      body: JSON.stringify({ id, text, author }),
    }),
  photos: (album = "") =>
    request<{ photos: SpacePhoto[] }>("/photos" + (album ? "?album=" + encodeURIComponent(album) : "")),
  addPhoto: (mediaId: string, caption = "", album = "默认") =>
    request<{ photo: SpacePhoto }>("/photos", { method: "POST", body: JSON.stringify({ mediaId, caption, album }) }),
  deletePhoto: (id: string) => request(`/photos?id=${encodeURIComponent(id)}`, { method: "DELETE" }),
  guestbook: () => request<{ notes: SpaceNote[] }>("/guestbook"),
  addGuestbook: (text: string, author = "pc", replyTo?: string) =>
    request<{ note: SpaceNote }>("/guestbook", {
      method: "POST",
      body: JSON.stringify({ text, author, ...(replyTo ? { replyTo } : {}) }),
    }),
  deleteGuestbook: (id: string) => request(`/guestbook?id=${encodeURIComponent(id)}`, { method: "DELETE" }),
  deco: () =>
    request<{
      enabled: boolean;
      catalog: import("./deco/model").DecoCatalog;
      selection: import("./deco/model").DecoSelection;
      self: unknown;
      peer: unknown;
      byUser: Record<string, unknown>;
      avatars: Record<string, string>;
      aiSelection: import("./deco/model").DecoSelection;
    }>("/deco"),
  setDeco: (selection: Partial<import("./deco/model").DecoSelection>, owner = "pc") =>
    request<{ ok: boolean; selection: import("./deco/model").DecoSelection }>(
      "/deco" + (owner === "pc" ? "" : "?owner=" + encodeURIComponent(owner)),
      { method: "POST", body: JSON.stringify(selection) },
    ),
  /** 自定义头像；mediaId 传空字符串表示恢复默认图标。 */
  setAvatar: (owner: string, mediaId: string) =>
    request<{ ok: boolean; avatars: Record<string, string> }>("/avatar", {
      method: "POST",
      body: JSON.stringify({ owner, mediaId }),
    }),
};

export type DiaryMedia = {
  mediaId: string;
  kind: "image" | "sticker" | "file" | "video";
  name?: string;
  size?: number;
};

export type DiaryEntry = {
  id: string;
  date: string;
  author: "dsh" | "pc" | string;
  text: string;
  /** 当天心情：一个短词（开心/平静/累…），空字符串 = 没记 */
  mood?: string;
  media: DiaryMedia[];
  createdAt: number;
};

export function mediaUrl(mediaId: string): string {
  return apiBase + "/media/" + mediaId;
}

export function subscribe(handler: (event: HostEvent) => void): () => void {
  const source = new EventSource(apiBase + "/events");
  source.onmessage = (message) => {
    try {
      handler(JSON.parse(message.data) as HostEvent);
    } catch {
      // 坏事件忽略
    }
  };
  return () => source.close();
}

export function isPayloadType(value: string): value is Payload["type"] {
  return (
    ["text", "image", "video", "voice", "file", "sticker", "system", "call-offer", "call-answer", "call-ice"] as string[]
  ).includes(value);
}