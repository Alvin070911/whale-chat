# whale_protocol

鲸聊 WhaleChat 双端（及 DSH 插件）共享的线上协议实现，纯 Dart，不依赖 Flutter。

```dart
import 'package:whale_protocol/whale_protocol.dart';

// 一条文本消息
final message = WhaleMessage(
  id: 'm-1',
  chatId: 'main',
  sender: MessageSenders.mobile,
  ts: DateTime.now().millisecondsSinceEpoch,
  seq: 7,
  payload: TextPayload('你好，鲸聊'),
);

// 包成 WS 帧再编码
final raw = MessageFrame(message).encode();

// 对端解码
final frame = WireFrame.decode(raw) as MessageFrame;
```

## 内容

| 文件 | 作用 |
|---|---|
| `src/message.dart` | `WhaleMessage`、`MessageStatus`、`MessageSenders` |
| `src/payload.dart` | 各类型载荷（text/image/video/voice/file/sticker/system/call-*） |
| `src/frame.dart` | WS 控制帧（hello/welcome/pair/msg/ack/typing/sync/call/ping/error） |
| `src/chunk.dart` | 二进制媒体分片与重组（乱序、重复容忍） |
| `src/json.dart` | 解码用的强类型取值助手 |
| `src/errors.dart` | `ProtocolException` |

协议细节见 [`docs/protocol.md`](../../docs/protocol.md)。

## 测试

```powershell
dart test
```

当前 33 个单测，覆盖模型往返、帧解码容错、分片重组（乱序 / 重复 / 越界 / 并发上限）。
