import 'package:material_ui/material_ui.dart';

import 'src/home_page.dart';
import 'src/theme.dart';

void main() {
  WidgetsFlutterBinding.ensureInitialized();
  runApp(const WhaleChatDesktopApp());
}

/// 鲸聊桌面端（主机）。
///
/// M0 只搭壳：双栏布局 + 服务状态展示。本地 WS / HTTP / 本地 API 在 M1 接入。
class WhaleChatDesktopApp extends StatelessWidget {
  const WhaleChatDesktopApp({super.key});

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: '鲸聊 WhaleChat',
      debugShowCheckedModeBanner: false,
      theme: buildWhaleTheme(),
      home: const HostHomePage(),
    );
  }
}
