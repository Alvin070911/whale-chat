import 'package:flutter_test/flutter_test.dart';
import 'package:whale_chat_desktop/src/host/host_service.dart';
import 'package:whale_chat_desktop/src/ui/chat_panel.dart';

void main() {
  test('文件大小格式化', () {
    expect(formatBytes(512), '512 B');
    expect(formatBytes(2048), '2.0 KB');
    expect(formatBytes(5 * 1024 * 1024), '5.0 MB');
  });

  test('按扩展名猜 MIME', () {
    expect(guessMime(r'C:\a\b.png'), 'image/png');
    expect(guessMime('photo.JPG'), 'image/jpeg');
    expect(guessMime('doc.pdf'), 'application/pdf');
    expect(guessMime('mystery'), 'application/octet-stream');
  });

  test('消息 id 不重复', () {
    final ids = List.generate(200, (_) => newMessageId()).toSet();
    expect(ids, hasLength(200));
  });
}
