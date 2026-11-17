const { contextBridge, ipcRenderer, webUtils } = require("electron");

contextBridge.exposeInMainWorld("whale", {
  info: () => ipcRenderer.invoke("app:info"),
  openFiles: () => ipcRenderer.invoke("file:open"),
  readFile: (filePath: string) => ipcRenderer.invoke("file:read", filePath),
  saveFile: (payload: { name: string; data: Uint8Array }) => ipcRenderer.invoke("file:save", payload),
  openFirewall: () => ipcRenderer.invoke("net:openFirewall") as Promise<{ ok: boolean; elevated?: boolean; reason?: string }>,
  openExternal: (url: string) => ipcRenderer.invoke("shell:openExternal", url),
  ffmpegStatus: () => ipcRenderer.invoke("video:ffmpeg") as Promise<{ installed: boolean; path: string }>,
  downloadFfmpeg: () => ipcRenderer.invoke("video:downloadFfmpeg") as Promise<{ ok: boolean; path?: string; reason?: string }>,
  compressVideo: (payload: { path: string; maxHeight?: number; crf?: number }) =>
    ipcRenderer.invoke("video:compress", payload) as Promise<{ ok: boolean; path?: string; reason?: string }>,
  onVideoProgress: (handler: (payload: { jobId?: string; timeMs?: number }) => void) => {
    const listener = (_event: unknown, payload: { jobId?: string; timeMs?: number }) => handler(payload);
    ipcRenderer.on("video:progress", listener);
    return () => ipcRenderer.removeListener("video:progress", listener);
  },
  onFfmpegDownload: (handler: (payload: { received: number; total: number; pct: number }) => void) => {
    const listener = (_event: unknown, payload: { received: number; total: number; pct: number }) => handler(payload);
    ipcRenderer.on("video:download", listener);
    return () => ipcRenderer.removeListener("video:download", listener);
  },
  reveal: (target: string) => ipcRenderer.invoke("shell:showItem", target),
  quit: () => ipcRenderer.invoke("app:quit"),
  setLoginItem: (enabled: boolean) => ipcRenderer.invoke("app:loginItem", enabled),
  loginItemState: () => ipcRenderer.invoke("app:loginItemState"),
  checkUpdate: (feedUrl: string) => ipcRenderer.invoke("update:check", feedUrl),
  dshPlugin: (action: "status" | "install" | "remove") => ipcRenderer.invoke("dsh:plugin", action),
  notify: (payload: { title: string; body: string; chatId: string }) => ipcRenderer.invoke("notify:show", payload),
  onNotifyOpen: (handler: (chatId: string) => void) => {
    const listener = (_event: unknown, chatId: string) => handler(chatId);
    ipcRenderer.on("notify:open", listener);
    return () => ipcRenderer.removeListener("notify:open", listener);
  },
  onTrayMuted: (handler: (muted: boolean) => void) => {
    const listener = (_event: unknown, muted: boolean) => handler(muted);
    ipcRenderer.on("tray:muted", listener);
    return () => ipcRenderer.removeListener("tray:muted", listener);
  },
  winMinimize: () => ipcRenderer.invoke("win:minimize"),
  winToggleMaximize: () => ipcRenderer.invoke("win:toggleMaximize"),
  winClose: () => ipcRenderer.invoke("win:close"),
  pathForFile: (file: File) => {
    try {
      return webUtils.getPathForFile(file);
    } catch {
      return "";
    }
  },
  onHostState: (handler: (payload: { running: boolean; code?: number }) => void) => {
    const listener = (_event: unknown, payload: { running: boolean; code?: number }) => handler(payload);
    ipcRenderer.on("host:state", listener);
    return () => ipcRenderer.removeListener("host:state", listener);
  },
});
