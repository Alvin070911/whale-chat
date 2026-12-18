# DSH 插件：让 AI 住在鲸聊里

AI 不调用云端 API，也不在鲸聊主机里另起 headless 进程。
它跑在 **DSH Desktop** 里，通过鲸聊插件收发消息；插件一断，AI 会话就不回复。

## 安装

桌面端「设置 → AI → DSH 插件」点「安装」→ **重启 DSH Desktop**；或命令行：

```bash
cd plugins/dsh-whale-chat-plugin
node install.mjs            # 装进 ~/.dsh/profiles/desktop
node install.mjs --status   # 看状态
node install.mjs --remove   # 卸载（DSH 重启后生效）
```

装好后聊天窗口顶部显示「插件在线」；没装/没重启显示「插件离线 / 缺 DSH 插件」。

## 它怎么工作

```text
鲸聊界面 ──WS──> 主机 ──SSE /plugin/events──> 插件（DSH 进程内）
                                              │
                                              ├─ /conversations 拉会话列表
                                              ├─ sessionController.create / prompt
                                              ├─ session/event 收文本 → 拆气泡
                                              ├─ POST /reply、/send-media 回消息
                                              ├─ POST /diary、/voice-options 等
                                              └─ voice_studio（旧版叫 dfy_voice）/ 画图插件 / faster-whisper
```

- **客户端开着才工作**：SSE 连上 = 鲸聊客户端在跑；断开或没开就休眠——不主动开口、不写日记、不查音色，只按 2s → 3s → 5s 退避重连（日志只记断开/恢复各一次）
- 客户端关闭时，正在生成中的自动 turn 会被 `sessionController.cancel` 取消，不再继续烧 token
- **SSE 是主通道**：新消息、会话列表变化、回执都主动推；主机每 20 秒发一次心跳保持连接
- 收到没见过的会话 id（例如刚新建的 AI 会话）会先补拉一次 `/conversations`，再决定回不回
- 每个鲸聊会话对应一条 DSH session；新建会话第一轮把人设拼进 prompt，之后保持上下文
- 人格 / 行为层 / 本对话覆盖，完整规则见 [会话设置.md](会话设置.md)
- 每轮 prompt 带几行硬规则：`[表情:名字]` 发表情包、`[说:…]` 发语音、`[图:…]` 画图、`[Skip]` 不回
- 日记：22:30 自动写，**仅客户端开着时**；客户端没开就跳过，重新打开后约 15 秒仍在线才补写（凌晨 5 点前补昨天）。聊天里说「记一下」实时写；提到某天会把那天的日记注入 prompt。自动写日记的 prompt 会带人设并要求「不要调用任何工具」，避免被当成代码任务去翻文件
- **音色列表**：客户端连上后调用 `voice_studio(action=voices)`（旧版插件是 `dfy_voice`，两种都认）读本机可用音色 → `POST /voice-options` 给主机 →
  桌面「本对话设置」的下拉框只列真实装了的音色（音色模型不会上传）

## 配置（cordis.patch.yml）

插件本体配置在 DSH profile 的 `cordis.patch.yml`（安装脚本会写默认值）：

```yaml
- id: whale-chat
  name: dsh-whale-chat
  config:
    api: http://127.0.0.1:47802
    maxBubbles: 3
    maxChars: 30
    showReasoning: false
    dfyVoiceMode: gpt            # 说话引擎（具体音色在「本对话设置」里选）
    dfyVoiceId: ''               # 空 = 用声音插件里的默认音色
    dfyCoverVoiceId: ''          # 空 = 用声音插件里的默认翻唱音色
    voiceReplyMode: off          # 主人发语音时是否也回语音：off / mirror
    asrEnabled: true
    asrLanguage: zh
    diaryCatchUpDelayMs: 15000   # 客户端打开后等多久再补写漏掉的日记；刚打开就关掉不补
    proactiveCheckMs: 300000     # 主动开口的检查间隔（默认 5 分钟）
```

> 音色不再写死 id：装了哪个声音插件、注册了哪些音色，桌面下拉框就显示哪些；
> 全局默认音色由 `dsh-voice-studio` 自己的配置决定。

## 依赖（都可选）

| 能力 | 依赖 |
|---|---|
| 说话 / 翻唱 | [dsh-voice-studio](https://github.com/Alvin070911/dsh-voice-studio)（模型权重自行放置） |
| 画图 | 画图插件（`dsh-image-gen`） |
| 听懂语音 | 本地 faster-whisper，跑一次 `node asr/setup.mjs` |

## 排查

- 日志：`%USERPROFILE%\.dsh\whale-chat-plugin.log`
- 「插件离线」：DSH 重启了没 / 插件装进 desktop profile 没 / `node install.mjs --status`
- AI 不回复：看日志里有没有 `收到 ai:… seq=…`；没有就是主机没推过来（检查 pluginOnline、SSE 事件流）
- 语音不响：先确认 `dsh-voice-studio` 已装且在 DSH 里注册了 `voice_studio` 工具（旧版 `dsh-dfy-voice` 注册 `dfy_voice`），
  再看日志「已接上声音插件：voice_studio」
