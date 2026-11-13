# dsh-whale-chat 桥

把鲸聊的 AI 会话接到本机 DeepSeek Harness：

    手机发消息 → 鲸聊电脑端本地 API → 这个桥 → dsh --profile headless → 回复写回会话

## 跑起来

1. 电脑端鲸聊开着（本地 API 在 127.0.0.1:47802）；
2. 给 headless profile 配 API key，再启动桥：

```powershell
$env:DEEPSEEK_API_KEY = "sk-..."
cd C:\Agent-Project\whale-chat
node plugins/dsh-whale-chat/bridge.mjs
```

3. 手机上在任意 AI 会话里发一句话，几秒后就能看到回复。

## 注意

- `dsh --profile headless` 需要 API key；桌面版自己的凭据 headless 读不到，得导出环境变量。
- 只处理 kind=ai 的会话，普通聊天不碰。
- 游标存在 whale-bridge-state.json，删掉会重答历史消息。
- 现在只回文字；思考过程要等 headless 支持事件流后再接。
