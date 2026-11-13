/// 协议层错误：字段缺失、类型不符、版本不兼容、分片损坏等。
///
/// 所有 `fromJson` 在遇到脏数据时都抛这个异常，调用方据此回 `error` 帧而不是崩溃。
class ProtocolException implements Exception {
  const ProtocolException(this.message, {this.field});

  /// 人类可读的原因（中文，便于日志排查）。
  final String message;

  /// 出错的字段名，便于定位。
  final String? field;

  @override
  String toString() =>
      field == null ? 'ProtocolException: $message' : 'ProtocolException[$field]: $message';
}
