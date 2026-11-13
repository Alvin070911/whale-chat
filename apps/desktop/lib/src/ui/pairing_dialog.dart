import 'dart:async';

import 'package:material_ui/material_ui.dart';
import 'package:qr_flutter/qr_flutter.dart';

import '../host/host_service.dart';
import '../theme.dart';

Future<void> showPairingDialog(BuildContext context, HostService host) async {
  host.beginPairing();
  await showDialog<void>(
    context: context,
    builder: (context) => _PairingDialog(host: host),
  );
}

class _PairingDialog extends StatefulWidget {
  const _PairingDialog({required this.host});

  final HostService host;

  @override
  State<_PairingDialog> createState() => _PairingDialogState();
}

class _PairingDialogState extends State<_PairingDialog> {
  Timer? _ticker;

  HostService get host => widget.host;

  @override
  void initState() {
    super.initState();
    _ticker = Timer.periodic(const Duration(seconds: 1), (_) {
      if (mounted) setState(() {});
    });
  }

  @override
  void dispose() {
    _ticker?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return AlertDialog(
      backgroundColor: WhaleColors.card,
      title: const Text('配对手机'),
      content: ListenableBuilder(
        listenable: host,
        builder: (context, child) {
          final peer = host.peer;
          if (peer != null) {
            return _PairedView(host: host);
          }
          final session = host.pairing;
          final code = host.pairingCode;
          if (session == null || code == null || session.expired) {
            return Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                const Text(
                  '二维码已过期',
                  style: TextStyle(color: WhaleColors.textMuted),
                ),
                const SizedBox(height: 12),
                FilledButton(
                  onPressed: () => setState(host.beginPairing),
                  child: const Text('刷新二维码'),
                ),
              ],
            );
          }
          final left = session.expiresAt.difference(DateTime.now()).inSeconds;
          return Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Container(
                color: Colors.white,
                padding: const EdgeInsets.all(10),
                child: QrImageView(
                  data: code,
                  size: 220,
                  backgroundColor: Colors.white,
                ),
              ),
              const SizedBox(height: 12),
              const Text(
                '手机和这台电脑连同一个 Wi-Fi，打开鲸聊点「扫码配对」',
                textAlign: TextAlign.center,
                style: TextStyle(fontSize: 12, color: WhaleColors.textMuted),
              ),
              const SizedBox(height: 10),
              Text(
                '地址 ${session.hostAddress}:${session.port} · ${left > 0 ? left : 0} 秒后失效',
                style: const TextStyle(fontSize: 11, color: WhaleColors.textMuted),
              ),
              const SizedBox(height: 12),
              TextButton(
                onPressed: () => setState(host.beginPairing),
                child: const Text('刷新二维码'),
              ),
            ],
          );
        },
      ),
      actions: [
        TextButton(
          onPressed: () => Navigator.of(context).pop(),
          child: const Text('关闭'),
        ),
      ],
    );
  }
}

class _PairedView extends StatelessWidget {
  const _PairedView({required this.host});

  final HostService host;

  @override
  Widget build(BuildContext context) {
    final peer = host.peer!;
    return Column(
      mainAxisSize: MainAxisSize.min,
      children: [
        const Text('✅', style: TextStyle(fontSize: 36)),
        const SizedBox(height: 12),
        Text(
          '${peer.name} 已配对',
          style: const TextStyle(fontSize: 16, color: WhaleColors.textPrimary),
        ),
        const SizedBox(height: 6),
        Text(
          host.phoneOnline ? '手机在线' : '手机暂时不在线',
          style: const TextStyle(fontSize: 12, color: WhaleColors.textMuted),
        ),
        const SizedBox(height: 18),
        OutlinedButton(
          onPressed: () async {
            await host.unpair();
            if (context.mounted) Navigator.of(context).pop();
          },
          child: const Text('解除配对'),
        ),
      ],
    );
  }
}
