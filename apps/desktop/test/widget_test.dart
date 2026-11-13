import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:whale_chat_desktop/main.dart';

void main() {
  testWidgets('桌面端首屏显示双栏骨架', (WidgetTester tester) async {
    tester.view.physicalSize = const Size(1280, 800);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.reset);

    await tester.pumpWidget(const WhaleChatDesktopApp());

    // 左侧会话列表 + 右侧聊天区
    expect(find.text('鲸聊'), findsOneWidget);
    expect(find.text('鲸聊 WhaleChat'), findsOneWidget);
    expect(find.text('还没有会话'), findsOneWidget);
  });
}
