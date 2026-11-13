import 'dart:async';

import 'package:material_ui/material_ui.dart';

import 'src/app.dart';
import 'src/client/whale_client.dart';
import 'src/data/mobile_settings.dart';
import 'src/data/mobile_store.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  final settings = await MobileSettings.load();
  final store = MobileStore.open(settings.directory);
  final client = WhaleClient(settings: settings, store: store);
  await client.init();
  runApp(WhaleChatApp(client: client));
  if (client.paired) {
    // 已配对：启动即尝试连接，失败会自动重试。
    unawaited(client.connect());
  }
}
