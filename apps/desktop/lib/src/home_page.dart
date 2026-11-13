import 'package:material_ui/material_ui.dart';
import 'package:whale_protocol/whale_protocol.dart';

import 'theme.dart';

/// 主界面：左侧会话列表 300px + 右侧聊天区（窄窗时只留聊天区）。
class HostHomePage extends StatelessWidget {
  const HostHomePage({super.key});

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      body: LayoutBuilder(
        builder: (context, constraints) {
          if (constraints.maxWidth < 720) {
            return const _ChatPane(showHint: true);
          }
          return const Row(
            children: [
              SizedBox(width: 300, child: _ChatListPane()),
              VerticalDivider(width: 1),
              Expanded(child: _ChatPane(showHint: false)),
            ],
          );
        },
      ),
    );
  }
}

class _ChatListPane extends StatelessWidget {
  const _ChatListPane();

  @override
  Widget build(BuildContext context) {
    return Container(
      color: WhaleColors.panel,
      child: const Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          _PaneHeader(),
          Divider(height: 1),
          Expanded(child: _EmptyChatList()),
          Divider(height: 1),
          _HostStatusBar(),
        ],
      ),
    );
  }
}

class _EmptyChatList extends StatelessWidget {
  const _EmptyChatList();

  @override
  Widget build(BuildContext context) {
    return const Center(
      child: Padding(
        padding: EdgeInsets.all(24),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Icon(Icons.chat_bubble_outline, size: 34, color: WhaleColors.textMuted),
            SizedBox(height: 12),
            Text(
              '还没有会话',
              style: TextStyle(color: WhaleColors.textMuted),
              textAlign: TextAlign.center,
            ),
            SizedBox(height: 6),
            Text(
              '手机配对成功后会自动出现',
              style: TextStyle(color: WhaleColors.textMuted, fontSize: 12),
              textAlign: TextAlign.center,
            ),
          ],
        ),
      ),
    );
  }
}

class _PaneHeader extends StatelessWidget {
  const _PaneHeader();

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.fromLTRB(16, 14, 12, 12),
      child: Row(
        children: [
          const Text('🐋', style: TextStyle(fontSize: 22)),
          const SizedBox(width: 10),
          const Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  '鲸聊',
                  style: TextStyle(
                    fontSize: 17,
                    fontWeight: FontWeight.w700,
                    color: WhaleColors.textPrimary,
                  ),
                ),
                Text(
                  'WhaleChat · 主机',
                  style: TextStyle(fontSize: 11, color: WhaleColors.textMuted),
                ),
              ],
            ),
          ),
          IconButton(
            tooltip: '设置（M1）',
            onPressed: null,
            icon: const Icon(Icons.settings_outlined, size: 19),
          ),
        ],
      ),
    );
  }
}

class _HostStatusBar extends StatelessWidget {
  const _HostStatusBar();

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Container(
                width: 8,
                height: 8,
                decoration: const BoxDecoration(
                  color: WhaleColors.textMuted,
                  shape: BoxShape.circle,
                ),
              ),
              const SizedBox(width: 8),
              const Expanded(
                child: Text(
                  '本地服务未启动',
                  style: TextStyle(fontSize: 12, color: WhaleColors.textMuted),
                  overflow: TextOverflow.ellipsis,
                ),
              ),
              Text(
                '协议 v$kProtocolVersion',
                style: const TextStyle(fontSize: 11, color: WhaleColors.textMuted),
              ),
            ],
          ),
          const SizedBox(height: 8),
          const Text(
            'WS 47800 · HTTP 47801 · API 47802',
            style: TextStyle(fontSize: 11, color: WhaleColors.textMuted),
          ),
        ],
      ),
    );
  }
}

class _ChatPane extends StatelessWidget {
  const _ChatPane({required this.showHint});

  /// 窄窗时提示这是桌面端的主界面。
  final bool showHint;

  @override
  Widget build(BuildContext context) {
    return Container(
      color: WhaleColors.deepSea,
      child: Center(
        child: Padding(
          padding: const EdgeInsets.all(32),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              const Text('🐋', style: TextStyle(fontSize: 56)),
              const SizedBox(height: 18),
              const Text(
                '鲸聊 WhaleChat',
                style: TextStyle(
                  fontSize: 20,
                  fontWeight: FontWeight.w700,
                  color: WhaleColors.textPrimary,
                ),
              ),
              const SizedBox(height: 8),
              Text(
                showHint
                    ? '桌面端窗口比较窄，拉宽就能看到会话列表'
                    : '用手机上的鲸聊扫码配对，这里就会出现会话',
                style: const TextStyle(color: WhaleColors.textMuted),
                textAlign: TextAlign.center,
              ),
              const SizedBox(height: 24),
              const _StageBadge(),
            ],
          ),
        ),
      ),
    );
  }
}

class _StageBadge extends StatelessWidget {
  const _StageBadge();

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 8),
      decoration: BoxDecoration(
        color: WhaleColors.card,
        borderRadius: BorderRadius.circular(999),
        border: Border.all(color: WhaleColors.line),
      ),
      child: const Text(
        'M0 · 工程骨架',
        style: TextStyle(fontSize: 12, color: WhaleColors.accent),
      ),
    );
  }
}
