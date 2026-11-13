import 'package:intl/intl.dart';
import 'package:material_ui/material_ui.dart';
import 'package:whale_protocol/whale_protocol.dart';

import '../call/call_controller.dart';
import '../host/host_service.dart';
import '../theme.dart';
import 'call_overlay.dart';
import 'chat_panel.dart';
import 'pairing_dialog.dart';
import 'settings_dialog.dart';

/// 桌面端主界面：左侧会话列表 + 右侧聊天。
class HomePage extends StatefulWidget {
  const HomePage({super.key, required this.host});

  final HostService host;

  @override
  State<HomePage> createState() => _HomePageState();
}

class _HomePageState extends State<HomePage> with WidgetsBindingObserver {
  bool _resumed = true;
  int _seen = 0;
  late final CallController _call = CallController(widget.host);

  HostService get host => widget.host;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    host.addListener(_onHostChanged);
    _seen = host.messages.length;
  }

  @override
  void dispose() {
    host.removeListener(_onHostChanged);
    WidgetsBinding.instance.removeObserver(this);
    _call.dispose();
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    _resumed = state == AppLifecycleState.resumed;
    if (_resumed) host.markAllRead();
  }

  void _onHostChanged() {
    if (!mounted) return;
    if (host.messages.length != _seen) {
      _seen = host.messages.length;
      if (_resumed) host.markAllRead();
    }
    setState(() {});
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      body: Stack(
        children: [
          Row(
            children: [
              SizedBox(
                width: 300,
                child: _Sidebar(
                  host: host,
                  onPair: () => showPairingDialog(context, host),
                  onSettings: () => showSettingsDialog(context, host),
                ),
              ),
              const VerticalDivider(width: 1),
              Expanded(child: ChatPanel(host: host, call: _call)),
            ],
          ),
          CallOverlay(call: _call),
        ],
      ),
    );
  }
}

class _Sidebar extends StatelessWidget {
  const _Sidebar({
    required this.host,
    required this.onPair,
    required this.onSettings,
  });

  final HostService host;
  final VoidCallback onPair;
  final VoidCallback onSettings;

  @override
  Widget build(BuildContext context) {
    final peer = host.peer;
    return Container(
      color: WhaleColors.panel,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 14, 8, 12),
            child: Row(
              children: [
                const Text('🐋', style: TextStyle(fontSize: 22)),
                const SizedBox(width: 10),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      const Text(
                        '鲸聊',
                        style: TextStyle(
                          fontSize: 17,
                          fontWeight: FontWeight.w700,
                          color: WhaleColors.textPrimary,
                        ),
                      ),
                      Text(
                        host.deviceName,
                        style: const TextStyle(
                          fontSize: 11,
                          color: WhaleColors.textMuted,
                        ),
                        overflow: TextOverflow.ellipsis,
                      ),
                    ],
                  ),
                ),
                IconButton(
                  tooltip: '设置',
                  onPressed: onSettings,
                  icon: const Icon(Icons.settings_outlined, size: 19),
                ),
              ],
            ),
          ),
          const Divider(height: 1),
          Expanded(
            child: peer == null
                ? _EmptyPairing(onPair: onPair)
                : _ConversationList(host: host, onPair: onPair),
          ),
          const Divider(height: 1),
          _ServiceFooter(host: host),
        ],
      ),
    );
  }
}

class _EmptyPairing extends StatelessWidget {
  const _EmptyPairing({required this.onPair});

  final VoidCallback onPair;

  @override
  Widget build(BuildContext context) {
    return Center(
      child: Padding(
        padding: const EdgeInsets.all(24),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            const Icon(Icons.qr_code_2, size: 42, color: WhaleColors.textMuted),
            const SizedBox(height: 14),
            const Text(
              '还没有配对手机',
              style: TextStyle(color: WhaleColors.textPrimary),
            ),
            const SizedBox(height: 6),
            const Text(
              '用手机上的鲸聊扫一下二维码',
              style: TextStyle(fontSize: 12, color: WhaleColors.textMuted),
              textAlign: TextAlign.center,
            ),
            const SizedBox(height: 18),
            FilledButton.icon(
              onPressed: onPair,
              icon: const Icon(Icons.qr_code_2, size: 18),
              label: const Text('配对手机'),
            ),
          ],
        ),
      ),
    );
  }
}

class _ConversationList extends StatelessWidget {
  const _ConversationList({required this.host, required this.onPair});

  final HostService host;
  final VoidCallback onPair;

  @override
  Widget build(BuildContext context) {
    final conversations = host.sortedConversations;
    return ListView(
      padding: const EdgeInsets.symmetric(vertical: 6),
      children: [
        for (final conversation in conversations)
          _ConversationTile(host: host, conversation: conversation),
        const SizedBox(height: 8),
        Padding(
          padding: const EdgeInsets.symmetric(horizontal: 12),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              TextButton.icon(
                onPressed: () => _showCreateAiDialog(context, host),
                icon: const Icon(Icons.add_comment_outlined, size: 16),
                label: const Text('新建 AI 会话'),
                style: TextButton.styleFrom(
                  foregroundColor: WhaleColors.accent,
                  alignment: Alignment.centerLeft,
                ),
              ),
              TextButton.icon(
                onPressed: onPair,
                icon: const Icon(Icons.autorenew, size: 16),
                label: const Text('重新配对 / 解绑'),
                style: TextButton.styleFrom(
                  foregroundColor: WhaleColors.textMuted,
                  alignment: Alignment.centerLeft,
                ),
              ),
            ],
          ),
        ),
      ],
    );
  }
}

Future<void> _showCreateAiDialog(BuildContext context, HostService host) async {
  final nameController = TextEditingController();
  final roleController = TextEditingController();
  final created = await showDialog<bool>(
    context: context,
    builder: (dialogContext) => AlertDialog(
      backgroundColor: WhaleColors.card,
      title: const Text('新建 AI 会话'),
      content: SizedBox(
        width: 380,
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            TextField(
              controller: nameController,
              decoration: const InputDecoration(
                labelText: '名字（比如「老朋友」「老婆」）',
                isDense: true,
                border: OutlineInputBorder(),
              ),
            ),
            const SizedBox(height: 12),
            TextField(
              controller: roleController,
              minLines: 3,
              maxLines: 5,
              decoration: const InputDecoration(
                labelText: '这个会话是什么角色/任务（会交给 DSH）',
                isDense: true,
                border: OutlineInputBorder(),
              ),
            ),
          ],
        ),
      ),
      actions: [
        TextButton(
          onPressed: () => Navigator.of(dialogContext).pop(false),
          child: const Text('取消'),
        ),
        FilledButton(
          onPressed: () => Navigator.of(dialogContext).pop(true),
          child: const Text('创建'),
        ),
      ],
    ),
  );
  if (created == true) {
    await host.createConversation(
      title: nameController.text,
      role: roleController.text,
    );
  }
  nameController.dispose();
  roleController.dispose();
}

class _ConversationTile extends StatelessWidget {
  const _ConversationTile({required this.host, required this.conversation});

  final HostService host;
  final ConversationInfo conversation;

  @override
  Widget build(BuildContext context) {
    final messages = host.messagesOf(conversation.id);
    final last = messages.isEmpty ? null : messages.last;
    final active = host.activeChatId == conversation.id;
    final unread = host.unreadByChat[conversation.id] ?? 0;
    final isAi = conversation.kind == ConversationKind.ai;

    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
      child: Material(
        color: active ? WhaleColors.card : Colors.transparent,
        borderRadius: BorderRadius.circular(10),
        child: InkWell(
          borderRadius: BorderRadius.circular(10),
          onTap: () {
            host.activeChatId = conversation.id;
            host.unreadByChat.remove(conversation.id);
            host.markAllRead();
          },
          onSecondaryTapDown: isAi
              ? (details) => _confirmDelete(context)
              : null,
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 10),
            child: Row(
              children: [
                _Avatar(
                  label: isAi ? '🤖' : (host.peer?.name ?? '📱'),
                  online: !isAi && host.phoneOnline,
                  emoji: isAi,
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        children: [
                          Expanded(
                            child: Text(
                              conversation.title,
                              style: TextStyle(
                                fontWeight: active ? FontWeight.w700 : FontWeight.w500,
                                color: WhaleColors.textPrimary,
                              ),
                              overflow: TextOverflow.ellipsis,
                            ),
                          ),
                          if (last != null)
                            Text(
                              DateFormat('HH:mm').format(
                                DateTime.fromMillisecondsSinceEpoch(last.ts),
                              ),
                              style: const TextStyle(
                                fontSize: 11,
                                color: WhaleColors.textMuted,
                              ),
                            ),
                        ],
                      ),
                      const SizedBox(height: 3),
                      Row(
                        children: [
                          Expanded(
                            child: Text(
                              last == null ? '还没有消息' : _preview(last),
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: const TextStyle(
                                fontSize: 12,
                                color: WhaleColors.textMuted,
                              ),
                            ),
                          ),
                          if (unread > 0)
                            Container(
                              margin: const EdgeInsets.only(left: 6),
                              padding: const EdgeInsets.symmetric(
                                horizontal: 6,
                                vertical: 1,
                              ),
                              decoration: BoxDecoration(
                                color: WhaleColors.primary,
                                borderRadius: BorderRadius.circular(10),
                              ),
                              child: Text(
                                '$unread',
                                style: const TextStyle(fontSize: 10, color: Colors.white),
                              ),
                            ),
                        ],
                      ),
                    ],
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }

  Future<void> _confirmDelete(BuildContext context) async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (dialogContext) => AlertDialog(
        backgroundColor: WhaleColors.card,
        title: Text('删除「${conversation.title}」？'),
        content: const Text('这个会话里的消息会一起删掉。'),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(dialogContext).pop(false),
            child: const Text('取消'),
          ),
          FilledButton(
            onPressed: () => Navigator.of(dialogContext).pop(true),
            child: const Text('删除'),
          ),
        ],
      ),
    );
    if (ok == true) await host.deleteConversation(conversation.id);
  }

  static String _preview(WhaleMessage message) {
    return switch (message.payload) {
      TextPayload(:final text) => text,
      ImagePayload() => '[图片]',
      VideoPayload() => '[视频]',
      VoicePayload() => '[语音]',
      FilePayload(:final name) => '[文件] $name',
      StickerPayload(:final stickerId) => stickerId,
      SystemPayload(:final text) => text,
      CallPayload() => '[通话]',
    };
  }

  static String preview(WhaleMessage message) {
    return switch (message.payload) {
      TextPayload(:final text) => text,
      ImagePayload() => '[图片]',
      VideoPayload() => '[视频]',
      VoicePayload() => '[语音]',
      FilePayload(:final name) => '[文件] $name',
      StickerPayload(:final stickerId) => stickerId,
      SystemPayload(:final text) => text,
      CallPayload() => '[通话]',
    };
  }
}

class _Avatar extends StatelessWidget {
  const _Avatar({
    required this.label,
    required this.online,
    this.emoji = false,
  });

  final String label;
  final bool online;
  final bool emoji;

  @override
  Widget build(BuildContext context) {
    return Stack(
      clipBehavior: Clip.none,
      children: [
        Container(
          width: 40,
          height: 40,
          decoration: const BoxDecoration(
            color: WhaleColors.deepSea,
            shape: BoxShape.circle,
          ),
          alignment: Alignment.center,
          child: Text(
            emoji || label.isEmpty
                ? (label.isEmpty ? '📱' : label)
                : String.fromCharCode(label.runes.first),
            style: const TextStyle(fontSize: 18),
          ),
        ),
        Positioned(
          right: -1,
          bottom: -1,
          child: Container(
            width: 11,
            height: 11,
            decoration: BoxDecoration(
              color: online ? WhaleColors.accent : WhaleColors.textMuted,
              shape: BoxShape.circle,
              border: Border.all(color: WhaleColors.card, width: 2),
            ),
          ),
        ),
      ],
    );
  }
}

class _ServiceFooter extends StatelessWidget {
  const _ServiceFooter({required this.host});

  final HostService host;

  @override
  Widget build(BuildContext context) {
    final running = host.running;
    final color = switch (host.state) {
      HostState.running => WhaleColors.accent,
      HostState.failed => Colors.redAccent,
      _ => WhaleColors.textMuted,
    };
    final text = switch (host.state) {
      HostState.running =>
        '服务运行中 · ${host.lanIp ?? '127.0.0.1'}:${HostService.wsPort}',
      HostState.failed => '启动失败：${host.lastError ?? '未知错误'}',
      HostState.starting => '正在启动…',
      HostState.stopped => '服务未启动',
    };
    return Padding(
      padding: const EdgeInsets.fromLTRB(16, 12, 12, 12),
      child: Row(
        children: [
          Container(
            width: 8,
            height: 8,
            decoration: BoxDecoration(color: color, shape: BoxShape.circle),
          ),
          const SizedBox(width: 8),
          Expanded(
            child: Text(
              text,
              style: const TextStyle(fontSize: 11, color: WhaleColors.textMuted),
              maxLines: 2,
              overflow: TextOverflow.ellipsis,
            ),
          ),
          if (running)
            Text(
              host.phoneOnline ? '手机在线' : '手机离线',
              style: const TextStyle(fontSize: 11, color: WhaleColors.textMuted),
            )
          else
            IconButton(
              tooltip: '启动服务',
              onPressed: host.start,
              icon: const Icon(Icons.play_arrow, size: 18),
            ),
        ],
      ),
    );
  }
}
