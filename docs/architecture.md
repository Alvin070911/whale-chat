# 架构说明

## 组件

```
┌──────────── Windows（apps/desktop）───────────────┐
│ Flutter UI（双栏：会话列表 + 聊天页）               │
│  ├─ 本地服务（同进程后台 Isolate）                  │
│  │   ├─ WebSocket 47800   消息 / 回执 / 通话信令     │
│  │   ├─ HTTP 47801        媒体上传 / 下载            │
│  │   ├─ mDNS 广播 _whalechat._tcp                    │
│  │   └─ SQLite 全量库 + 媒体目录（按 sha256 命名）   │
│  └─ 本地 API 127.0.0.1:47802  ← DSH 插件连这里       │
└─────────────────────────────────────────────────────┘
                ▲  局域网 / QR 配对 / AES-256-GCM
                ▼
┌──────────── Android（apps/mobile）─────────────────┐
│ Flutter UI（单栏 + 抽屉）                            │
│  ├─ SQLite（最近 30 天）+ 按需拉媒体                 │
│  ├─ 前台服务保活 + 通知                              │
│  └─ WebRTC（通话，v1.2）                             │
└─────────────────────────────────────────────────────┘
```

## 关键约定

- **PC 是唯一的事实来源**：`seq` 由 PC 分配，手机只读；手机端消息先本地乐观落库（`status=sending`），收到 PC 的 `msg` 回显后再对齐 `seq`。
- **本地服务跑在桌面端进程内**（后台 Isolate），不单独做守护进程；托盘关闭窗口时进程继续驻留。
- **媒体不进数据库**：DB 只存元数据与 `mediaId`（`sha256`），文件按内容寻址存放在媒体目录。
- **DSH 只连 127.0.0.1**:47802，不感知局域网、不持有配对私钥。
- **拨号顺序**：手机扫码 → 直连 PC 的 47800；不做打洞、不走 STUN/TURN。

## 分层

| 层 | 桌面端 | 手机端 |
|---|---|---|
| UI | `lib/src/home_page.dart` 等 | 同 |
| 状态 | Riverpod（M1 引入） | Riverpod |
| 传输 | `dart:io` WebSocket + 自研 HTTP | `web_socket_channel` |
| 协议 | `packages/protocol` | 同（同一个包，path 依赖） |
| 存储 | `drift` + SQLite | `drift` + SQLite（30 天） |

## 里程碑与代码的对应

| 阶段 | 落点 |
|---|---|
| M0 | 环境、骨架、`packages/protocol` ✅ |
| M1 | 桌面 `lib/src/host_service/`（WS/HTTP/同步）、手机 `lib/src/pairing/` |
| M2 | 媒体、贴纸、搜索、长按菜单 |
| M3 | 语音/视频消息（`record` / `image_picker` / `video_player`） |
| M4 | WebRTC 通话（`flutter_webrtc` + `call` 帧） |
| M5 | 气泡主题编辑器 + 主题包（JSON schema） |
| M6 | `plugins/dsh-whale-chat`（Node）+ TTS 语音输出 |
