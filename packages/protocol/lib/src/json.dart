import 'errors.dart';

/// 把任意解码结果断言为 JSON 对象。
///
/// [jsonDecode] 出来的是 `Map<String, dynamic>`，经此归一为 `Map<String, Object?>`。
Map<String, Object?> asJsonObject(Object? value, {required String field}) {
  if (value is Map<String, Object?>) return value;
  if (value is Map) {
    return value.map((key, v) => MapEntry(key.toString(), v));
  }
  throw ProtocolException('应为 JSON 对象', field: field);
}

/// 取必填字符串。
String requireString(Map<String, Object?> json, String key) {
  final value = json[key];
  if (value is String) return value;
  throw ProtocolException('缺少字符串字段', field: key);
}

/// 取必填且非空（trim 后）字符串。
String requireNonEmptyString(Map<String, Object?> json, String key) {
  final value = requireString(json, key);
  if (value.trim().isEmpty) {
    throw ProtocolException('字段不能为空', field: key);
  }
  return value;
}

/// 取可选字符串。
String? optionalString(Map<String, Object?> json, String key) {
  final value = json[key];
  if (value == null) return null;
  if (value is String) return value;
  throw ProtocolException('字段应为字符串', field: key);
}

/// 取必填整数（允许 JSON 里的 `1.0` 这种数值型整数）。
int requireInt(Map<String, Object?> json, String key) {
  final value = json[key];
  if (value is int) return value;
  if (value is num && value == value.roundToDouble()) return value.toInt();
  throw ProtocolException('缺少整数字段', field: key);
}

/// 取可选整数。
int? optionalInt(Map<String, Object?> json, String key) {
  final value = json[key];
  if (value == null) return null;
  if (value is int) return value;
  if (value is num && value == value.roundToDouble()) return value.toInt();
  throw ProtocolException('字段应为整数', field: key);
}

/// 取可选数值。
num? optionalNum(Map<String, Object?> json, String key) {
  final value = json[key];
  if (value == null) return null;
  if (value is num) return value;
  throw ProtocolException('字段应为数值', field: key);
}

/// 取可选布尔。
bool? optionalBool(Map<String, Object?> json, String key) {
  final value = json[key];
  if (value == null) return null;
  if (value is bool) return value;
  throw ProtocolException('字段应为布尔值', field: key);
}

/// 取必填布尔。
bool requireBool(Map<String, Object?> json, String key) {
  final value = optionalBool(json, key);
  if (value == null) throw ProtocolException('缺少布尔字段', field: key);
  return value;
}
