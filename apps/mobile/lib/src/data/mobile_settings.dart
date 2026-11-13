import 'dart:convert';
import 'dart:io';

import 'package:path/path.dart' as p;
import 'package:path_provider/path_provider.dart';

/// 手机端设置：配对主机信息 + 本机身份私钥。
///
/// MVP 存在应用私有目录的 JSON 里；v1.1 换成 Android Keystore。
class MobileSettings {
  MobileSettings._(this._file, this._data);

  final File _file;
  final Map<String, Object?> _data;

  /// 测试用：直接指定一个目录，不依赖 path_provider 插件。
  factory MobileSettings.forTesting(Directory dir) {
    dir.createSync(recursive: true);
    return MobileSettings._(File(p.join(dir.path, 'settings.json')), {});
  }

  static Future<MobileSettings> load() async {
    final dir = await getApplicationSupportDirectory();
    final folder = Directory(p.join(dir.path, 'WhaleChat'));
    await folder.create(recursive: true);
    final file = File(p.join(folder.path, 'settings.json'));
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
    return MobileSettings._(file, data);
  }

  String get directory => _file.parent.path;

  String? get host => _data['host'] as String?;

  set host(String? value) => _put('host', value);

  int get port => (_data['port'] as int?) ?? 47800;

  set port(int value) => _put('port', value);

  String? get hostPublicKey => _data['hostPublicKey'] as String?;

  set hostPublicKey(String? value) => _put('hostPublicKey', value);

  String? get deviceId => _data['deviceId'] as String?;

  set deviceId(String? value) => _put('deviceId', value);

  String get deviceName => (_data['deviceName'] as String?) ?? '我的手机';

  set deviceName(String value) => _put('deviceName', value);

  String? get identityKey => _data['identityKey'] as String?;

  set identityKey(String? value) => _put('identityKey', value);

  String? get themeJson => _data['themeJson'] as String?;

  set themeJson(String? value) => _put('themeJson', value);

  bool get paired =>
      (host ?? '').isNotEmpty &&
      (deviceId ?? '').isNotEmpty &&
      (hostPublicKey ?? '').isNotEmpty;

  Future<void> clearPairing() async {
    _data.remove('host');
    _data.remove('deviceId');
    _data.remove('hostPublicKey');
    _data.remove('hostName');
    await _save();
  }

  String get hostName => (_data['hostName'] as String?) ?? '这台电脑';

  set hostName(String value) => _put('hostName', value);

  void _put(String key, Object? value) {
    if (value == null) {
      _data.remove(key);
    } else {
      _data[key] = value;
    }
    _save();
  }

  Future<void> _save() async {
    try {
      await _file.writeAsString(jsonEncode(_data), flush: true);
    } catch (_) {
      // 写失败不影响当前会话
    }
  }
}
