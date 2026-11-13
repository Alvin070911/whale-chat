import 'dart:async';

import 'package:material_ui/material_ui.dart';
import 'package:mobile_scanner/mobile_scanner.dart';
import 'package:whale_protocol/whale_protocol.dart';

import '../client/whale_client.dart';
import '../theme.dart';

/// 未配对时的首页：扫码 or 粘贴配对信息。
class ConnectPage extends StatefulWidget {
  const ConnectPage({super.key, required this.client});

  final WhaleClient client;

  @override
  State<ConnectPage> createState() => _ConnectPageState();
}

class _ConnectPageState extends State<ConnectPage> {
  final TextEditingController _manual = TextEditingController();
  final MobileScannerController _scanner = MobileScannerController(
    detectionSpeed: DetectionSpeed.noDuplicates,
    formats: const [BarcodeFormat.qrCode],
  );
  bool _busy = false;
  String? _localError;
  bool _manualMode = false;

  @override
  void dispose() {
    _scanner.dispose();
    _manual.dispose();
    super.dispose();
  }

  Future<void> _pair(String raw) async {
    if (_busy) return;
    setState(() {
      _busy = true;
      _localError = null;
    });
    try {
      final payload = PairingPayload.parse(raw);
      await widget.client.startPairing(payload);
    } on ProtocolException catch (error) {
      setState(() => _localError = error.message);
    } catch (error) {
      setState(() => _localError = '配对失败：$error');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  void _onDetect(BarcodeCapture capture) {
    for (final barcode in capture.barcodes) {
      final raw = barcode.rawValue;
      if (raw != null && raw.startsWith('whale://')) {
        unawaited(_pair(raw));
        return;
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: const Row(
          children: [
            Text('🐋', style: TextStyle(fontSize: 18)),
            SizedBox(width: 8),
            Text('鲸聊'),
          ],
        ),
      ),
      body: Column(
        children: [
          if (_busy) const LinearProgressIndicator(minHeight: 2),
          Expanded(
            child: _manualMode ? _buildManual() : _buildScanner(),
          ),
          const Divider(height: 1),
          SafeArea(
            top: false,
            child: Padding(
              padding: const EdgeInsets.fromLTRB(16, 10, 16, 14),
              child: Column(
                children: [
                  if (_localError != null || widget.client.error != null)
                    Padding(
                      padding: const EdgeInsets.only(bottom: 8),
                      child: Text(
                        _localError ?? widget.client.error!,
                        textAlign: TextAlign.center,
                        style: const TextStyle(color: Colors.redAccent, fontSize: 12),
                      ),
                    ),
                  TextButton.icon(
                    onPressed: () => setState(() => _manualMode = !_manualMode),
                    icon: Icon(
                      _manualMode ? Icons.qr_code_scanner : Icons.keyboard,
                      size: 18,
                    ),
                    label: Text(_manualMode ? '改用扫码' : '粘贴配对信息'),
                  ),
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildScanner() {
    return Column(
      children: [
        Expanded(
          child: Stack(
            alignment: Alignment.center,
            children: [
              MobileScanner(
                controller: _scanner,
                onDetect: _onDetect,
                errorBuilder: (context, error) => Center(
                  child: Padding(
                    padding: const EdgeInsets.all(24),
                    child: Text(
                      '打不开摄像头：${error.errorCode}\n可以改用下面的「粘贴配对信息」',
                      textAlign: TextAlign.center,
                      style: const TextStyle(color: WhaleColors.textMuted),
                    ),
                  ),
                ),
              ),
              IgnorePointer(
                child: Container(
                  width: 220,
                  height: 220,
                  decoration: BoxDecoration(
                    border: Border.all(color: WhaleColors.accent, width: 2),
                    borderRadius: BorderRadius.circular(16),
                  ),
                ),
              ),
            ],
          ),
        ),
        const Padding(
          padding: EdgeInsets.symmetric(horizontal: 32, vertical: 16),
          child: Text(
            '对准电脑上鲸聊的二维码\n手机和电脑要连同一个 Wi-Fi',
            textAlign: TextAlign.center,
            style: TextStyle(color: WhaleColors.textMuted, height: 1.5),
          ),
        ),
      ],
    );
  }

  Widget _buildManual() {
    return SingleChildScrollView(
      padding: const EdgeInsets.all(24),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          const Text(
            '把电脑上生成的配对信息粘贴进来（whale:// 开头）',
            style: TextStyle(color: WhaleColors.textMuted, fontSize: 13),
          ),
          const SizedBox(height: 14),
          TextField(
            controller: _manual,
            minLines: 4,
            maxLines: 6,
            decoration: const InputDecoration(
              hintText: 'whale://pair?h=192.168.1.45&p=47800&t=...&k=...',
              border: OutlineInputBorder(),
            ),
          ),
          const SizedBox(height: 16),
          FilledButton(
            onPressed: _busy ? null : () => _pair(_manual.text),
            child: const Text('连接'),
          ),
        ],
      ),
    );
  }
}
