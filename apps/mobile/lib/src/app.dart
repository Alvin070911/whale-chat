import 'package:material_ui/material_ui.dart';

import 'client/whale_client.dart';
import 'notifications.dart';
import 'theme.dart';
import 'ui/chat_page.dart';
import 'ui/connect_page.dart';

class WhaleChatApp extends StatefulWidget {
  const WhaleChatApp({super.key, required this.client});

  final WhaleClient client;

  @override
  State<WhaleChatApp> createState() => _WhaleChatAppState();
}

class _WhaleChatAppState extends State<WhaleChatApp> with WidgetsBindingObserver {
  bool _foreground = true;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    widget.client.addListener(_onChanged);
    widget.client.onIncoming = (message) {
      if (!_foreground) Notifications.show(message);
    };
    Notifications.init();
  }

  @override
  void dispose() {
    widget.client.removeListener(_onChanged);
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    _foreground = state == AppLifecycleState.resumed;
    if (_foreground) widget.client.markRead();
  }

  void _onChanged() {
    if (mounted) setState(() {});
  }

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: '鲸聊',
      debugShowCheckedModeBanner: false,
      theme: buildWhaleTheme(),
      home: widget.client.paired
          ? ChatPage(client: widget.client)
          : ConnectPage(client: widget.client),
    );
  }
}
