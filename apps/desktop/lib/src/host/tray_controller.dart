// 托盘/窗口用的 0.5.x 兼容 API（nativeapi 的新 API 变动太大，先用桥接层）。
// ignore_for_file: deprecated_member_use

import 'dart:io';

import 'package:flutter/services.dart';
import 'package:tray_manager/legacy.dart';
import 'package:window_manager/legacy.dart';

import '../data/app_paths.dart';

/// 托盘 + 关闭到托盘：主机要常驻，关窗口不应该把服务带走。
class TrayController with TrayListener, WindowListener {
  TrayController({
    required this.paths,
    required this.onShowWindow,
    required this.onQuit,
    required this.closeToTray,
  });

  final AppPaths paths;
  final VoidCallback onShowWindow;
  final VoidCallback onQuit;
  final bool Function() closeToTray;

  bool _trayReady = false;
  bool _windowHooked = false;

  Future<void> start() async {
    if (!Platform.isWindows) return;

    // 先接管窗口关闭：托盘就算起不来，也不该把服务一起带走。
    try {
      await windowManager.setPreventClose(true);
      windowManager.addListener(this);
      _windowHooked = true;
    } catch (error) {
      await paths.log('窗口关闭拦截失败: $error');
    }

    try {
      final iconPath = await _ensureIcon();
      await trayManager.setIcon(iconPath);
      await trayManager.setToolTip('鲸聊 WhaleChat');
      await trayManager.setContextMenu(
        Menu(items: [
          MenuItem(key: 'show', label: '打开鲸聊'),
          MenuItem.separator(),
          MenuItem(key: 'quit', label: '退出'),
        ]),
      );
      trayManager.addListener(this);
      _trayReady = true;
      await paths.log('托盘已就绪 icon=$iconPath');
    } catch (error) {
      await paths.log('托盘初始化失败: $error');
    }
  }

  Future<String> _ensureIcon() async {
    final file = File('${paths.root.path}\\tray.ico');
    if (!file.existsSync()) {
      final data = await rootBundle.load('assets/tray.ico');
      await file.writeAsBytes(data.buffer.asUint8List(), flush: true);
    }
    return file.path;
  }

  @override
  void onTrayIconMouseDown() {
    onShowWindow();
  }

  @override
  void onTrayIconRightMouseDown() {
    trayManager.popUpContextMenu();
  }

  @override
  void onTrayMenuItemClick(MenuItem menuItem) {
    switch (menuItem.key) {
      case 'show':
        onShowWindow();
      case 'quit':
        onQuit();
    }
  }

  @override
  void onWindowClose() async {
    await paths.log('收到关闭请求 closeToTray=${closeToTray()}');
    if (closeToTray()) {
      try {
        await windowManager.hide();
        await paths.log('窗口已收进托盘');
      } catch (error) {
        await paths.log('隐藏窗口失败: $error');
      }
    } else {
      onQuit();
    }
  }

  void dispose() {
    if (_trayReady) trayManager.removeListener(this);
    if (_windowHooked) windowManager.removeListener(this);
  }
}
