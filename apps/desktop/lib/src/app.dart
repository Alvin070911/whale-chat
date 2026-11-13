import 'package:material_ui/material_ui.dart';

import 'host/host_service.dart';
import 'theme.dart';
import 'ui/home_page.dart';

class WhaleChatApp extends StatelessWidget {
  const WhaleChatApp({super.key, required this.host});

  final HostService host;

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: '鲸聊 WhaleChat',
      debugShowCheckedModeBanner: false,
      theme: buildWhaleTheme(),
      home: HomePage(host: host),
    );
  }
}
