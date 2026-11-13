/// 鲸聊 WhaleChat 线上协议（PC 主机 ↔ 手机 ↔ DSH 插件共用）。
///
/// 设计要点：
/// - WebSocket 上跑 JSON 控制帧；大于 [kChunkSize] 的媒体走二进制分片（见 `chunk.dart`）。
/// - 消息持久化在两端 SQLite，[WhaleMessage] 是唯一的事实来源。
/// - 协议版本号在每一个帧里都带 [kProtocolVersion]，升级时先加字段再改版本。
library;

export 'src/chunk.dart';
export 'src/conversation.dart';
export 'src/errors.dart';
export 'src/frame.dart';
export 'src/json.dart';
export 'src/message.dart';
export 'src/pairing.dart';
export 'src/payload.dart';
export 'src/secure.dart';
