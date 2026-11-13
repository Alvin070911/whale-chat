# 会话拆分与 AI 思考过程

## 会话怎么分

鲸聊现在有两种会话：

| 类型 | 谁在说话 | 用途 |
|---|---|---|
| `chat`（聊天） | 手机 ↔ 电脑 | 传文件、备忘、日常消息 |
| `ai:*`（AI 会话） | 手机输入 → 电脑上的 DSH 回复 | 和 AI 聊天，一个会话一个角色/任务 |

电脑端左侧会话列表里，普通聊天固定在最上面，下面是各个 AI 会话；点「新建 AI 会话」可以起一个
（名字 + 角色说明，比如「老婆：嘴硬心软，说话带点方言」），手机上会同步看到同一份列表（左上角抽屉）。

## 思考过程怎么显示

DSH 返回的 reasoning 会存进消息的 `reasoning` 字段。聊天里每条带思考的消息，气泡顶部有一个
「🧠 思考过程 ⌄」的小条，默认收起，点一下展开，再点收起。

## 和 DSH 对接（本地 API）

桌面端在 `127.0.0.1:47802` 开了接口，插件/脚本按会话收发：

```powershell
# 看看有哪些会话（含每个 AI 会话的角色说明）
curl http://127.0.0.1:47802/conversations

# 长轮询某个 AI 会话里手机发来的新消息
curl "http://127.0.0.1:47802/messages?chatId=ai:default&from=mobile&wait=25&after=0"

# 把 AI 的回复（带思考过程）写回这个会话
curl -X POST http://127.0.0.1:47802/reply -H "Content-Type: application/json" ^
  -d "{\"chatId\":\"ai:default\",\"text\":\"在的，怎么了？\",\"reasoning\":\"他在问我吃没吃饭，语气挺轻松的，先接一句关心。\"}"
```

返回的 `seq` 是全局游标，下一次轮询把它传给 `after`。

## 数据

- 电脑：`%APPDATA%\WhaleChat\whalechat.db`，`conversations` 表 + `messages.chat_id` / `messages.reasoning`
- 手机：`messages.db` 同结构；会话列表由电脑通过 `conversations` 帧下发并缓存
