import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:file_picker/file_picker.dart';
import 'package:material_ui/material_ui.dart';

import '../host/host_service.dart';
import '../theme/bubble_theme.dart';

Future<void> showThemeEditor(BuildContext context, HostService host) async {
  await showDialog<void>(
    context: context,
    builder: (context) => _ThemeEditorDialog(host: host),
  );
}

class _ThemeEditorDialog extends StatefulWidget {
  const _ThemeEditorDialog({required this.host});

  final HostService host;

  @override
  State<_ThemeEditorDialog> createState() => _ThemeEditorDialogState();
}

class _ThemeEditorDialogState extends State<_ThemeEditorDialog> {
  late BubbleTheme _theme = widget.host.theme;
  late final TextEditingController _name =
      TextEditingController(text: _theme.name);
  String? _message;

  @override
  void dispose() {
    _name.dispose();
    super.dispose();
  }

  void _update(BubbleTheme next) => setState(() => _theme = next);

  Future<void> _export() async {
    final bytes = Uint8List.fromList(utf8.encode(_theme.encode()));
    final uri = await FilePicker.saveFile(
      fileName: 'whalechat-theme-${_theme.name}.json',
      bytes: bytes,
    );
    if (uri != null && mounted) {
      setState(() => _message = '已导出到 $uri');
    }
  }

  Future<void> _import() async {
    final files = await FilePicker.pickFiles(type: FileType.custom, allowedExtensions: const ['json']);
    final path = files.isEmpty ? null : files.first.path;
    if (path == null) return;
    try {
      final raw = await File(path).readAsString();
      final theme = BubbleTheme.decode(raw);
      _name.text = theme.name;
      setState(() {
        _theme = theme;
        _message = '已导入「${theme.name}」，点保存生效';
      });
    } catch (error) {
      setState(() => _message = '导入失败：$error');
    }
  }

  @override
  Widget build(BuildContext context) {
    return AlertDialog(
      backgroundColor: const Color(0xFF121A2B),
      title: const Text('气泡主题'),
      content: SizedBox(
        width: 780,
        height: 500,
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Expanded(child: _Preview(theme: _theme)),
            const SizedBox(width: 20),
            SizedBox(
              width: 330,
              child: SingleChildScrollView(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    TextField(
                      controller: _name,
                      onChanged: (value) => _update(_theme.copyWith(name: value)),
                      decoration: const InputDecoration(
                        labelText: '主题名',
                        isDense: true,
                        border: OutlineInputBorder(),
                      ),
                    ),
                    const SizedBox(height: 14),
                    _colorRow('自己的气泡', _theme.selfBubble,
                        (c) => _update(_theme.copyWith(selfBubble: c))),
                    _colorRow('对方的气泡', _theme.peerBubble,
                        (c) => _update(_theme.copyWith(peerBubble: c))),
                    _colorRow('自己的文字', _theme.selfText,
                        (c) => _update(_theme.copyWith(selfText: c))),
                    _colorRow('对方的文字', _theme.peerText,
                        (c) => _update(_theme.copyWith(peerText: c))),
                    _colorRow('聊天背景', _theme.background,
                        (c) => _update(_theme.copyWith(background: c))),
                    _colorRow('强调色', _theme.accent,
                        (c) => _update(_theme.copyWith(accent: c))),
                    const SizedBox(height: 8),
                    _slider('圆角', _theme.radius, 0, 24,
                        (v) => _update(_theme.copyWith(radius: v))),
                    _slider('字号', _theme.fontSize, 12, 20,
                        (v) => _update(_theme.copyWith(fontSize: v))),
                    _slider('行高', _theme.lineHeight, 1.2, 1.8,
                        (v) => _update(_theme.copyWith(lineHeight: v))),
                    _slider('气泡最大宽度', _theme.maxWidth, 300, 640,
                        (v) => _update(_theme.copyWith(maxWidth: v))),
                    if (_message != null)
                      Padding(
                        padding: const EdgeInsets.only(top: 10),
                        child: Text(_message!,
                            style: const TextStyle(fontSize: 12)),
                      ),
                  ],
                ),
              ),
            ),
          ],
        ),
      ),
      actions: [
        TextButton(onPressed: _import, child: const Text('导入')),
        TextButton(onPressed: _export, child: const Text('导出')),
        TextButton(
          onPressed: () {
            _name.text = BubbleTheme.fallback.name;
            _update(BubbleTheme.fallback);
          },
          child: const Text('重置'),
        ),
        TextButton(
          onPressed: () => Navigator.of(context).pop(),
          child: const Text('取消'),
        ),
        FilledButton(
          onPressed: () async {
            await widget.host.saveTheme(_theme);
            if (context.mounted) Navigator.of(context).pop();
          },
          child: const Text('保存'),
        ),
      ],
    );
  }

  Widget _colorRow(String label, Color value, ValueChanged<Color> onChanged) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 10),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(label, style: const TextStyle(fontSize: 12, color: Colors.white70)),
          const SizedBox(height: 6),
          Wrap(
            spacing: 6,
            runSpacing: 6,
            children: [
              for (final color in kThemePalette)
                GestureDetector(
                  onTap: () => onChanged(color),
                  child: Container(
                    width: 24,
                    height: 24,
                    decoration: BoxDecoration(
                      color: color,
                      borderRadius: BorderRadius.circular(6),
                      border: Border.all(
                        color: color.toARGB32() == value.toARGB32()
                            ? Colors.white
                            : Colors.white24,
                        width: color.toARGB32() == value.toARGB32() ? 2 : 1,
                      ),
                    ),
                  ),
                ),
            ],
          ),
        ],
      ),
    );
  }

  Widget _slider(
    String label,
    double value,
    double min,
    double max,
    ValueChanged<double> onChanged,
  ) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text('$label：${value.toStringAsFixed(0)}',
            style: const TextStyle(fontSize: 12, color: Colors.white70)),
        Slider(
          value: value.clamp(min, max),
          min: min,
          max: max,
          onChanged: onChanged,
        ),
      ],
    );
  }
}

class _Preview extends StatelessWidget {
  const _Preview({required this.theme});

  final BubbleTheme theme;

  @override
  Widget build(BuildContext context) {
    Widget bubble(String text, bool mine) {
      return Align(
        alignment: mine ? Alignment.centerRight : Alignment.centerLeft,
        child: Container(
          constraints: BoxConstraints(maxWidth: theme.maxWidth * 0.7),
          margin: const EdgeInsets.symmetric(vertical: 6),
          padding: const EdgeInsets.all(10),
          decoration: BoxDecoration(
            color: mine ? theme.selfBubble : theme.peerBubble,
            borderRadius: BorderRadius.circular(theme.radius),
          ),
          child: Text(
            text,
            style: TextStyle(
              color: mine ? theme.selfText : theme.peerText,
              fontSize: theme.fontSize,
              height: theme.lineHeight,
            ),
          ),
        ),
      );
    }

    return ClipRRect(
      borderRadius: BorderRadius.circular(12),
      child: Container(
        color: theme.background,
        padding: const EdgeInsets.all(16),
        child: Column(
          children: [
            Row(
              children: [
                Icon(Icons.qr_code_2, size: 16, color: theme.accent),
                const SizedBox(width: 6),
                Text('预览',
                    style: TextStyle(fontSize: 12, color: theme.accent)),
              ],
            ),
            const SizedBox(height: 10),
            Expanded(
              child: Align(
                alignment: Alignment.topLeft,
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    bubble('你好，鲸聊通了', false),
                    bubble('收到，这条是我发的', true),
                    bubble('这条主题换了一个样子，看看效果～', false),
                  ],
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}
