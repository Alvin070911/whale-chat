# 鲸聊 WhaleChat

局域网内的 1 对 1 即时通讯：**Windows 当主机，Android 当手机端**，不联云、不需要域名和证书。
主用途是给 PC 上的 DeepSeek Harness 当「嘴和耳朵」，同时也能当跨设备的文件 / 笔记传输工具。

> 状态：**MVP（v0.1.0）已完成** —— 扫码配对、加密文字/图片/文件/贴纸、已读与输入中、离线补发、历史搜索、通知与开机自启。
> 安装包在 `dist/`，安装与使用见 [docs/MVP-交付说明.md](docs/MVP-交付说明.md)。

| 交付物 | 说明 |
|---|---|
| `dist/WhaleChatSetup-0.1.0.exe` | Windows 端安装包 |
| `dist/whalechat-0.1.0.apk` | Android 端安装包（Android 10+） |

![桌面端](docs/m1-desktop.png)

## 目录结构

```
whale-chat/
├─ apps/desktop/           Flutter Windows 端（主机：消息中转 / 存储 / 本地 API）
├─ apps/mobile/            Flutter Android 端（单栏聊天 + 扫码配对）
├─ packages/protocol/      双端共用的消息模型、控制帧、二进制分片（纯 Dart，带单测）
├─ plugins/dsh-whale-chat/ DSH 插件（M6）
├─ docs/                   协议、架构说明
└─ toolchain/              本地工具链（Flutter / Android SDK / 安装包，已 gitignore）
```

## 开发环境

工具链都放在仓库内的 `toolchain/`（不入库）：

| 组件 | 位置 |
|---|---|
| Flutter 3.50.0 stable / Dart 3.14 | `toolchain/flutter` |
| Android SDK（platform 35/36、build-tools 35/36、platform-tools） | `toolchain/android-sdk` |
| JDK 17（Microsoft OpenJDK 17.0.21） | `C:\Program Files\Microsoft\jdk-17.0.21.21-hotspot` |
| Visual Studio 2022 Community（Desktop C++ 工作负载 + Windows SDK） | `C:\Program Files\Microsoft Visual Studio\2022\Community` |

用户环境变量已写入 `ANDROID_HOME`、`ANDROID_SDK_ROOT`、`FLUTTER_ROOT`，并把
`toolchain/flutter/bin`、`toolchain/android-sdk/platform-tools`、`toolchain/android-sdk/cmdline-tools/latest/bin` 加进 `PATH`。
新开的终端里直接 `flutter doctor` 即可。

## 常用命令

```powershell
flutter doctor -v                          # 环境自检
cd apps/desktop; flutter run -d windows    # 跑 Windows 端
cd apps/mobile;  flutter run -d <设备>      # 跑 Android 端
cd packages/protocol; dart test            # 协议单测（模型 / 帧 / 分片）
```

## 现在能干什么

- 扫码配对（一次性 token + X25519 + AES-256-GCM 加密通道），未配对设备连不上
- 文字 / 图片 / 文件 / 贴纸，两端都通；乐观发送 + 主机回显补 seq
- 已送达 / 已读回执、正在输入
- 离线补发：手机重连按 `seq` 增量同步
- 长按（右键）菜单：复制 / 引用 / 删除；历史消息搜索
- 通知（Android，后台时）、开机自启（Windows）
- 本地 API `127.0.0.1:47802` 已给 DSH 留好：`/health`、`/send`、`/messages` 长轮询

第二批已补：待发送区（附件先攒后发）、拖拽文件、回车发送/Shift+回车换行、应用内图片查看与视频播放、
文件与媒体下载、语音消息（电脑可录可放，手机可放）、托盘常驻（关窗不退出）、气泡主题编辑器与主题包导入导出。

v1.2 / v1.3 已补：WebRTC 语音/视频通话（局域网直连）、气泡主题编辑器和主题包导入导出、
AI 会话拆分与思考过程展示、DSH 桥脚本。

还没做：手机端录音、手机端套用主题包、DSH 桥的凭据自动透传。

## 构建产物

```powershell
cd apps/desktop; flutter build windows --debug
# → build/windows/x64/runner/Debug/whale_chat_desktop.exe  （窗口标题 WhaleChat 鲸聊）

cd apps/mobile; flutter build apk --debug
# → build/app/outputs/flutter-apk/app-debug.apk          （debug 包 155 MB，多 ABI + 调试符号）

cd packages/protocol; dart test                          # 33 个单测
```

## 端口约定

| 端口 | 用途 |
|---|---|
| 47800/tcp | WebSocket：消息、回执、通话信令 |
| 47801/tcp | HTTP：媒体上传 / 下载 |
| 47802/tcp | 本地 API，仅 `127.0.0.1`，供 DSH 插件使用 |

## 边界

- 只在同一局域网可用；PC 关机或换网时手机端不可用（无服务器的代价）。
- 不接 QQ / 腾讯协议，不依赖 NapCat；不做公网、多用户、群聊。
