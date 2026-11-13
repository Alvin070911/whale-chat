import 'package:material_ui/material_ui.dart';
import 'package:whale_protocol/whale_protocol.dart';

import 'theme.dart';

/// 手机端单栏：空状态 + 底部输入条（未连接时禁用）。
class MobileHomePage extends StatelessWidget {
  const MobileHomePage({super.key});

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: const Row(
          children: [
            Text('🐋', style: TextStyle(fontSize: 18)),
            SizedBox(width: 8),
            Text('鲸聊'),
            SizedBox(width: 8),
            Text(
              '协议 v$kProtocolVersion',
              style: TextStyle(fontSize: 11, color: WhaleColors.textMuted),
            ),
          ],
        ),
        actions: [
          IconButton(
            tooltip: '设置（M1）',
            onPressed: null,
            icon: const Icon(Icons.settings_outlined),
          ),
        ],
      ),
      body: Column(
        children: [
          const Expanded(child: _ConnectEmptyState()),
          const Divider(height: 1),
          const _ComposerBar(),
        ],
      ),
    );
  }
}

class _ConnectEmptyState extends StatelessWidget {
  const _ConnectEmptyState();

  @override
  Widget build(BuildContext context) {
    return Center(
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 32),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            const Text('🐋', style: TextStyle(fontSize: 64)),
            const SizedBox(height: 20),
            const Text(
              '还没连上电脑',
              style: TextStyle(
                fontSize: 18,
                fontWeight: FontWeight.w600,
                color: WhaleColors.textPrimary,
              ),
            ),
            const SizedBox(height: 8),
            const Text(
              '手机和电脑连同一个 Wi-Fi，\n扫电脑上鲸聊的二维码就能开始',
              textAlign: TextAlign.center,
              style: TextStyle(color: WhaleColors.textMuted, height: 1.5),
            ),
            const SizedBox(height: 28),
            FilledButton.icon(
              onPressed: null,
              icon: const Icon(Icons.qr_code_scanner),
              label: const Text('扫码配对（M1）'),
            ),
            const SizedBox(height: 12),
            TextButton(
              onPressed: null,
              child: const Text('手动输入 IP'),
            ),
          ],
        ),
      ),
    );
  }
}

class _ComposerBar extends StatelessWidget {
  const _ComposerBar();

  @override
  Widget build(BuildContext context) {
    return SafeArea(
      top: false,
      child: Container(
        padding: const EdgeInsets.fromLTRB(12, 8, 12, 8),
        color: WhaleColors.panel,
        child: Row(
          children: [
            IconButton(
              onPressed: null,
              icon: const Icon(Icons.add_circle_outline),
            ),
            const Expanded(
              child: TextField(
                enabled: false,
                decoration: InputDecoration(
                  hintText: '连接电脑后才能发消息',
                  isDense: true,
                  border: OutlineInputBorder(),
                ),
              ),
            ),
            const SizedBox(width: 8),
            IconButton(
              onPressed: null,
              icon: const Icon(Icons.mic_none),
            ),
          ],
        ),
      ),
    );
  }
}
