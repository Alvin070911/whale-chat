# 鲸聊 WhaleChat

局域网内的 1 对 1 即时通讯：**Windows 当主机，Android 当手机端**，不联云、不需要域名和证书。
主用途是给 PC 上的 DeepSeek Harness 当「嘴和耳朵」，同时也能当跨设备的文件 / 笔记传输工具。

> 状态：**已换成 Electron + Kotlin 新栈**（v0.2.0 桌面 / v0.3.0 安卓）。
> 协议与端口完全兼容旧版，旧 APK 仍可连接新主机。
> 新栈怎么构建、接口有哪些，见 [docs/新栈说明.md](docs/新栈说明.md)；MVP 时期的设计见 [docs/MVP-交付说明.md](docs/MVP-交付说明.md)。

| 交付物 | 说明 |
|---|---|
| `dist/WhaleChatSetup-0.2.0.exe` | Windows 安装包（Electron，安装后常驻托盘） |
| `dist/whalechat-kotlin-0.3.0.apk` | Android 安装包（Kotlin + Compose，Android 10+） |

## 目录结构

```
whale-chat/
├─ apps/host-node/         电脑主机服务（Node + TS：WebSocket / 媒体 / 本地 API / SQLite）
├─ apps/desktop-ui/        电脑界面（Electron + React + TS + Vite）+ 打包脚本
├─ apps/android-kotlin/    安卓客户端（Kotlin + Jetpack Compose，协议自带向量测试）
├─ packages/protocol/      协议的 Dart 实现（旧 Flutter 端仍在用，也是黄金向量来源）
├─ packages/protocol-ts/   TypeScript 实现，与 Dart 逐字节兼容
├─ plugins/dsh-whale-chat/ DSH 桥（人设 + 多气泡 + 思考过程）
├─ apps/desktop/ apps/mobile/  旧的 Flutter 双端，保留作参考
├─ docs/                   协议、架构、新栈说明
└─ toolchain/              本地工具链（Flutter / Android SDK，不入库）
```

## 常用命令

```powershell
npm install                                  # 装 Node 侧依赖（镜像已配好）

npm run build --workspace @whale/protocol
npm run build --workspace @whale/host
npm test  --workspace @whale/host            # 主机 + 手机协议互通测试

cd apps/desktop-ui; npm run dev              # 界面（另开终端跑主机）
node apps/host-node/dist/bin.js              # 主机服务

cd apps/desktop-ui; npm run package          # 出 exe 安装包

cd apps/android-kotlin; .\gradlew.bat :app:assembleRelease   # 出 APK
```

## 现在能干什么

- 扫码配对（一次性 token + X25519 + AES-256-GCM 加密通道），未配对设备连不上
- 文字 / 图片 / 视频 / 语音 / 文件 / 贴纸；乐观发送 + 主机回显补 seq
- 已送达 / 已读回执、正在输入；手机重连按 `seq` 增量同步
- 多个会话：普通聊天 + 任意多个 AI 会话（不同人设 / 不同任务）
- AI 回复带「思考过程」，默认折叠，点箭头展开看 DSH 的真实推理
- 文件拖进输入框先停在上面，写完文字一起发；Enter 发送、Shift+Enter 换行
- 语音 / 视频通话（WebRTC，信令走同一条加密连接）
- 主题编辑器（深浅色、强调色、圆角、字号）、托盘常驻、开机启动按需

## 老的 Flutter 版本

`apps/desktop` 和 `apps/mobile` 是换栈之前实现，功能齐全（通话、录音、主题导入），
现在仍然能连上新栈的主机（协议没变），保留作回退和对照。
