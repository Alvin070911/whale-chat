import 'package:flutter_local_notifications/flutter_local_notifications.dart';
import 'package:whale_protocol/whale_protocol.dart';

/// 新消息通知（应用不在前台时弹）。
abstract final class Notifications {
  static final FlutterLocalNotificationsPlugin _plugin =
      FlutterLocalNotificationsPlugin();
  static bool _ready = false;

  static Future<void> init() async {
    try {
      const android = AndroidInitializationSettings('@mipmap/ic_launcher');
      await _plugin.initialize(
        settings: const InitializationSettings(android: android),
      );
      await _plugin
          .resolvePlatformSpecificImplementation<
              AndroidFlutterLocalNotificationsPlugin>()
          ?.requestNotificationsPermission();
      _ready = true;
    } catch (_) {
      _ready = false;
    }
  }

  static Future<void> show(WhaleMessage message) async {
    if (!_ready) return;
    final body = switch (message.payload) {
      TextPayload(:final text) => text,
      ImagePayload() => '[图片]',
      FilePayload(:final name) => '[文件] $name',
      StickerPayload(:final stickerId) => stickerId,
      SystemPayload(:final text) => text,
      _ => '新消息',
    };
    try {
      await _plugin.show(
        id: message.ts ~/ 1000,
        title: '鲸聊',
        body: body,
        notificationDetails: const NotificationDetails(
          android: AndroidNotificationDetails(
            'whale_chat_messages',
            '新消息',
            channelDescription: '电脑发来的鲸聊消息',
            importance: Importance.high,
            priority: Priority.high,
          ),
        ),
      );
    } catch (_) {
      // 通知失败不影响收消息
    }
  }
}
