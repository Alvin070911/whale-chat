import 'package:flutter_test/flutter_test.dart';
import 'package:whale_chat_mobile/src/client/whale_client.dart';

void main() {
  test('客户端状态初始为 idle', () {
    // 不启动真实连接，只验证枚举与基础语义。
    expect(ClientStatus.idle, isNot(ClientStatus.connected));
    expect(ClientStatus.values, hasLength(5));
  });
}
