# 让 DSH 通过鲸聊说话（和 QQ 桥接同一个思路）

## 现在的规则：AI 只走 DSH 插件

主机**不再拉起任何桥**（原来的 `dsh --profile headless` 已经删掉）。
AI 会话能不能回话，只取决于 DSH 里装没装鲸聊插件。

```
鲸聊界面 ──HTTP──> 主机 47802 ──轮询──> DSH 插件（跑在 DSH 进程里）
                                            │
                                            ├─ sessionController.create / prompt
                                            └─ session/event → 拆气泡 → /reply
```

没装插件时：消息照收照存，AI 不会回复；会话标题栏会显示「缺 DSH 插件」。

## QQ 那套是怎么搭的（对照）

```
~/.dsh/profiles/desktop/
├─ package.json              ← dsh.profile.bundles 里列着要加载的插件
└─ node_modules/dsh-im-bridge/
   ├─ package.json
   ├─ cordis.patch.yml       ← 告诉 DSH：插一个 id 叫 im-bridge 的插件
   └─ index.js               ← Cordis 插件，export inject = ['sessionController']
```

NapCat 只登录 QQ 收发消息，一句回复都不生成。真正说话的是插件，
它跑在 DSH 进程内，所以能直接驱动 DSH 本体，AI 手里的工具全都能用。

## 装

设置 → AI → 「DSH 插件」→ 安装 → **重启 DSH Desktop**。

或者命令行：

```bash
cd plugins/dsh-whale-chat-plugin
node install.mjs            # 安装
node install.mjs --status   # 看状态
node install.mjs --remove   # 卸载
```

## 插件干了什么

1. 每 2 秒轮询 `/messages?chatId=…&after=<seq>`
2. `/说 xxx`、`/画 xxx` 直接本地生成语音/图片（不打扰模型）
3. 其余消息：每个会话对应一条 DSH session，第一轮把人设拼进去
4. `sessionController.prompt(...)` 交给 DSH 跑
5. `ctx.on('session/event')` 收文本 → 按行拆气泡 → `/reply`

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
        persona: ''            # 留空用内置的大肥鱼人设
```

## 两个要交代的事

1. **`session/event` 的事件形状是猜的**。按 `type` 里含 text/thinking/final 的约定写的收集器，
   第一次真跑如果没吐字，看 `~/.dsh/whale-chat-plugin.log`，照着实际形状改 `index.js` 里那十来行。
2. 装插件要重启 DSH Desktop，而写这个的时候我就跑在 DSH 里，所以没法自己验。
