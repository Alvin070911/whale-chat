# 鲸聊 WhaleChat

局域网内的 1 对 1 即时通讯：**Windows 当主机，Android 当手机端**，不联云、不需要域名和证书。
主用途是给 PC 上的 DeepSeek Harness 当「嘴和耳朵」，同时也能当跨设备的文件 / 笔记传输工具。

> 状态：**已换成 Electron + Kotlin 新栈**（v0.4.0 桌面 / v0.4.0 安卓）。0.4.0 起支持装扮（头像框 / 九宫格气泡 / 挂件 / 动态背景）与减弱动效。
> 协议与端口完全兼容旧版，旧 APK 仍可连接新主机。
> 新栈怎么构建、接口有哪些，见 [docs/新栈说明.md](docs/新栈说明.md)；MVP 时期的设计见 [docs/MVP-交付说明.md](docs/MVP-交付说明.md)。

| 交付物 | 说明 |
|---|---|
| `dist/WhaleChatSetup-0.4.0.exe` | Windows 安装包（Electron，安装后常驻托盘） |
| `dist/whalechat-kotlin-0.4.0.apk` | Android 安装包（Kotlin + Compose，Android 10+） |
| `dist/latest.json` | 自动更新清单（版本 + 下载地址 + sha256），由 `npm run release` 生成 |

## 目录结构

```
whale-chat/
├─ apps/host-node/         电脑主机服务（Node + TS：WebSocket / 媒体 / 本地 API / SQLite）
│    ├─ host.ts           主体：连接、收发、会话
│    ├─ pairing-service.ts 配对会话与 hello 校验（纯函数，好测）
│    ├─ space-service.ts   空间的全部读写（说说/相册/留言）
│    ├─ deco-catalog.ts    装扮协议组装（按规范第 4 章 clamp 后下发）
│    ├─ deco-service.ts    装扮帧读写（set / get / catalog）
│    ├─ assets/deco/       装扮资源（程序化生成的 PNG，随包发布）
│    ├─ api-server.ts      本地 HTTP API（127.0.0.1:47802，含 /deco 与 /deco/*）
│    └─ media-server.ts    47801：媒体上传下载 + 装扮静态资源
├─ apps/desktop-ui/        电脑界面（Electron + React + TS + Vite）+ 打包脚本
├─ apps/android-kotlin/    安卓客户端（Kotlin + Jetpack Compose，协议自带向量测试）
├─ packages/protocol/      协议的 Dart 实现（旧 Flutter 端仍在用，也是黄金向量来源）
├─ packages/protocol-ts/   TypeScript 实现，与 Dart 逐字节兼容
├─ plugins/dsh-whale-chat/ DSH 桥（人设 + 多气泡 + 思考过程）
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

# 重新生成装扮资源（改脚本后跑一次即可）
node scripts/gen-deco-assets.mjs

npm run test:smoke                            # 19 项回归（主机要在跑）
npm run release                               # 生成 dist/latest.json
```

回归覆盖：配对 / 未配对被拒 / 重连 / 解除后重连被拒 / 发消息 / 历史 / 删除 /
说说赞评删 / 建群改成员 / 通话信令 / 导出 / 日志，共 19 条断言。

## 现在能干什么

- 扫码配对（一次性 token + X25519 + AES-256-GCM 加密通道），未配对设备连不上
- 文字 / 图片 / 视频 / 语音 / 文件 / 贴纸；乐观发送 + 主机回显补 seq
- 已送达 / 已读回执、正在输入；手机重连按 `seq` 增量同步
- 多个会话：普通聊天 + 任意多个 AI 会话（不同人设 / 不同任务）
- AI 回复带「思考过程」，默认折叠，点箭头展开看 DSH 的真实推理
- 文件拖进输入框先停在上面，写完文字一起发；Enter 发送、Shift+Enter 换行
- 语音 / 视频通话（WebRTC，信令走同一条加密连接）
- 主题编辑器（深浅色、强调色、圆角、字号）、托盘常驻、开机启动按需
- 空间：说说 / 相册 / 留言板 / 信息，桌面和手机都能发、点赞、评论
- 群聊：建群、群成员管理（开关「大肥鱼」与每台手机），群消息显示发送者
- 多设备：可以同时配多台手机，每台独立密钥与通道，配新设备不会挤掉旧的
- 导出聊天记录（JSON / TXT）、查看运行日志、一键导出诊断包
- 桌面设置是整页（外观 / AI / 通知 / 连接与更新），「我的主页」与设置分开

## 装扮与动效（0.4.0 起）

按 [聊天窗口视觉与动效规范 v2.2] 实现，落地说明与偏差清单见
[docs/装扮与动效-实现说明.md](docs/装扮与动效-实现说明.md)。

- **装扮**：头像框（三层：框在头像后 / 头像上）、九宫格聊天气泡、装饰挂件（8 个锚点）、
  动态聊天背景。全部走协议下发，两端一致。
- **动效**：输入框聚焦、发送飞入、输入框高度自适应、表情面板、新消息滑入、录音波纹、
  发送按钮状态、聊天背景漂移，共 8 类。
- **减弱动效**：设置 → 装扮 → 动效强度（跟随系统 / 全开 / 减弱），
  系统「减少动画」开关也会被识别。
- **资源**：`node scripts/gen-deco-assets.mjs` 程序化生成 PNG（含 `.9.png` 与 `_web.png` 两份），
  随安装包发布，不需要 CDN。

## 老的 Flutter 版本

现在仍然能连上新栈的主机（协议没变），保留作回退和对照。

## 现在能做什么

**聊天**：文字 / 语音 / 图片 / 视频 / 文件，局域网直连，端到端加密（X25519 + AES-256-GCM）。
多设备配对，消息带发送者归因。

**装扮**：头像框 / 聊天气泡 / 挂件 / 聊天背景，内置若干套，也支持用户上传自己的
（气泡按九宫格画、框整张图、背景整图 cover），上传后可删除。

**表情包**：上传时起名字，桌面和手机都能手动点发；AI 也知道有哪些，
在回复里写 `[表情:名字]` 就会真的把那张图发出去。

**AI 人格**：桌面端九段编辑器（开头三句 / 硬格式 / 称呼 / 怎么说话 / 不许说 / 情绪 / 底线 /
短语库 / 示例），支持导入导出 `.md`；手机端可整段编辑。

**行为层**：走神不回、观望窗口、手滑打错字、发完撤回、主动开口，全部有开关和数字输入，
默认值照着"像人不像机器"调。

**其它**：视频压缩（压缩/原图二选一）、聊天记录导出导入、存储占用统计与清理、
搜索命中高亮、消息列表窗口化。

---

## 怎么构建

```bash
npm ci
npm run build:host          # 主机
npm run build:ui            # 桌面界面
npm run test                # 协议 + 主机 + 插件（共 35 个用例）
npm run package             # 打 exe（需要本机装 Inno Setup）
```

安卓：

```bash
cd apps/android-kotlin
./gradlew assembleRelease   # 没有 keystore 时自动用 debug 签名
```

## 怎么发版

```bash
# 1. 改版本号：package.json、apps/desktop-ui/package.json、installer/*.iss
# 2. 提交后打标签
git tag v0.4.2 && git push origin v0.4.2
```

打上 `v*` 标签后，GitHub Actions 会自动：跑测试 → 打 Windows 安装包 → 打 APK →
生成 `latest.json` → 三样一起挂到 Release。客户端检查更新就是读这个 `latest.json`。

---

