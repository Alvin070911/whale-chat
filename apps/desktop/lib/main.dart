import 'package:material_ui/material_ui.dart';

import 'src/app.dart';
import 'src/data/app_paths.dart';
import 'src/host/autostart.dart';
import 'src/host/host_service.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  final paths = await AppPaths.resolve();
  final host = HostService(paths);
  await host.init();

  // 开机自启开关跟随设置同步一次注册表。
  await Autostart.apply(host.settings.autoStart);

  runApp(WhaleChatApp(host: host));

  // 首帧之后再起服务，避免启动时窗口空白。
  await host.start();
}
