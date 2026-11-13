import 'dart:io';

import 'package:material_ui/material_ui.dart';
import 'package:whale_protocol/whale_protocol.dart';

import '../host/autostart.dart';
import '../host/host_service.dart';
import '../theme.dart';
import 'theme_editor_dialog.dart';

Future<void> showSettingsDialog(BuildContext context, HostService host) {
  return showDialog<void>(
    context: context,
    builder: (context) => _SettingsDialog(host: host),
  );
}

class _SettingsDialog extends StatefulWidget {
  const _SettingsDialog({required this.host});

  final HostService host;

  @override
  State<_SettingsDialog> createState() => _SettingsDialogState();
}

class _SettingsDialogState extends State<_SettingsDialog> {
  late final TextEditingController _name;

  HostService get host => widget.host;

  @override
  void initState() {
    super.initState();
    _name = TextEditingController(text: host.deviceName);
  }

  @override
  void dispose() {
    _name.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return AlertDialog(
      backgroundColor: WhaleColors.card,
      title: const Text('设置'),
      content: SizedBox(
        width: 380,
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Text(
              '这台电脑的名字',
              style: TextStyle(fontSize: 12, color: WhaleColors.textMuted),
            ),
            const SizedBox(height: 6),
            TextField(
              controller: _name,
              decoration: const InputDecoration(
                isDense: true,
                border: OutlineInputBorder(),
              ),
              onSubmitted: (value) {
                host.settings.deviceName = value;
                setState(() {});
              },
            ),
            const SizedBox(height: 16),
            SwitchListTile(
              contentPadding: EdgeInsets.zero,
              title: const Text('开机自启', style: TextStyle(fontSize: 14)),
              value: host.settings.autoStart,
              onChanged: (value) async {
                host.settings.autoStart = value;
                await Autostart.apply(value);
                setState(() {});
              },
            ),
            const Divider(),
            ListTile(
              contentPadding: EdgeInsets.zero,
              leading: const Icon(Icons.palette_outlined, size: 20),
              title: const Text('气泡主题', style: TextStyle(fontSize: 14)),
              subtitle: Text(host.theme.name,
                  style: const TextStyle(fontSize: 11)),
              onTap: () => showThemeEditor(context, host),
            ),
            const Divider(),
            ListTile(
              contentPadding: EdgeInsets.zero,
              leading: Icon(
                host.bridgeRunning ? Icons.cloud_done : Icons.cloud_off,
                size: 20,
                color: host.bridgeRunning ? WhaleColors.accent : null,
              ),
              title: const Text('DSH 桥', style: TextStyle(fontSize: 14)),
              subtitle: Text(
                host.bridgeRunning
                    ? '已连接，AI 会话可以回话'
                    : (host.bridgeHint ?? '未启动'),
                style: const TextStyle(fontSize: 11),
              ),
              trailing: TextButton(
                onPressed: () async {
                  await host.restartBridge();
                  if (context.mounted) setState(() {});
                },
                child: const Text('重启'),
              ),
            ),
            const Divider(),
            _InfoRow(
              label: '服务端口',
              value:
                  '${HostService.wsPort} / ${HostService.mediaPort} / ${HostService.apiPort}',
            ),
            _InfoRow(label: '局域网地址', value: host.lanIp ?? '未获取到'),
            _InfoRow(label: '协议版本', value: 'v$kProtocolVersion'),
            _InfoRow(label: '数据目录', value: host.paths.root.path),
            const SizedBox(height: 12),
            TextButton.icon(
              onPressed: () => Process.start('explorer', [host.paths.root.path]),
              icon: const Icon(Icons.folder_open, size: 16),
              label: const Text('打开数据目录'),
            ),
          ],
        ),
      ),
      actions: [
        TextButton(
          onPressed: () => Navigator.of(context).pop(),
          child: const Text('完成'),
        ),
      ],
    );
  }
}

class _InfoRow extends StatelessWidget {
  const _InfoRow({required this.label, required this.value});

  final String label;
  final String value;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 4),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          SizedBox(
            width: 80,
            child: Text(
              label,
              style: const TextStyle(fontSize: 12, color: WhaleColors.textMuted),
            ),
          ),
          Expanded(
            child: Text(value, style: const TextStyle(fontSize: 12)),
          ),
        ],
      ),
    );
  }
}
