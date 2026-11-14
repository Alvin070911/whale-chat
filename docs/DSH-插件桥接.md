# 让 DSH 通过鲸聊说话（和 QQ 桥接同一个思路）

## QQ 那套是怎么搭起来的

翻了一遍 `~/.dsh/profiles/desktop`：

```
~/.dsh/profiles/desktop/
├─ package.json                     ← dsh.profile.bundles 里列了要加载的插件
└─ node_modules/
   └─ dsh-im-bridge/                ← 这才是"像人"的部分
      ├─ package.json               （type: module，exports "./index.js"）
      ├─ cordis.patch.yml           ← 告诉 DSH：插一个 id 叫 im-bridge 的插件
      └─ index.js                   ← Cordis 插件本体，export inject = ['sessionController']
```

NapCat 只负责登录 QQ 收发 OneBot 消息，**一句回复都不生成**。
真正的语言逻辑全在 `dsh-im-bridge` 这个插件里，它跑在 DSH 进程内，
所以能直接 `ctx.sessionController.create() / prompt()` 驱动 DSH 本体，
AI 手里的工具（画图、语音、浏览器、ComfyUI）全都能用。

## 鲸聊现在有两条路

| | 现在的「桥」 | DSH 插件（新增） |
|---|---|---|
| 跑在哪 | 独立 Node 进程，`dsh --profile headless` | DSH 进程内（Cordis 插件） |
| 能用工具 | 只有 headless 那套（pwsh/read/write/web） | **全集**：画图、语音、浏览器、ComfyUI… |
| 记忆 | `--session-id` 会话 | 原生 session |
| 启动 | 主机自动拉起 | 需要装进 profile，重启 DSH |
| 适合 | 开箱即用 | 要"和 QQ 一样像人" |

## 怎么装

**方式一（推荐）**：鲸聊 → 设置 → AI → 「DSH 插件」→ 点「安装」。
它会：
1. 把 `plugins/dsh-whale-chat-plugin` 拷到 `~/.dsh/profiles/desktop/node_modules/dsh-whale-chat`
2. 在 profile 的 `package.json` → `dsh.profile.bundles` 里加上 `dsh-whale-chat`

装完**重启 DSH Desktop** 生效。

**方式二（命令行）**：

```bash
cd plugins/dsh-whale-chat-plugin
node install.mjs            # 安装
node install.mjs --status   # 看状态
node install.mjs --remove   # 卸载
```

## 插件里干了什么

```
鲸聊主机 47802  /messages?chatId=…&after=<seq>   ← 每 2 秒轮询用户消息
       ↓
ctx.sessionController.create({title, workspace})  ← 每个会话对应一条 DSH session
       ↓
ctx.sessionController.prompt({requestId, sessionId, mode:'queue', content})
       ↓
ctx.on('session/event', (session, event) => …)    ← 收集这一轮吐出来的文本
       ↓
/reply × N（按行拆气泡）                          ← 发回鲸聊
```

配置在 `cordis.patch.yml`：

```yaml
- insert:
    - id: whale-chat
      name: 'dsh-whale-chat'
      config:
        api: 'http://127.0.0.1:47802'
        pollMs: 2000
        maxBubbles: 12
        bubbleDelayMs: 900
        showReasoning: true
```

## 两个要交代的事

1. **`session/event` 的事件形状是猜的**。我按 `type` 里含 text/thinking/final 的常见约定写了收集器，
   第一次真跑如果没吐出文字，看 `~/.dsh/whale-chat-plugin.log`，里面有每条事件的处理结果，
   照着实际形状改 `index.js` 里那十来行就行。
2. **插件和桥二选一**。两个都开的话，同一条消息会被回两遍。

## 为什么没直接跑通验证

装插件要重启 DSH Desktop，而我现在就跑在它里面——一重启这个会话就没了。
所以我把插件写成了可安装的包 + 安装器 + 日志，等你重启后看日志再定。
