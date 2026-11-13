# 鲸聊线上协议 v1

> 实现：`packages/protocol`（纯 Dart）。改协议先改这份文档，再改代码和单测。

## 1. 传输

| 通道 | 端口 | 内容 |
|---|---|---|
| WebSocket | 47800 | JSON 控制帧 + 二进制媒体分片 |
| HTTP | 47801 | 媒体上传 `POST /media`、下载 `GET /media/<id>` |
| HTTP（本机） | 47802 | DSH 插件用的本地 API，仅绑 `127.0.0.1` |

媒体本身不进 WebSocket：小图/语音（≤ 512 KiB）可以走分片直发，原图/视频一律走 HTTP，消息里只放 `mediaId`。

## 2. 控制帧

线上形态：

```json
{"v": 1, "type": "msg", "id": "f-1", "body": { }}
```

`v` 为协议版本（当前 **1**，不兼容改动才 +1）；`id` 是可选的帧 id，用于回执关联；`body` 是该类型自己的字段。

| type | 方向 | body |
|---|---|---|
| `hello` | 手机 → PC | `deviceId, deviceName, platform, appVersion, since` |
| `welcome` | PC → 手机 | `serverName, cursor, paired` |
| `pair.request` | 手机 → PC | `token, deviceName, devicePublicKey` |
| `pair.ok` | PC → 手机 | `deviceId, serverPublicKey, pairedAt` |
| `msg` | 双向 | 一条完整消息（见下） |
| `ack` | 双向 | `messageId, status`（只允许 `delivered` / `read`） |
| `typing` | 双向 | `chatId, typing` |
| `sync.req` | 手机 → PC | `after, limit`（默认 200） |
| `sync.res` | PC → 手机 | `messages[], cursor, hasMore` |
| `call` | 双向 | `callId, signal(offer/answer/ice/bye), media, sdp?, candidate?` |
| `ping` / `pong` | 双向 | 空 |
| `error` | 双向 | `code, message` |

## 3. 消息

```json
{
  "id": "m-1",
  "chatId": "main",
  "sender": "mobile",
  "ts": 1763000000000,
  "seq": 7,
  "replyTo": null,
  "status": "sent",
  "type": "text",
  "payload": {"text": "你好"}
}
```

- `seq`：**PC 统一分配**，单会话内单调递增；手机靠它增量同步、去重、排序。
- `status`：`sending → sent → delivered → read`，失败为 `failed`。
- `sender`：`pc` / `mobile` / `dsh`（DSH 的自动回复标 `dsh`，UI 上可以区分）。
- `type` 与 `payload` 一一对应，解码时交叉校验，不一致直接拒绝。

| type | payload |
|---|---|
| `text` | `text`（≤ 100000 字符） |
| `image` | `mediaId, width?, height?, size?, mimeType?, caption?` |
| `video` | `mediaId, durationMs, width?, height?, size?, mimeType?, thumbMediaId?` |
| `voice` | `mediaId, durationMs, size?, mimeType` |
| `file` | `mediaId, name, size, mimeType` |
| `sticker` | `stickerId, packId?` |
| `system` | `text, code?` |
| `call-offer` / `call-answer` / `call-ice` | `callId, phase, sdp? / candidate?` |

## 4. 二进制分片

```
[magic 0x57:1][headerLen:2 BE][header:utf8 JSON][data]
header = {"t":"<transferId>","i":<index>,"n":<total>}
```

- 单片数据上限 64 KiB，单次传输上限 512 MiB，最多 8 路并发。
- 乱序可拼、重复分片直接忽略（允许对端重传）。
- 接收端 `ChunkAssembler` 拼齐后返回完整 `Uint8List`。

## 5. 配对与加密（M1 落地）

1. PC 生成 X25519 密钥对，展示二维码：`whale://pair?host=<ip>&port=47800&token=<一次性>&fp=<公钥指纹>`。
2. 手机扫码 → 连 WS → 发 `pair.request`（token + 自己的公钥）。
3. PC 校验 token（一次性、5 分钟过期）→ 存对端公钥 → 回 `pair.ok` → 双方各算共享密钥。
4. 之后所有帧用 AES-256-GCM 封装：`nonce = seq 前缀`，带 `seq` 防重放；未配对设备直接断开。
5. 私钥：Windows 用 DPAPI，Android 用 Keystore。

## 6. 离线与同步

- PC 存全量并维护 `serverSeq`；手机存最近 30 天。
- 手机连上先发 `hello.since = 本机最大 seq`，PC 回 `welcome.cursor`；若 `cursor > since` 手机发 `sync.req`，PC 分页回 `sync.res`，直到 `hasMore == false`。
- 媒体不随同步下发，聊天页按需走 HTTP 拉取。
