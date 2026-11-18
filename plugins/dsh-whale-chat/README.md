# dsh-whale-chat 桥

把鲸聊的 AI 会话接到本机 DeepSeek Harness：

    手机发消息 → 鲸聊电脑端本地 API → 这个桥 → dsh --profile headless → 回复写回会话

## 配置一次

把 `bridge.env.example` 复制成 `bridge.env`，填上 DEEPSEEK_API_KEY：

```
DEEPSEEK_API_KEY=sk-你的key
WHALE_JSON=1
```

`WHALE_JSON=1` 会让桥用 `dsh --json` 事件流，顺带把思考过程写回消息（聊天里显示成可折叠的「思考过程」）。

## 启动

- 装好鲸聊后，开始菜单里有「鲸聊 WhaleChat · DSH 桥」，双击即可；
- 或者命令行：

```powershell
cd C:\Agent-Project\whale-chat
node plugins/dsh-whale-chat/bridge.mjs
```

桥启动后会一直轮询，Ctrl+C 结束。

## 已验证

`apps/desktop/test/bridge_test.dart` 用假 dsh 跑通了全链路：
手机在 `ai:default` 发一句 → 桥取到 → 调 dsh → 把回答和思考过程写回 → 主机落库。

## 注意

- `dsh --profile headless` 需要 API key；桌面版自己的凭据 headless 读不到，必须用 bridge.env 或环境变量给。
- 只处理 kind=ai 的会话，普通聊天不碰。
- 游标存在 `whale-bridge-state.json`，删掉会重答历史消息。
- 现在回复是纯文字 + 可选思考过程；语音/图片输入还没接。


## 发送格式（`formatOutgoing`）

聊天窗口不渲染 Markdown，也不适合长段文字。模型输出会先过一层格式化：

| 步骤 | 做什么 |
|---|---|
| 1 | 抹掉 Markdown：`**`、`#`、`` ` ``、`>`、列表符号、`[文字](url)` |
| 2 | 抹掉动作描写：`*摇头*`、`（小声）`、`[叹气]` |
| 3 | 按行拆条；一行超过 `maxChars` 就在句读处切开 |
| 4 | 去掉句尾的「。」 |
| 5 | 一轮最多 `maxBubbles` 条，超了把尾部并成一条 |
| 6 | 条与条之间等 `gapMinMs ~ gapMaxMs` 再发 |

默认 `maxBubbles: 3`、`maxChars: 30`、`gapMinMs: 1200`、`gapMaxMs: 3000`。


## 行为层（制造"不完美"）

拟人感不是"更像人"，而是"不像机器"。机器有四个特征：有求必应、即时响应、长度均匀、零失误。

| 机制 | 配置 | 默认 | 做什么 |
|---|---|---|---|
| 选择性沉默 | `ignoreRate` | 0.05 | 5% 的消息直接不回，制造"走神" |
| 观望窗口 | `observeMinMs` / `observeMaxMs` | 8000 / 25000 | 看到消息先缓一会儿再判断，不是条件反射 |
| 手滑 | `typoRate` | 0.03 | 3% 的条在中段换位一个字，首尾和标点不碰 |
| 撤回 | `recallRate` | 0.02 | 2% 的条发出去 0.7~2.1 秒后撤回 |
| 主动发言 | `proactiveMaxPerDay` / `proactiveMinGapMs` / `proactiveIdleMs` | 2 / 1h / 45min | 安静够久、当日还有额度、冷却已过，才可能自己开口；由头只用"现在几点"这种真实信息 |

**斜杠指令永远立即执行**，不走忽略和观望——不然 `/唱` 会被"走神"吞掉。

`proactiveMaxPerDay: 0` 可以关掉主动发言。
