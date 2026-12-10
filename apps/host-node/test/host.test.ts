import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { WebSocket } from "ws";

import {
  SecureChannel,
  WhaleIdentity,
  WhaleMessage,
  WireFrame,
  b64,
  deriveSessionSecret,
  frameFromJson,
  frameToJson,
  fromB64,
  parsePairing,
} from "@whale/protocol";

import { HostService } from "../src/host.js";
import { MessageStore } from "../src/store.js";
import { resolvePaths } from "../src/paths.js";

process.env.WHALE_NO_BRIDGE = "1";

/** 模拟手机端的最小客户端（和 Flutter APK 走同一套字节协议）。 */
class TestClient {
  identity = WhaleIdentity.generate();
  channel: SecureChannel | null = null;
  master: Buffer | null = null;
  received: WireFrame[] = [];

  private constructor(private readonly socket: WebSocket) {}

  static async connect(port: number): Promise<TestClient> {
    const socket = new WebSocket("ws://127.0.0.1:" + port);
    await new Promise<void>((resolve, reject) => {
      socket.once("open", () => resolve());
      socket.once("error", reject);
    });
    const client = new TestClient(socket);
    socket.on("message", (data: Buffer) => void client.onData(data.toString()));
    return client;
  }

  private async onData(raw: string): Promise<void> {
    const json = JSON.parse(raw) as Record<string, unknown>;
    if ("e" in json && "c" in json) {
      if (!this.channel) return;
      this.received.push(frameFromJson(this.channel.open(json)));
      return;
    }
    const frame = frameFromJson(json);
    if (frame.type === "pair.ok") {
      this.master = deriveSessionSecret(this.identity, fromB64(frame.serverPublicKey));
      this.channel = SecureChannel.forClient(this.master);
    }
    this.received.push(frame);
  }

  sendPlain(frame: WireFrame): void {
    this.socket.send(JSON.stringify(frameToJson(frame)));
  }

  send(frame: WireFrame): void {
    if (!this.channel) {
      this.sendPlain(frame);
      return;
    }
    this.socket.send(JSON.stringify(this.channel.seal(frameToJson(frame))));
  }

  async pair(code: string, name = "测试手机"): Promise<void> {
    const payload = parsePairing(code);
    this.sendPlain({
      type: "pair.request",
      token: payload.token,
      deviceName: name,
      devicePublicKey: this.identity.publicKeyBase64,
    });
    await this.waitFor("welcome");
  }

  async waitFor(type: string, timeoutMs = 4000): Promise<WireFrame> {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const found = this.received.find((frame) => frame.type === type);
      if (found) return found;
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    throw new Error("等不到帧: " + type + "，收到 " + this.received.map((f) => f.type).join(","));
  }

  take(type: string): WireFrame[] {
    return this.received.filter((frame) => frame.type === type);
  }

  close(): void {
    this.socket.close();
  }
}

async function waitForMessage(client: TestClient, id: string): Promise<WireFrame> {
  const deadline = Date.now() + 4000;
  while (Date.now() < deadline) {
    const found = client.take("msg").find((frame) => frame.type === "msg" && frame.message.id === id);
    if (found) return found;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error("等不到消息回显: " + id);
}

describe("host-node 与手机端协议互通", () => {
  let host: HostService;
  let dir: string;

  const newClient = (): Promise<TestClient> => TestClient.connect(host.wsPort);

  const pairNew = async (name = "测试手机"): Promise<TestClient> => {
    host.beginPairing();
    const client = await newClient();
    await client.pair(host.pairingCode!, name);
    return client;
  };

  beforeAll(async () => {
    dir = mkdtempSync(path.join(tmpdir(), "whale-host-"));
    process.env.WHALE_WS_PORT = "0";
    process.env.WHALE_MEDIA_PORT = "0";
    process.env.WHALE_API_PORT = "0";
    host = new HostService(resolvePaths(dir));
    host.init();
    await host.start();
    expect(host.state).toBe("running");
  });

  afterAll(async () => {
    await host.stop();
    host.dispose();
    rmSync(dir, { recursive: true, force: true });
  });

  it("配对成功并下发 welcome 与会话列表", async () => {
    host.beginPairing();
    const client = await newClient();
    await client.pair(host.pairingCode!);
    expect(host.phoneOnline).toBe(true);
    expect(client.master).toBeTruthy();
    expect(host.mediaToken).toBe(b64(client.master!));
    const conversations = await client.waitFor("conversations");
    expect(conversations.type === "conversations" && conversations.conversations.length).toBeGreaterThanOrEqual(2);
    client.close();
  });

  it("手机发消息：主机加密回显 + ack，并落库", async () => {
    const client = await pairNew();
    const message: WhaleMessage = {
      id: "m_test_1",
      chatId: "chat",
      sender: "mobile",
      ts: Date.now(),
      seq: 0,
      status: "sending",
      payload: { type: "text", text: "你好呀" },
    };
    client.send({ type: "msg", message });
    const echo = await waitForMessage(client, "m_test_1");
    expect(echo.type === "msg" && echo.message.seq).toBeGreaterThan(0);
    expect(echo.type === "msg" && echo.message.status).toBe("delivered");
    const ack = await client.waitFor("ack");
    expect(ack.type === "ack" && ack.messageId).toBe("m_test_1");
    expect(host.messages.some((m) => m.id === "m_test_1")).toBe(true);
    client.close();
  });

  it("主机发消息：手机收到加密帧", async () => {
    const client = await pairNew();
    const sent = await host.sendText("从电脑发的");
    await new Promise((resolve) => setTimeout(resolve, 120));
    const frames = client.take("msg").filter((frame) => frame.type === "msg" && frame.message.id === sent.id);
    expect(frames.length).toBe(1);
    client.close();
  });

  it("媒体上传下载：Bearer 会话密钥鉴权", async () => {
    const client = await pairNew();
    const token = b64(client.master!);
    const body = Buffer.from("hello media");
    const upload = await fetch(
      "http://127.0.0.1:" + host.mediaPort + "/upload?name=a.txt&mime=text/plain",
      { method: "POST", headers: { authorization: "Bearer " + token }, body },
    );
    expect(upload.status).toBe(200);
    const record = (await upload.json()) as { id: string; size: number };
    expect(record.size).toBe(body.length);

    const download = await fetch("http://127.0.0.1:" + host.mediaPort + "/media/" + record.id, {
      headers: { authorization: "Bearer " + token },
    });
    expect(download.status).toBe(200);
    expect(await download.text()).toBe("hello media");

    const denied = await fetch("http://127.0.0.1:" + host.mediaPort + "/media/" + record.id);
    expect(denied.status).toBe(401);
    client.close();
  });

  it("媒体下载：中文文件名不能让响应头崩掉", async () => {
    const client = await pairNew();
    const token = b64(client.master!);
    const name = "月が綺麗ねと言われたいMS PGothic.ttf";
    const upload = await fetch(
      "http://127.0.0.1:" + host.mediaPort + "/upload?name=" + encodeURIComponent(name) + "&mime=font/ttf",
      { method: "POST", headers: { authorization: "Bearer " + token }, body: Buffer.from("font-bytes") },
    );
    expect(upload.status).toBe(200);
    const record = (await upload.json()) as { id: string };
    const download = await fetch("http://127.0.0.1:" + host.mediaPort + "/media/" + record.id, {
      headers: { authorization: "Bearer " + token },
    });
    expect(download.status).toBe(200);
    expect(await download.text()).toBe("font-bytes");
    client.close();
  });

  it("本地 API：状态、发消息、历史", async () => {
    const base = "http://127.0.0.1:" + host.apiPort;
    const health = (await (await fetch(base + "/health")).json()) as { protocol: number };
    expect(health.protocol).toBe(1);

    const state = (await (await fetch(base + "/state")).json()) as { conversations: unknown[] };
    expect(state.conversations.length).toBeGreaterThan(0);

    const reply = await fetch(base + "/send", {
      method: "POST",
      headers: { "content-type": "application/json" , "x-whale-token": host.apiToken },
      body: JSON.stringify({ text: "api 发的" }),
    });
    expect(reply.status).toBe(200);
    const sent = (await reply.json()) as { message: WhaleMessage };
    expect(sent.message.payload.type).toBe("text");

    const history = (await (await fetch(base + "/history?chatId=chat")).json()) as {
      messages: WhaleMessage[];
    };
    expect(history.messages.some((m) => m.id === sent.message.id)).toBe(true);
  });

  it("未知设备 hello 被拒绝，已配对设备 hello 能收到 welcome", async () => {
    const stranger = await newClient();
    stranger.sendPlain({
      type: "hello",
      deviceId: "dev_unknown",
      deviceName: "陌生设备",
      platform: "android",
      appVersion: "0.1.0",
      since: 0,
    });
    const error = await stranger.waitFor("error");
    expect(error.type === "error" && error.code).toBe("unpaired");
    stranger.close();

    const client = await pairNew();
    const again = await newClient();
    again.identity = client.identity;
    again.master = deriveSessionSecret(client.identity, fromB64(host.publicKeyBase64));
    again.channel = SecureChannel.forClient(again.master);
    again.sendPlain({
      type: "hello",
      deviceId: host.peer!.deviceId,
      deviceName: "测试手机",
      platform: "android",
      appVersion: "0.1.0",
      since: 0,
    });
    const welcome = await again.waitFor("welcome");
    expect(welcome.type).toBe("welcome");
    again.close();
    client.close();
  });

  it("日记：心情、日期都按选的那天存", () => {
    const first = host.addDiary({ date: "2026-12-01", author: "pc", text: "补写的日记", mood: "开心" });
    expect(first.date).toBe("2026-12-01");
    expect(first.mood).toBe("开心");
    const moodOnly = host.addDiary({ text: "", author: "pc", mood: "累" });
    expect(moodOnly.mood).toBe("累");
    expect(moodOnly.text).toBe("");
    const all = host.listDiaries(50);
    expect(all.some((item) => item.id === first.id && item.mood === "开心")).toBe(true);
  });

  it("群聊没了：新建会话只会建 AI 会话", async () => {
    const created = await host.createConversation("新会话", "三句话以内");
    expect(created.kind).toBe("ai");
    expect(created.id.startsWith("ai:")).toBe(true);
    await host.deleteConversation(created.id);
    expect(host.conversations.some((item) => item.id === created.id)).toBe(false);
  });

  it("删除会话：电脑↔手机那条删不掉，AI 会话能删", async () => {
    await host.deleteConversation("chat");
    expect(host.conversations.some((item) => item.id === "chat")).toBe(true);
    const created = await host.createConversation("删我", "");
    await host.deleteConversation(created.id);
    expect(host.conversations.some((item) => item.id === created.id)).toBe(false);
  });

  it("声音插件的音色列表：坏条目丢掉、存得住、能读回", () => {
    host.setVoiceOptions({
      voices: [
        { id: "vu01", engine: "rvc", name: "yu1", available: true },
        { id: "", engine: "gpt", name: "没 id", available: true },
        { id: "gpt1", engine: "gpt", name: "GPT 音色", available: false },
        { id: "weird", engine: "other", name: "奇怪引擎", available: true },
        { id: "vu01", engine: "rvc", name: "重复条目", available: true },
      ],
      defaults: { rvc: "vu01", gpt: null },
    });
    const options = host.voiceOptions();
    expect(options.voices.map((item) => item.id)).toEqual(["vu01", "gpt1"]);
    expect(options.voices.find((item) => item.id === "vu01")?.name).toBe("yu1");
    expect(options.voices.find((item) => item.id === "gpt1")?.available).toBe(false);
    expect(options.defaults.rvc).toBe("vu01");
    expect(options.defaults.gpt).toBeNull();
    expect(options.updatedAt).toBeGreaterThan(0);
  });

  it("老库里的群会话：启动时清掉，不只是藏起来", async () => {
    const dir2 = mkdtempSync(path.join(tmpdir(), "whale-host-group-"));
    try {
      // 先造一个带群会话的老库
      const seed = MessageStore.open(resolvePaths(dir2).dbPath);
      seed.saveConversation({ id: "group:old", title: "旧群", kind: "group", role: "", updatedAt: 1 });
      seed.saveConversation({ id: "chat", title: "聊天", kind: "chat", role: "", updatedAt: 1 });
      seed.close();

      const host2 = new HostService(resolvePaths(dir2));
      host2.init();
      expect(host2.conversations.some((item) => item.id === "group:old")).toBe(false);
      expect(host2.conversations.some((item) => item.id === "chat")).toBe(true);
      host2.dispose();
    } finally {
      rmSync(dir2, { recursive: true, force: true });
    }
  });
});
