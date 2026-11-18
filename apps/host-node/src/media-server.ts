import { createServer, IncomingMessage, Server, ServerResponse } from "node:http";
import { createHash } from "node:crypto";
import { createReadStream, existsSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { MessageStore, MediaRecord } from "./store.js";

export interface MediaOptions {
  store: MessageStore;
  mediaDir: string;
  authorize: (request: IncomingMessage) => boolean;
  /** 装扮资源目录：/deco/* 不需要鉴权（都是随安装包发的公开美术资源）。 */
  decoDir?: string;
  /** 表情包：给手机用的两个口子（手机够不着 127.0.0.1 的 API，只能走这里）。 */
  listStickers?: () => { id: string; name: string; mediaId: string }[];
  sendSticker?: (mediaId: string, name: string) => void | Promise<void>;
  /** 人格：手机也要能读能改（同样够不着 47802）。 */
  removeCustom?: (id: string) => boolean;
  addSticker?: (name: string, mediaId: string) => unknown;
  removeSticker?: (id: string) => void;
  getPersona?: () => string;
  setPersona?: (markdown: string) => void;
}

/** 47801：手机上传/下载媒体。会话密钥的 base64 当 Bearer token。 */
export class MediaHttpServer {
  private server: Server | null = null;
  private readonly options: MediaOptions;

  constructor(options: MediaOptions) {
    this.options = options;
  }

  port = 0;

  async start(port: number): Promise<void> {
    const server = createServer((request, response) => {
      this.handle(request, response).catch((error) => {
        try {
          response.writeHead(500, { "content-type": "text/plain" });
          response.end(String(error));
        } catch {
          // 连接已断
        }
      });
    });
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(port, "0.0.0.0", () => {
        const address = server.address();
        if (address && typeof address === "object") this.port = address.port;
        resolve();
      });
    });
    this.server = server;
  }

  async stop(): Promise<void> {
    await new Promise<void>((resolve) => {
      if (!this.server) return resolve();
      this.server.close(() => resolve());
    });
    this.server = null;
  }

  async saveMedia(bytes: Buffer, name: string, mime: string): Promise<MediaRecord> {
    const id = createHash("sha256").update(bytes).digest("hex");
    const file = path.join(this.options.mediaDir, id);
    if (!existsSync(file)) writeFileSync(file, bytes);
    const record: MediaRecord = { id, name, mime, size: bytes.length };
    this.options.store.saveMedia(record);
    return record;
  }

  /** 某个媒体 id 是否已经存过（校验用户上传的装饰）。 */
  has(id: string): boolean {
    const safe = id.replace(/[^A-Za-z0-9_.-]/g, "");
    if (!safe || safe !== id) return false;
    return existsSync(path.join(this.options.mediaDir, safe));
  }

  /** 手机侧的两个表情包接口：都走同一套 Bearer 鉴权。 */
  private async handleStickerApi(
    request: IncomingMessage,
    response: ServerResponse,
    url: URL,
  ): Promise<boolean> {
    if (url.pathname === "/stickers" && request.method === "GET") {
      const list = this.options.listStickers?.() ?? [];
      const body = JSON.stringify({ stickers: list });
      response.writeHead(200, {
        "content-type": "application/json; charset=utf-8",
        "access-control-allow-origin": "*",
      });
      response.end(body);
      return true;
    }
    if (url.pathname === "/sticker" && request.method === "POST") {
      const chunks: Buffer[] = [];
      for await (const chunk of request) chunks.push(chunk as Buffer);
      const text = Buffer.concat(chunks).toString("utf8");
      const payload = (JSON.parse(text || "{}") ?? {}) as { mediaId?: string; name?: string };
      if (payload.mediaId) await this.options.sendSticker?.(payload.mediaId, payload.name ?? "");
      response.writeHead(200, { "content-type": "application/json; charset=utf-8" });
      response.end('{"ok":true}');
      return true;
    }
    if (url.pathname === "/sticker-add" && request.method === "POST") {
      const chunks: Buffer[] = [];
      for await (const chunk of request) chunks.push(chunk as Buffer);
      const payload = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}") as { mediaId?: string; name?: string };
      const made = this.options.addSticker?.(payload.name ?? "", payload.mediaId ?? "");
      response.writeHead(200, { "content-type": "application/json; charset=utf-8" });
      response.end(JSON.stringify({ ok: !!made }));
      return true;
    }
    if (url.pathname === "/sticker" && request.method === "DELETE") {
      this.options.removeSticker?.(url.searchParams.get("id") ?? "");
      response.writeHead(200, { "content-type": "application/json; charset=utf-8" });
      response.end('{"ok":true}');
      return true;
    }
    if (url.pathname === "/deco-delete" && request.method === "POST") {
      const chunks: Buffer[] = [];
      for await (const chunk of request) chunks.push(chunk as Buffer);
      const payload = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}") as { id?: string };
      const ok = this.options.removeCustom?.(payload.id ?? "") ?? false;
      response.writeHead(200, { "content-type": "application/json; charset=utf-8" });
      response.end(JSON.stringify({ ok }));
      return true;
    }
    if (url.pathname === "/persona" && request.method === "GET") {
      response.writeHead(200, { "content-type": "application/json; charset=utf-8" });
      response.end(JSON.stringify({ markdown: this.options.getPersona?.() ?? "" }));
      return true;
    }
    if (url.pathname === "/persona" && request.method === "POST") {
      const chunks: Buffer[] = [];
      for await (const chunk of request) chunks.push(chunk as Buffer);
      const payload = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}") as { markdown?: string };
      this.options.setPersona?.(typeof payload.markdown === "string" ? payload.markdown : "");
      response.writeHead(200, { "content-type": "application/json; charset=utf-8" });
      response.end('{"ok":true}');
      return true;
    }
    return false;
  }

  private serveDeco(name: string, response: ServerResponse): void {
    const dir = this.options.decoDir;
    if (!dir || !/^[A-Za-z0-9_.-]+$/.test(name) || name.includes("..")) {
      response.writeHead(404);
      response.end();
      return;
    }
    const file = path.join(dir, name);
    if (!existsSync(file) || !statSync(file).isFile()) {
      response.writeHead(404);
      response.end();
      return;
    }
    const stat = statSync(file);
    const ext = path.extname(name).toLowerCase();
    const mime = ext === ".png" ? "image/png" : ext === ".webp" ? "image/webp" : ext === ".json" ? "application/json; charset=utf-8" : "application/octet-stream";
    response.writeHead(200, {
      "content-type": mime,
      "content-length": String(stat.size),
      // 资源名带内容语义，可以放心长缓存
      "cache-control": "public, max-age=31536000, immutable",
      "access-control-allow-origin": "*",
    });
    createReadStream(file).pipe(response);
  }

  private async handle(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const url = new URL(request.url ?? "/", "http://localhost");
    if (url.pathname === "/ping") {
      response.writeHead(200, { "content-type": "text/plain" });
      response.end("whalechat-media");
      return;
    }
    // 装扮资源公开可读，不校验 token —— 手机重连时也要能立刻拉到
    if ((request.method === "GET" || request.method === "HEAD") && url.pathname.startsWith("/deco/")) {
      this.serveDeco(url.pathname.slice("/deco/".length), response);
      return;
    }
    if (["/stickers", "/sticker", "/sticker-add", "/persona", "/deco-delete"].includes(url.pathname)) {
      if (!this.options.authorize(request)) {
        response.writeHead(401, { "content-type": "application/json; charset=utf-8" });
        response.end('{"error":"unauthorized"}');
        return;
      }
      if (await this.handleStickerApi(request, response, url)) return;
    }
    if (!this.options.authorize(request)) {
      response.writeHead(401);
      response.end();
      return;
    }
    if (request.method === "POST" && url.pathname === "/upload") {
      const name = url.searchParams.get("name") ?? "file";
      const mime = url.searchParams.get("mime") ?? "application/octet-stream";
      const bytes = await readBody(request, 200 * 1024 * 1024);
      const record = await this.saveMedia(bytes, name, mime);
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify({ id: record.id, size: record.size, name: record.name }));
      return;
    }
    if (request.method === "GET" && url.pathname.startsWith("/media/")) {
      const id = url.pathname.slice("/media/".length);
      const record = this.options.store.getMedia(id);
      const file = path.join(this.options.mediaDir, id);
      if (!record || !existsSync(file)) {
        response.writeHead(404);
        response.end();
        return;
      }
      const stat = statSync(file);
      response.writeHead(200, {
        "content-type": record.mime,
        "content-length": String(stat.size),
        // HTTP 头只能是 ASCII，中文名走 RFC 5987 的 filename*
        "content-disposition": contentDisposition(record.name),
      });
      createReadStream(file).pipe(response);
      return;
    }
    response.writeHead(404);
    response.end();
  }
}

export function contentDisposition(name: string): string {
  const ascii = name.replace(/[^\x20-\x7E]/g, "_").replace(/["\\]/g, "_");
  return 'inline; filename="' + ascii + '"; filename*=UTF-8\'\'' + encodeURIComponent(name);
}

export async function readBody(request: IncomingMessage, limit = 64 * 1024 * 1024): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of request) {
    const buffer = chunk as Buffer;
    total += buffer.length;
    if (total > limit) throw new Error("请求体过大");
    chunks.push(buffer);
  }
  return Buffer.concat(chunks);
}