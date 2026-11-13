import 'dart:async';
import 'dart:io';

import 'package:file_picker/file_picker.dart';
import 'package:flutter/services.dart';
import 'package:intl/intl.dart';
import 'package:material_ui/material_ui.dart';
import 'package:whale_protocol/whale_protocol.dart';

import '../host/host_service.dart';
import '../theme.dart';
import 'pairing_dialog.dart';

const List<String> kStickers = [
  '🐋', '🐳', '🐟', '🦑', '😀', '😄', '😂', '🥹',
  '😊', '😍', '😘', '😜', '🤔', '😎', '😭', '😡',
  '👍', '👏', '🙏', '❤️', '🎉', '🔥', '💯', '🌊',
];

class ChatPanel extends StatefulWidget {
  const ChatPanel({super.key, required this.host});

  final HostService host;

  @override
  State<ChatPanel> createState() => _ChatPanelState();
}

class _ChatPanelState extends State<ChatPanel> {
  final TextEditingController _input = TextEditingController();
  final ScrollController _scroll = ScrollController();
  WhaleMessage? _replyTo;
  bool _searching = false;
  String _query = '';
  int _lastCount = 0;
  Timer? _typingTimer;

  HostService get host => widget.host;

  @override
  void initState() {
    super.initState();
    host.addListener(_onHostChanged);
    _lastCount = host.messages.length;
  }

  @override
  void dispose() {
    host.removeListener(_onHostChanged);
    _input.dispose();
    _scroll.dispose();
    _typingTimer?.cancel();
    super.dispose();
  }

  void _onHostChanged() {
    if (!mounted) return;
    final count = host.messages.length;
    if (count != _lastCount) {
      _lastCount = count;
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (_scroll.hasClients && _scroll.offset < 80) {
          _scroll.animateTo(
            0,
            duration: const Duration(milliseconds: 200),
            curve: Curves.easeOut,
          );
        }
      });
    }
    setState(() {});
  }

  void _onInputChanged(String value) {
    host.sendTyping(value.trim().isNotEmpty);
    _typingTimer?.cancel();
    _typingTimer = Timer(const Duration(seconds: 2), () {
      host.sendTyping(false);
    });
  }

  Future<void> _send() async {
    final text = _input.text.trim();
    if (text.isEmpty) return;
    _input.clear();
    host.sendTyping(false);
    await host.sendText(text, replyTo: _replyTo?.id);
    setState(() => _replyTo = null);
  }

  Future<void> _pickImage() async {
    final files = await FilePicker.pickFiles(type: FileType.image);
    final path = files.isEmpty ? null : files.first.path;
    if (path == null) return;
    await host.sendImageFile(path);
  }

  Future<void> _pickFile() async {
    final files = await FilePicker.pickFiles();
    final path = files.isEmpty ? null : files.first.path;
    if (path == null) return;
    await host.sendAnyFile(path);
  }

  void _showStickers() {
    showDialog<void>(
      context: context,
      builder: (dialogContext) => AlertDialog(
        backgroundColor: WhaleColors.card,
        title: const Text('表情包'),
        content: SizedBox(
          width: 320,
          child: GridView.count(
            crossAxisCount: 6,
            shrinkWrap: true,
            children: [
              for (final sticker in kStickers)
                InkWell(
                  onTap: () {
                    Navigator.of(dialogContext).pop();
                    host.sendSticker(sticker);
                  },
                  child: Center(
                    child: Text(sticker, style: const TextStyle(fontSize: 26)),
                  ),
                ),
            ],
          ),
        ),
      ),
    );
  }

  List<WhaleMessage> get _visible {
    if (_searching && _query.trim().isNotEmpty) {
      return host.search(_query).reversed.toList(growable: false);
    }
    return host.messages.reversed.toList(growable: false);
  }

  @override
  Widget build(BuildContext context) {
    final peer = host.peer;
    return Container(
      color: WhaleColors.deepSea,
      child: Column(
        children: [
          _Header(
            host: host,
            searching: _searching,
            onSearchToggle: () => setState(() {
              _searching = !_searching;
              _query = '';
            }),
            onQueryChanged: (value) => setState(() => _query = value),
          ),
          const Divider(height: 1),
          Expanded(
            child: peer == null
                ? const _NotPairedHint()
                : (_visible.isEmpty
                    ? const _EmptyChat()
                    : ListView.builder(
                        controller: _scroll,
                        reverse: true,
                        padding: const EdgeInsets.symmetric(
                          horizontal: 24,
                          vertical: 16,
                        ),
                        itemCount: _visible.length,
                        itemBuilder: (context, index) {
                          final message = _visible[index];
                          return MessageTile(
                            host: host,
                            message: message,
                            onReply: () => setState(() => _replyTo = message),
                            onDelete: () => host.deleteMessage(message.id),
                          );
                        },
                      )),
          ),
          if (peer != null) ...[
            const Divider(height: 1),
            Composer(
              controller: _input,
              replyTo: _replyTo,
              onCancelReply: () => setState(() => _replyTo = null),
              onChanged: _onInputChanged,
              onSend: _send,
              onPickImage: _pickImage,
              onPickFile: _pickFile,
              onStickers: _showStickers,
              enabled: host.running,
            ),
          ],
        ],
      ),
    );
  }
}

class _Header extends StatelessWidget {
  const _Header({
    required this.host,
    required this.searching,
    required this.onSearchToggle,
    required this.onQueryChanged,
  });

  final HostService host;
  final bool searching;
  final VoidCallback onSearchToggle;
  final ValueChanged<String> onQueryChanged;

  @override
  Widget build(BuildContext context) {
    final peer = host.peer;
    final status = peer == null
        ? '未配对'
        : (host.peerTyping
            ? '正在输入…'
            : (host.phoneOnline ? '在线' : '离线，消息会在连上后补发'));
    return Padding(
      padding: const EdgeInsets.fromLTRB(20, 12, 12, 12),
      child: Row(
        children: [
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  peer?.name ?? '鲸聊 WhaleChat',
                  style: const TextStyle(
                    fontSize: 16,
                    fontWeight: FontWeight.w600,
                    color: WhaleColors.textPrimary,
                  ),
                ),
                const SizedBox(height: 2),
                Text(
                  status,
                  style: TextStyle(
                    fontSize: 12,
                    color: host.peerTyping
                        ? WhaleColors.accent
                        : WhaleColors.textMuted,
                  ),
                ),
              ],
            ),
          ),
          if (searching)
            SizedBox(
              width: 240,
              child: TextField(
                autofocus: true,
                onChanged: onQueryChanged,
                decoration: const InputDecoration(
                  isDense: true,
                  hintText: '搜索历史消息',
                  prefixIcon: Icon(Icons.search, size: 16),
                ),
              ),
            ),
          IconButton(
            tooltip: searching ? '关闭搜索' : '搜索历史',
            onPressed: onSearchToggle,
            icon: Icon(searching ? Icons.close : Icons.search, size: 20),
          ),
          IconButton(
            tooltip: '配对 / 解绑',
            onPressed: () => showPairingDialog(context, host),
            icon: const Icon(Icons.qr_code_2, size: 20),
          ),
        ],
      ),
    );
  }
}

class _NotPairedHint extends StatelessWidget {
  const _NotPairedHint();

  @override
  Widget build(BuildContext context) {
    return const Center(
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          Text('🐋', style: TextStyle(fontSize: 56)),
          SizedBox(height: 16),
          Text(
            '还没有配对的手机',
            style: TextStyle(fontSize: 18, color: WhaleColors.textPrimary),
          ),
          SizedBox(height: 8),
          Text(
            '点右上角二维码按钮，用手机扫一下',
            style: TextStyle(color: WhaleColors.textMuted),
          ),
        ],
      ),
    );
  }
}

class _EmptyChat extends StatelessWidget {
  const _EmptyChat();

  @override
  Widget build(BuildContext context) {
    return const Center(
      child: Text(
        '还没有消息，说点什么吧',
        style: TextStyle(color: WhaleColors.textMuted),
      ),
    );
  }
}

class MessageTile extends StatelessWidget {
  const MessageTile({
    super.key,
    required this.host,
    required this.message,
    required this.onReply,
    required this.onDelete,
  });

  final HostService host;
  final WhaleMessage message;
  final VoidCallback onReply;
  final VoidCallback onDelete;

  bool get _mine => message.sender != MessageSenders.mobile;

  @override
  Widget build(BuildContext context) {
    final payload = message.payload;
    if (payload is SystemPayload) {
      return Padding(
        padding: const EdgeInsets.symmetric(vertical: 10),
        child: Center(
          child: Container(
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
            decoration: BoxDecoration(
              color: WhaleColors.card,
              borderRadius: BorderRadius.circular(999),
            ),
            child: Text(
              payload.text,
              style: const TextStyle(fontSize: 11, color: WhaleColors.textMuted),
            ),
          ),
        ),
      );
    }

    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 5),
      child: Row(
        mainAxisAlignment:
            _mine ? MainAxisAlignment.end : MainAxisAlignment.start,
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          if (!_mine) ...[
            const CircleAvatar(
              radius: 16,
              backgroundColor: WhaleColors.card,
              child: Text('📱', style: TextStyle(fontSize: 14)),
            ),
            const SizedBox(width: 8),
          ],
          Flexible(
            child: _Bubble(
              host: host,
              message: message,
              mine: _mine,
              onReply: onReply,
              onDelete: onDelete,
            ),
          ),
          if (_mine) ...[
            const SizedBox(width: 8),
            CircleAvatar(
              radius: 16,
              backgroundColor: WhaleColors.card,
              child: Text(
                message.sender == MessageSenders.dsh ? '🤖' : '🐋',
                style: const TextStyle(fontSize: 14),
              ),
            ),
          ],
        ],
      ),
    );
  }
}

class _Bubble extends StatelessWidget {
  const _Bubble({
    required this.host,
    required this.message,
    required this.mine,
    required this.onReply,
    required this.onDelete,
  });

  final HostService host;
  final WhaleMessage message;
  final bool mine;
  final VoidCallback onReply;
  final VoidCallback onDelete;

  @override
  Widget build(BuildContext context) {
    final background = mine ? WhaleColors.primary : WhaleColors.card;
    final foreground = mine ? Colors.white : WhaleColors.textPrimary;

    return GestureDetector(
      onSecondaryTapDown: (details) => _menu(context, details.globalPosition),
      onLongPressStart: (details) => _menu(context, details.globalPosition),
      child: Container(
        constraints: const BoxConstraints(maxWidth: 460),
        padding: EdgeInsets.all(_padding),
        decoration: BoxDecoration(
          color: background,
          borderRadius: BorderRadius.circular(12),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            if (message.replyTo != null) _Quote(host: host, id: message.replyTo!),
            _content(context, foreground),
            const SizedBox(height: 4),
            Row(
              mainAxisSize: MainAxisSize.min,
              children: [
                Text(
                  DateFormat('HH:mm').format(
                    DateTime.fromMillisecondsSinceEpoch(message.ts),
                  ),
                  style: TextStyle(
                    fontSize: 10,
                    color: mine ? Colors.white70 : WhaleColors.textMuted,
                  ),
                ),
                if (mine) ...[
                  const SizedBox(width: 4),
                  Icon(
                    message.status == MessageStatus.read
                        ? Icons.done_all
                        : Icons.done,
                    size: 13,
                    color: Colors.white70,
                  ),
                ],
              ],
            ),
          ],
        ),
      ),
    );
  }

  double get _padding => message.payload is TextPayload ? 10 : 4;

  Widget _content(BuildContext context, Color foreground) {
    final payload = message.payload;
    return switch (payload) {
      TextPayload(:final text) => SelectableText(
          text,
          style: TextStyle(color: foreground, fontSize: 14, height: 1.45),
        ),
      StickerPayload(:final stickerId) => Text(
          stickerId,
          style: const TextStyle(fontSize: 44),
        ),
      ImagePayload(:final mediaId, :final caption) => Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            ClipRRect(
              borderRadius: BorderRadius.circular(8),
              child: Image.file(
                File(host.mediaPathFor(mediaId)),
                width: 260,
                fit: BoxFit.cover,
                errorBuilder: (context, error, stack) => const SizedBox(
                  width: 200,
                  height: 80,
                  child: Center(
                    child: Text('图片已丢失', style: TextStyle(fontSize: 12)),
                  ),
                ),
              ),
            ),
            if (caption != null && caption.isNotEmpty)
              Padding(
                padding: const EdgeInsets.fromLTRB(6, 6, 6, 2),
                child: Text(caption, style: TextStyle(color: foreground)),
              ),
          ],
        ),
      FilePayload(:final name, :final size, :final mediaId) => _FileCard(
          name: name,
          size: size,
          onOpen: () => Process.start('explorer', [host.mediaPathFor(mediaId)]),
        ),
      SystemPayload(:final text) =>
        Text(text, style: TextStyle(color: foreground)),
      VideoPayload() => const Padding(
          padding: EdgeInsets.all(8),
          child: Text('视频消息（v1.1 支持播放）'),
        ),
      VoicePayload() => const Padding(
          padding: EdgeInsets.all(8),
          child: Text('语音消息（v1.1 支持播放）'),
        ),
      CallPayload() => const Padding(
          padding: EdgeInsets.all(8),
          child: Text('通话消息（v1.2 支持）'),
        ),
    };
  }

  Future<void> _menu(BuildContext context, Offset position) async {
    final overlay = Overlay.of(context).context.findRenderObject() as RenderBox;
    final selected = await showMenu<String>(
      context: context,
      position: RelativeRect.fromLTRB(
        position.dx,
        position.dy,
        overlay.size.width - position.dx,
        overlay.size.height - position.dy,
      ),
      items: const [
        PopupMenuItem(value: 'copy', child: Text('复制')),
        PopupMenuItem(value: 'reply', child: Text('引用')),
        PopupMenuItem(value: 'delete', child: Text('删除')),
      ],
    );
    if (!context.mounted || selected == null) return;
    switch (selected) {
      case 'copy':
        final text = switch (message.payload) {
          TextPayload(:final text) => text,
          StickerPayload(:final stickerId) => stickerId,
          _ => '',
        };
        if (text.isNotEmpty) {
          await Clipboard.setData(ClipboardData(text: text));
        }
      case 'reply':
        onReply();
      case 'delete':
        onDelete();
    }
  }
}

class _Quote extends StatelessWidget {
  const _Quote({required this.host, required this.id});

  final HostService host;
  final String id;

  @override
  Widget build(BuildContext context) {
    WhaleMessage? original;
    for (final message in host.messages) {
      if (message.id == id) {
        original = message;
        break;
      }
    }
    final text = original == null
        ? '引用的消息已删除'
        : switch (original.payload) {
            TextPayload(:final text) => text,
            _ => '[非文本消息]',
          };
    return Container(
      margin: const EdgeInsets.only(bottom: 6),
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 6),
      decoration: BoxDecoration(
        color: Colors.black26,
        borderRadius: BorderRadius.circular(6),
      ),
      child: Text(
        text,
        maxLines: 2,
        overflow: TextOverflow.ellipsis,
        style: const TextStyle(fontSize: 11, color: Colors.white70),
      ),
    );
  }
}

class _FileCard extends StatelessWidget {
  const _FileCard({required this.name, required this.size, required this.onOpen});

  final String name;
  final int size;
  final VoidCallback onOpen;

  @override
  Widget build(BuildContext context) {
    return InkWell(
      onTap: onOpen,
      child: Padding(
        padding: const EdgeInsets.all(8),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            const Icon(Icons.insert_drive_file_outlined, size: 30),
            const SizedBox(width: 10),
            Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(name, style: const TextStyle(fontSize: 13)),
                Text(
                  formatBytes(size),
                  style: const TextStyle(fontSize: 11, color: Colors.white70),
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }
}

String formatBytes(int bytes) {
  if (bytes < 1024) return '$bytes B';
  if (bytes < 1024 * 1024) return '${(bytes / 1024).toStringAsFixed(1)} KB';
  return '${(bytes / 1024 / 1024).toStringAsFixed(1)} MB';
}

class Composer extends StatelessWidget {
  const Composer({
    super.key,
    required this.controller,
    required this.replyTo,
    required this.onCancelReply,
    required this.onChanged,
    required this.onSend,
    required this.onPickImage,
    required this.onPickFile,
    required this.onStickers,
    required this.enabled,
  });

  final TextEditingController controller;
  final WhaleMessage? replyTo;
  final VoidCallback onCancelReply;
  final ValueChanged<String> onChanged;
  final VoidCallback onSend;
  final VoidCallback onPickImage;
  final VoidCallback onPickFile;
  final VoidCallback onStickers;
  final bool enabled;

  @override
  Widget build(BuildContext context) {
    return Container(
      color: WhaleColors.panel,
      padding: const EdgeInsets.fromLTRB(16, 10, 16, 12),
      child: Column(
        children: [
          if (replyTo != null)
            Container(
              margin: const EdgeInsets.only(bottom: 8),
              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
              decoration: BoxDecoration(
                color: WhaleColors.card,
                borderRadius: BorderRadius.circular(8),
              ),
              child: Row(
                children: [
                  const Text(
                    '引用：',
                    style: TextStyle(fontSize: 11, color: WhaleColors.textMuted),
                  ),
                  Expanded(
                    child: Text(
                      switch (replyTo!.payload) {
                        TextPayload(:final text) => text,
                        _ => '[非文本消息]',
                      },
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: const TextStyle(fontSize: 11),
                    ),
                  ),
                  IconButton(
                    onPressed: onCancelReply,
                    icon: const Icon(Icons.close, size: 14),
                    padding: EdgeInsets.zero,
                    constraints: const BoxConstraints(),
                  ),
                ],
              ),
            ),
          Row(
            crossAxisAlignment: CrossAxisAlignment.end,
            children: [
              IconButton(
                tooltip: '图片',
                onPressed: enabled ? onPickImage : null,
                icon: const Icon(Icons.image_outlined),
              ),
              IconButton(
                tooltip: '文件',
                onPressed: enabled ? onPickFile : null,
                icon: const Icon(Icons.attach_file),
              ),
              IconButton(
                tooltip: '表情包',
                onPressed: enabled ? onStickers : null,
                icon: const Icon(Icons.emoji_emotions_outlined),
              ),
              Expanded(
                child: TextField(
                  controller: controller,
                  enabled: enabled,
                  minLines: 1,
                  maxLines: 5,
                  onChanged: onChanged,
                  onSubmitted: (_) => onSend(),
                  decoration: InputDecoration(
                    hintText: enabled ? '发消息…' : '服务未启动',
                    isDense: true,
                    filled: true,
                    fillColor: WhaleColors.card,
                    border: OutlineInputBorder(
                      borderRadius: BorderRadius.circular(10),
                      borderSide: BorderSide.none,
                    ),
                    contentPadding: const EdgeInsets.symmetric(
                      horizontal: 12,
                      vertical: 12,
                    ),
                  ),
                ),
              ),
              const SizedBox(width: 8),
              FilledButton(
                onPressed: enabled ? onSend : null,
                child: const Text('发送'),
              ),
            ],
          ),
        ],
      ),
    );
  }
}
