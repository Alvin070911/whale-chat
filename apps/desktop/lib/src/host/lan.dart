import 'dart:io';

/// 找出本机在局域网里的 IPv4 地址（优先 192.168 / 10 / 172 段）。
Future<String?> resolveLanAddress() async {
  try {
    final interfaces = await NetworkInterface.list(
      type: InternetAddressType.IPv4,
      includeLinkLocal: false,
    );
    final candidates = <String>[];
    for (final interface in interfaces) {
      for (final address in interface.addresses) {
        if (address.isLoopback) continue;
        final ip = address.address;
        if (ip.startsWith('169.254.')) continue;
        candidates.add(ip);
      }
    }
    if (candidates.isEmpty) return null;
    const preferred = ['192.168.', '10.', '172.'];
    for (final prefix in preferred) {
      for (final ip in candidates) {
        if (ip.startsWith(prefix)) return ip;
      }
    }
    return candidates.first;
  } catch (_) {
    return null;
  }
}
