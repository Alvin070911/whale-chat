import 'dart:convert';
import 'dart:io';

/// 桌面端设置，存在 `%APPDATA%\WhaleChat\settings.json`。
class SettingsStore {
  SettingsStore._(this._file, this._data);

  final File _file;
  final Map<String, Object?> _data;

  static SettingsStore load(String path) {
    final file = File(path);
    Map<String, Object?> data = {};
    if (file.existsSync()) {
      try {
        final decoded = jsonDecode(file.readAsStringSync());
        if (decoded is Map) {
          data = decoded.map((key, value) => MapEntry(key.toString(), value));
        }
      } catch (_) {
        data = {};
      }
    }
    return SettingsStore._(file, data);
  }

  String get deviceName =>
      (_data['deviceName'] as String?)?.trim().isNotEmpty == true
          ? _data['deviceName']! as String
          : _defaultDeviceName();

  set deviceName(String value) {
    _data['deviceName'] = value.trim();
    _save();
  }

  bool get autoStart => (_data['autoStart'] as bool?) ?? false;

  set autoStart(bool value) {
    _data['autoStart'] = value;
    _save();
  }

  bool get closeToTray => (_data['closeToTray'] as bool?) ?? true;

  set closeToTray(bool value) {
    _data['closeToTray'] = value;
    _save();
  }

  String? get hostPublicKey => _data['hostPublicKey'] as String?;

  set hostPublicKey(String? value) {
    _data['hostPublicKey'] = value;
    _save();
  }

  void _save() {
    try {
      _file.writeAsStringSync(const JsonEncoder.withIndent('  ').convert(_data));
    } catch (_) {
      // 写设置失败不影响使用
    }
  }

  static String _defaultDeviceName() {
    final host = Platform.environment['COMPUTERNAME'];
    return host == null || host.isEmpty ? '我的电脑' : host;
  }
}
