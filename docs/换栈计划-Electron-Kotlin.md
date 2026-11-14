# 换栈计划：Electron + TypeScript / Kotlin

已确认的五个决定：

| 问题 | 决定 |
|---|---|
| 先做哪端 | **两端同时开工** |
| 新旧要互通吗 | **必须互通，边写边换** |
| Windows 服务形态 | **独立 Node 服务 + Electron 只做 UI** |
| 界面 | **借机重做** |
| 前端框架 | **React + TypeScript + Vite** |

## 目标结构

```text
whale-chat/
├─ apps/host-node/       独立 Node 主机服务（WS 47800 / 媒体 47801 / 本地 API 47802 / SQLite / 加密 / 配对）
├─ apps/desktop-ui/      Electron + React + TS + Vite 的界面，只通过本地 API 和主机通信
├─ apps/android-kotlin/  Kotlin + Compose 的安卓端
├─ packages/protocol-ts/ TS 版协议（与 Dart 版字节兼容）✅ 已完成
├─ packages/protocol/    原 Dart 协议，留给现有 Flutter 客户端过渡
└─ plugins/dsh-whale-chat/  DSH 桥（Node，直接复用）
```

## 为什么先做 protocol-ts

协议是唯一的契约：Dart 版和 TS 版必须能互解码、互解密。
所以先把它抽出来，用 **Dart 生成测试向量、TS 逐字节比对** 的方式验收。

已验证（`packages/protocol-ts`，15 个测试全过）：

- 同一私钥推出来的 X25519 公钥一致；
- X25519 + HKDF-SHA256 得到的 64 字节会话密钥与 Dart 完全一致；
- 同一把密钥、同一个计数器加密出来的 AES-256-GCM 密文**逐字节相同**；
- TS 能解开 Dart 加密的帧；篡改/重放会被拒绝；
- 消息 JSON 解析后再序列化与 Dart 输出完全一致。

这条打通了，"旧 APK 连新主机" 才有底气。

## 阶段

1. **协议层**：TS 版完成（✅），Kotlin 版对着同一组向量写。
2. **主机服务**：`apps/host-node` 先做配对 + 消息 + 同步 + 媒体 + 本地 API，能跑通现有 Flutter APK。
3. **桌面 UI**：Electron + React 重做界面（会话/聊天/主题/设置/通话）。
4. **安卓端**：Kotlin + Compose，对着 Node 主机联调（旧主机也能连，便于逐步替换）。
5. **打包**：electron-builder 出 exe；Kotlin 出 APK。

## 过渡期约束

- 线上协议**字节不变**（版本号还是 1），只加不改；
- 新版包和旧版包要能同时连同一个主机；
- 现行 Flutter 版保持可用，直到新端功能追平再下线。
