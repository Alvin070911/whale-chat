const { contextBridge, ipcRenderer, webUtils } = require("electron");

contextBridge.exposeInMainWorld("whale", {
  info: () => ipcRenderer.invoke("app:info"),
  openFiles: () => ipcRenderer.invoke("file:open"),
  readFile: (filePath: string) => ipcRenderer.invoke("file:read", filePath),
  saveFile: (payload: { name: string; data: Uint8Array }) => ipcRenderer.invoke("file:save", payload),
  openExternal: (url: string) => ipcRenderer.invoke("shell:openExternal", url),
  reveal: (target: string) => ipcRenderer.invoke("shell:showItem", target),
  quit: () => ipcRenderer.invoke("app:quit"),
  setLoginItem: (enabled: boolean) => ipcRenderer.invoke("app:loginItem", enabled),
  loginItemState: () => ipcRenderer.invoke("app:loginItemState"),
  checkUpdate: (feedUrl: string) => ipcRenderer.invoke("update:check", feedUrl),
  dshPlugin: (action: "status" | "install" | "remove") => ipcRenderer.invoke("dsh:plugin", action),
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
