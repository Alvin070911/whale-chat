import 'package:material_ui/material_ui.dart';

import 'src/home_page.dart';
import 'src/theme.dart';

void main() {
  WidgetsFlutterBinding.ensureInitialized();
  runApp(const WhaleChatMobileApp());
}

/// 鲸聊手机端。
///
/// M0 只搭壳：单栏布局 + 扫码入口占位。配对、WS 连接、消息收发在 M1 接入。
class WhaleChatMobileApp extends StatelessWidget {
  const WhaleChatMobileApp({super.key});

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: '鲸聊 WhaleChat',
      debugShowCheckedModeBanner: false,
      theme: buildWhaleTheme(),
      home: const MobileHomePage(),
    );
  }
}
