import 'dart:async';
import 'dart:io';

import 'package:material_ui/material_ui.dart';
import 'package:window_manager/legacy.dart';

import 'src/app.dart';
import 'src/data/app_paths.dart';
import 'src/host/autostart.dart';
import 'src/host/host_service.dart';
import 'src/host/tray_controller.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();

  await windowManager.ensureInitialized();
  const options = WindowOptions(
    size: Size(1120, 760),
    minimumSize: Size(880, 560),
    center: true,
    title: '鲸聊 WhaleChat',
    titleBarStyle: TitleBarStyle.normal,
  );
  unawaited(windowManager.waitUntilReadyToShow(options, () async {
    await windowManager.show();
    await windowManager.focus();
  }));

  final paths = await AppPaths.resolve();
  final host = HostService(paths);
  await host.init();

  // 开机自启开关跟随设置同步一次注册表。
  await Autostart.apply(host.settings.autoStart);

  runApp(WhaleChatApp(host: host));

  // 首帧之后再起服务，避免启动时窗口空白。
  await host.start();

  // 托盘常驻：关闭窗口 = 收进托盘，不中断主机服务。
  late final TrayController tray;
  tray = TrayController(
    paths: paths,
    onShowWindow: () async {
      await windowManager.show();
      await windowManager.focus();
    },
    onQuit: () async {
      tray.dispose();
      await host.stop();
      exit(0);
    },
    closeToTray: () => host.settings.closeToTray,
  );
  unawaited(tray.start());
}
