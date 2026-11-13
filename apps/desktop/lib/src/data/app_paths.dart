import 'dart:io';

import 'package:path/path.dart' as p;

/// 应用数据目录：`%APPDATA%\WhaleChat`。
///
/// 不放仓库里，卸载安装包时由安装器决定是否清理。
class AppPaths {
  AppPaths(this.root);

  final Directory root;

  static Future<AppPaths> resolve() async {
    final base = Platform.environment['APPDATA'] ??
        p.join(Platform.environment['USERPROFILE'] ?? '.', 'AppData', 'Roaming');
    final dir = Directory(p.join(base, 'WhaleChat'));
    await dir.create(recursive: true);
    await Directory(p.join(dir.path, 'media')).create(recursive: true);
    await Directory(p.join(dir.path, 'logs')).create(recursive: true);
    return AppPaths(dir);
  }

  String get dbPath => p.join(root.path, 'whalechat.db');

  String get mediaDir => p.join(root.path, 'media');

  String get identityPath => p.join(root.path, 'identity.key');

  String get settingsPath => p.join(root.path, 'settings.json');

  String get logPath => p.join(root.path, 'logs', 'host.log');

  Future<void> log(String line) async {
    try {
      final file = File(logPath);
      final stamp = DateTime.now().toIso8601String();
      await file.writeAsString('[$stamp] $line\n', mode: FileMode.append, flush: true);
    } catch (_) {
      // 日志失败不影响主流程
    }
  }
}
