# 架构说明

鲸聊 = 一个 Windows 主机 + 任意多台 Android 手机 + 一个跑在 DSH 里的 AI 插件。
没有云端服务，所有数据都在主机电脑上。

## 组件

```text
┌────────────── Windows（apps/desktop-ui + apps/host-node）──────────────┐
│ Electron 主进程                                                        │
│  ├─ 子进程：host.mjs（Node，主机服务）                                  │
│  │   ├─ WebSocket  47800   消息 / 回执 / 同步 / 装扮 / 空间              │
│  │   ├─ HTTP       47801   媒体上传下载（Bearer 会话密钥鉴权）           │
│  │   └─ HTTP       47802   本机 API（仅 127.0.0.1，带 x-whale-token）    │
│  ├─ SQLite（node:sqlite，WAL）+ 媒体目录（按 sha256 命名）               │
│  └─ 渲染进程：React 18 + Vite（聊天 / 空间 / 日记 / 设置）              │
└────────────────────────────────────────────────────────────────────────┘
        ▲ 局域网直连 / 扫码配对 / X25519 + AES-256-GCM
        ▼
┌────────────── Android（apps/android-kotlin）──────────────────────────┐
│ Kotlin + Jetpack Compose（minSdk 29 / targetSdk 37）                    │
│  ├─ Room/SQLite 本地缓存（最近历史）+ 按需拉媒体                        │
│  ├─ 录音 / 拍照 / 选文件 / 视频压缩                                     │
│  └─ WebSocket 客户端（协议与 TS 实现逐字节兼容）                        │
└────────────────────────────────────────────────────────────────────────┘

DSH Desktop（同一台 Windows）
  └─ 插件 dsh-whale-chat-plugin
       ├─ 连 47802 的 /plugin/events（SSE）收消息、POST /reply 回消息
       ├─ sessionController.prompt(…) 驱动 DSH 的 AI 会话
       ├─ 可选：dsh-voice-studio（说话 / 翻唱）、画图插件、faster-whisper（听写）
       └─ 把读取到的音色列表 POST /voice-options 给桌面下拉框
```

## 关键约定

- **PC 是唯一事实来源**：`seq` 由主机统一分配，手机只读；手机发送先本地乐观显示（`status=sending`），
  收到主机回显后对齐。
- **消息加密**：配对后用 X25519 协商出会话密钥，HKDF-SHA256 派生 64 字节，AES-256-GCM 封装每一帧。
- **媒体不进数据库**：DB 只存元数据与 `mediaId`（sha256），文件按内容寻址放在 `media/`。
- **DSH 只连本机 127.0.0.1:47802**：不感知局域网，也不持有配对私钥。
- **不做打洞/中继**：手机扫码后直连电脑的 47800，换网络就两边都换。

## 目录与职责

| 目录 | 职责 |
|---|---|
| `apps/host-node/` | 主机：协议服务、配对、SQLite、媒体、装扮、空间、本机 API |
| `apps/desktop-ui/` | 桌面界面（Electron + React）、打包脚本、防火墙修复 |
| `apps/android-kotlin/` | 安卓客户端（Kotlin + Compose） |
| `packages/protocol-ts/` | 协议 TypeScript 实现（加密 / 帧 / 黄金向量），主机与界面共用 |
| `packages/protocol/` | 早期 Dart 实现（旧 Flutter 端遗留，仅作对照） |
| `plugins/dsh-whale-chat-plugin/` | DSH 插件：会话桥接、人格、行为层、语音/日记/表情包 |
| `installer/` | Inno Setup 安装包脚本 |

## 生命周期

1. Electron 启动 → 拉起 `host.mjs` 子进程 → 主机监听 47800/47801/47802
2. 界面连 `/state` + `/events`（SSE），显示会话与消息
3. DSH 插件连 `/plugin/events`，`/plugin/hello` 后界面显示「插件在线」
4. 关窗口 = 隐藏到托盘，主进程和主机继续跑；托盘「退出」才真退
