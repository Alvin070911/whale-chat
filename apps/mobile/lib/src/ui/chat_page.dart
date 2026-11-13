import 'dart:async';

import 'package:file_picker/file_picker.dart';
import 'package:flutter/services.dart';
import 'package:image_picker/image_picker.dart';
import 'package:intl/intl.dart';
import 'package:material_ui/material_ui.dart';
import 'package:whale_protocol/whale_protocol.dart';

import '../client/whale_client.dart';
import '../theme.dart';

const List<String> kStickers = [
  '🐋', '🐳', '🐟', '🦑', '😀', '😄', '😂', '🥹',
  '😊', '😍', '😘', '😜', '🤔', '😎', '😭', '😡',
  '👍', '👏', '🙏', '❤️', '🎉', '🔥', '💯', '🌊',
];

class ChatPage extends StatefulWidget {
  const ChatPage({super.key, required this.client});

  final WhaleClient client;

  @override
  State<ChatPage> createState() => _ChatPageState();
}

class _ChatPageState extends State<ChatPage> {
  final TextEditingController _input = TextEditingController();
  final ScrollController _scroll = ScrollController();
  final ImagePicker _picker = ImagePicker();
  WhaleMessage? _replyTo;
  bool _searching = false;
  String _query = '';
  int _lastCount = 0;
  Timer? _typingTimer;
  Timer? _readTimer;

  WhaleClient get client => widget.client;

  @override
  void initState() {
    super.initState();
    client.addListener(_onChanged);
    _lastCount = client.messages.length;
    _scheduleRead();
  }

  @override
  void dispose() {
    client.removeListener(_onChanged);
    _input.dispose();
    _scroll.dispose();
    _typingTimer?.cancel();
    _readTimer?.cancel();
    super.dispose();
  }

  void _onChanged() {
    if (!mounted) return;
    if (client.messages.length != _lastCount) {
      _lastCount = client.messages.length;
      _scheduleRead();
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (_scroll.hasClients) {
          _scroll.animateTo(
            0,
            duration: const Duration(milliseconds: 180),
            curve: Curves.easeOut,
          );
        }
      });
    }
    setState(() {});
  }

  void _scheduleRead() {
    _readTimer?.cancel();
    _readTimer = Timer(const Duration(milliseconds: 400), () {
      if (mounted) client.markRead();
    });
  }

  void _onInputChanged(String value) {
    client.sendTyping(value.trim().isNotEmpty);
    _typingTimer?.cancel();
    _typingTimer = Timer(const Duration(seconds: 2), () {
      client.sendTyping(false);
    });
  }

  Future<void> _send() async {
    final text = _input.text.trim();
    if (text.isEmpty) return;
    _input.clear();
    client.sendTyping(false);
    await client.sendText(text, replyTo: _replyTo?.id);
    if (mounted) setState(() => _replyTo = null);
  }

  Future<void> _pickImage() async {
    try {
      final picked = await _picker.pickImage(
        source: ImageSource.gallery,
        imageQuality: 88,
      );
      if (picked == null) return;
      await client.sendImageFile(picked.path);
    } catch (error) {
      _toast('发图片失败：$error');
    }
  }

  Future<void> _takePhoto() async {
    try {
      final picked = await _picker.pickImage(
        source: ImageSource.camera,
        imageQuality: 88,
      );
      if (picked == null) return;
      await client.sendImageFile(picked.path);
    } catch (error) {
      _toast('拍照失败：$error');
    }
  }

  Future<void> _pickFile() async {
    try {
      final files = await FilePicker.pickFiles();
      if (files.isEmpty) return;
      final path = files.first.path;
      if (path == null) return;
      await client.sendAnyFile(path);
    } catch (error) {
      _toast('发文件失败：$error');
    }
  }

  void _toast(String text) {
    if (!mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(text)));
  }

  Future<void> _openAttachments() async {
    await showModalBottomSheet<void>(
      context: context,
      backgroundColor: WhaleColors.panel,
      builder: (sheetContext) => SafeArea(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            ListTile(
              leading: const Icon(Icons.photo_library_outlined),
              title: const Text('相册'),
              onTap: () {
                Navigator.of(sheetContext).pop();
                _pickImage();
              },
            ),
            ListTile(
              leading: const Icon(Icons.photo_camera_outlined),
              title: const Text('拍照'),
              onTap: () {
                Navigator.of(sheetContext).pop();
                _takePhoto();
              },
            ),
            ListTile(
              leading: const Icon(Icons.insert_drive_file_outlined),
              title: const Text('文件'),
              onTap: () {
                Navigator.of(sheetContext).pop();
                _pickFile();
              },
            ),
            ListTile(
              leading: const Icon(Icons.emoji_emotions_outlined),
              title: const Text('表情包'),
              onTap: () {
                Navigator.of(sheetContext).pop();
                _openStickers();
              },
            ),
          ],
        ),
      ),
    );
  }

  Future<void> _openStickers() async {
    await showModalBottomSheet<void>(
      context: context,
      backgroundColor: WhaleColors.panel,
      builder: (sheetContext) => SafeArea(
        child: SizedBox(
          height: 260,
          child: GridView.count(
            crossAxisCount: 6,
            padding: const EdgeInsets.all(12),
            children: [
              for (final sticker in kStickers)
                InkWell(
                  onTap: () {
                    Navigator.of(sheetContext).pop();
                    client.sendSticker(sticker);
                  },
                  child: Center(
                    child: Text(sticker, style: const TextStyle(fontSize: 28)),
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
      return client.search(_query).reversed.toList(growable: false);
    }
    return client.messages.reversed.toList(growable: false);
  }

  @override
  Widget build(BuildContext context) {
    final status = client.connected
        ? (client.hostTyping ? '对方正在输入…' : '在线')
        : '离线，连上后会补发';
    return Scaffold(
      appBar: AppBar(
        title: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(client.hostName),
            Text(
              status,
              style: TextStyle(
                fontSize: 11,
                color: client.hostTyping ? WhaleColors.accent : WhaleColors.textMuted,
              ),
            ),
          ],
        ),
        actions: [
          IconButton(
            onPressed: () => setState(() {
              _searching = !_searching;
              _query = '';
            }),
            icon: Icon(_searching ? Icons.close : Icons.search),
          ),
          PopupMenuButton<String>(
            onSelected: (value) async {
              if (value == 'unpair') {
                await client.unpair();
              } else if (value == 'reconnect') {
                await client.disconnect();
                unawaited(client.connect());
              }
            },
            itemBuilder: (context) => const [
              PopupMenuItem(value: 'reconnect', child: Text('重新连接')),
              PopupMenuItem(value: 'unpair', child: Text('解除配对')),
            ],
          ),
        ],
      ),
      body: Column(
        children: [
          if (_searching)
            Padding(
              padding: const EdgeInsets.fromLTRB(12, 8, 12, 4),
              child: TextField(
                autofocus: true,
                onChanged: (value) => setState(() => _query = value),
                decoration: const InputDecoration(
                  isDense: true,
                  hintText: '搜索聊天记录',
                  prefixIcon: Icon(Icons.search, size: 18),
                  border: OutlineInputBorder(),
                ),
              ),
            ),
          Expanded(
            child: _visible.isEmpty
                ? const Center(
                    child: Text(
                      '还没有消息\n和电脑说点什么吧',
                      textAlign: TextAlign.center,
                      style: TextStyle(color: WhaleColors.textMuted, height: 1.6),
                    ),
                  )
                : ListView.builder(
                    controller: _scroll,
                    reverse: true,
                    padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 12),
                    itemCount: _visible.length,
                    itemBuilder: (context, index) => _MessageBubble(
                      client: client,
                      message: _visible[index],
                      onReply: () => setState(() => _replyTo = _visible[index]),
                      onDelete: () => client.deleteMessage(_visible[index].id),
                    ),
                  ),
          ),
          const Divider(height: 1),
          _buildComposer(),
        ],
      ),
    );
  }

  Widget _buildComposer() {
    return SafeArea(
      top: false,
      child: Container(
        color: WhaleColors.panel,
        padding: const EdgeInsets.fromLTRB(8, 8, 8, 8),
        child: Column(
          children: [
            if (_replyTo != null)
              Container(
                margin: const EdgeInsets.only(bottom: 8),
                padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                decoration: BoxDecoration(
                  color: WhaleColors.card,
                  borderRadius: BorderRadius.circular(8),
                ),
                child: Row(
                  children: [
                    const Text('引用：', style: TextStyle(fontSize: 11, color: WhaleColors.textMuted)),
                    Expanded(
                      child: Text(
                        switch (_replyTo!.payload) {
                          TextPayload(:final text) => text,
                          _ => '[非文本消息]',
                        },
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: const TextStyle(fontSize: 11),
                      ),
                    ),
                    IconButton(
                      onPressed: () => setState(() => _replyTo = null),
                      icon: const Icon(Icons.close, size: 16),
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
                  onPressed: _openAttachments,
                  icon: const Icon(Icons.add_circle_outline),
                ),
                Expanded(
                  child: TextField(
                    controller: _input,
                    minLines: 1,
                    maxLines: 4,
                    textInputAction: TextInputAction.send,
                    onChanged: _onInputChanged,
                    onSubmitted: (_) => _send(),
                    decoration: InputDecoration(
                      hintText: client.connected ? '发消息…' : '未连接',
                      isDense: true,
                      filled: true,
                      fillColor: WhaleColors.card,
                      border: OutlineInputBorder(
                        borderRadius: BorderRadius.circular(20),
                        borderSide: BorderSide.none,
                      ),
                      contentPadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
                    ),
                  ),
                ),
                const SizedBox(width: 6),
                IconButton.filled(
                  onPressed: _send,
                  icon: const Icon(Icons.send, size: 18),
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }
}

class _MessageBubble extends StatelessWidget {
  const _MessageBubble({
    required this.client,
    required this.message,
    required this.onReply,
    required this.onDelete,
  });

  final WhaleClient client;
  final WhaleMessage message;
  final VoidCallback onReply;
  final VoidCallback onDelete;

  bool get _mine => message.sender == MessageSenders.mobile;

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
      padding: const EdgeInsets.symmetric(vertical: 4),
      child: Row(
        mainAxisAlignment: _mine ? MainAxisAlignment.end : MainAxisAlignment.start,
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          if (!_mine) ...[
            const CircleAvatar(
              radius: 15,
              backgroundColor: WhaleColors.card,
              child: Text('🐋', style: TextStyle(fontSize: 13)),
            ),
            const SizedBox(width: 8),
          ],
          Flexible(
            child: GestureDetector(
              onLongPress: () => _showActions(context),
              child: Container(
                constraints: BoxConstraints(
                  maxWidth: MediaQuery.sizeOf(context).width * 0.72,
                ),
                padding: EdgeInsets.all(payload is TextPayload ? 10 : 4),
                decoration: BoxDecoration(
                  color: _mine ? WhaleColors.primary : WhaleColors.card,
                  borderRadius: BorderRadius.circular(12),
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    if (message.replyTo != null)
                      Padding(
                        padding: const EdgeInsets.only(bottom: 6),
                        child: Text(
                          '引用了一条消息',
                          style: TextStyle(
                            fontSize: 10,
                            color: _mine ? Colors.white70 : WhaleColors.textMuted,
                          ),
                        ),
                      ),
                    _content(context),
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
                            color: _mine ? Colors.white70 : WhaleColors.textMuted,
                          ),
                        ),
                        if (_mine) ...[
                          const SizedBox(width: 4),
                          Icon(
                            switch (message.status) {
                              MessageStatus.read => Icons.done_all,
                              MessageStatus.sent || MessageStatus.delivered => Icons.done,
                              _ => Icons.schedule,
                            },
                            size: 12,
                            color: Colors.white70,
                          ),
                        ],
                      ],
                    ),
                  ],
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }

  Widget _content(BuildContext context) {
    final payload = message.payload;
    final color = _mine ? Colors.white : WhaleColors.textPrimary;
    return switch (payload) {
      TextPayload(:final text) => Text(
          text,
          style: TextStyle(color: color, fontSize: 15, height: 1.4),
        ),
      StickerPayload(:final stickerId) => Text(
          stickerId,
          style: const TextStyle(fontSize: 40),
        ),
      ImagePayload(:final mediaId) => ClipRRect(
          borderRadius: BorderRadius.circular(8),
          child: Image.network(
            client.mediaUrl(mediaId),
            headers: client.mediaHeaders,
            width: 220,
            fit: BoxFit.cover,
            loadingBuilder: (context, child, progress) => progress == null
                ? child
                : const SizedBox(
                    width: 220,
                    height: 120,
                    child: Center(child: CircularProgressIndicator(strokeWidth: 2)),
                  ),
            errorBuilder: (context, error, stack) => const SizedBox(
              width: 160,
              height: 60,
              child: Center(child: Text('图片加载失败', style: TextStyle(fontSize: 12))),
            ),
          ),
        ),
      FilePayload(:final name, :final size) => Padding(
          padding: const EdgeInsets.all(8),
          child: Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              Icon(Icons.insert_drive_file_outlined, color: color),
              const SizedBox(width: 8),
              Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(name, style: TextStyle(color: color, fontSize: 13)),
                  Text(
                    _bytes(size),
                    style: TextStyle(
                      fontSize: 11,
                      color: _mine ? Colors.white70 : WhaleColors.textMuted,
                    ),
                  ),
                ],
              ),
            ],
          ),
        ),
      SystemPayload(:final text) => Text(text, style: TextStyle(color: color)),
      _ => Text('这条消息需要更新的版本', style: TextStyle(color: color, fontSize: 12)),
    };
  }

  Future<void> _showActions(BuildContext context) async {
    final action = await showModalBottomSheet<String>(
      context: context,
      backgroundColor: WhaleColors.panel,
      builder: (context) => SafeArea(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            if (message.payload is TextPayload)
              ListTile(
                leading: const Icon(Icons.copy, size: 20),
                title: const Text('复制'),
                onTap: () => Navigator.of(context).pop('copy'),
              ),
            ListTile(
              leading: const Icon(Icons.reply, size: 20),
              title: const Text('引用'),
              onTap: () => Navigator.of(context).pop('reply'),
            ),
            ListTile(
              leading: const Icon(Icons.delete_outline, size: 20),
              title: const Text('删除'),
              onTap: () => Navigator.of(context).pop('delete'),
            ),
          ],
        ),
      ),
    );
    if (action == 'copy' && message.payload is TextPayload) {
      await Clipboard.setData(
        ClipboardData(text: (message.payload as TextPayload).text),
      );
    } else if (action == 'reply') {
      onReply();
    } else if (action == 'delete') {
      onDelete();
    }
  }

  static String _bytes(int size) {
    if (size < 1024) return '$size B';
    if (size < 1024 * 1024) return '${(size / 1024).toStringAsFixed(1)} KB';
    return '${(size / 1024 / 1024).toStringAsFixed(1)} MB';
  }
}
