import 'package:flutter_test/flutter_test.dart';
import 'package:whale_chat_mobile/main.dart';

void main() {
  testWidgets('手机端首屏显示未连接状态', (WidgetTester tester) async {
    await tester.pumpWidget(const WhaleChatMobileApp());

    expect(find.text('还没连上电脑'), findsOneWidget);
    expect(find.text('扫码配对（M1）'), findsOneWidget);
  });
}
