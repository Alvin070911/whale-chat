import { createServer, IncomingMessage, Server, ServerResponse } from "node:http";
import { createHash } from "node:crypto";
import { createReadStream, existsSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { MessageStore, MediaRecord } from "./store.js";

export interface MediaOptions {
  store: MessageStore;
  mediaDir: string;
  authorize: (request: IncomingMessage) => boolean;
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

  private async handle(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const url = new URL(request.url ?? "/", "http://localhost");
    if (url.pathname === "/ping") {
      response.writeHead(200, { "content-type": "text/plain" });
      response.end("whalechat-media");
      return;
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
