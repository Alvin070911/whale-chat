import 'dart:io';

/// 开机自启：写 `HKCU\Software\Microsoft\Windows\CurrentVersion\Run`。
///
/// 不引第三方插件，卸载时安装器会删掉这条注册表。
abstract final class Autostart {
  static const String _key =
      r'HKEY_CURRENT_USER\Software\Microsoft\Windows\CurrentVersion\Run';
  static const String _name = 'WhaleChat';

  static Future<bool> apply(bool enabled) async {
    if (!Platform.isWindows) return false;
    try {
      if (enabled) {
        final exe = Platform.resolvedExecutable;
        final result = await Process.run('reg', [
          'add',
          _key,
          '/v',
          _name,
          '/t',
          'REG_SZ',
          '/d',
          '"$exe"',
          '/f',
        ]);
        return result.exitCode == 0;
      }
      await Process.run('reg', ['delete', _key, '/v', _name, '/f']);
      return true;
    } catch (_) {
      return false;
    }
  }
}
