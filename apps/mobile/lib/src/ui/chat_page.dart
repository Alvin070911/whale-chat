import 'dart:async';
import 'dart:io';

import 'package:file_picker/file_picker.dart';
import 'package:file_saver/file_saver.dart';
import 'package:flutter/services.dart';
import 'package:image_picker/image_picker.dart';
import 'package:intl/intl.dart';
import 'package:material_ui/material_ui.dart';
import 'package:path/path.dart' as p;
import 'package:path_provider/path_provider.dart';
import 'package:record/record.dart';
import 'package:video_player/video_player.dart';
import 'package:whale_protocol/whale_protocol.dart';

import '../call/call_controller.dart';
import '../client/whale_client.dart';
import '../theme/bubble_theme.dart';
import '../theme.dart';
import 'call_overlay.dart';
import 'media_viewer.dart';

const List<String> kStickers = [
  '🐋', '🐳', '🐟', '🦑', '😀', '😄', '😂', '🥹',
  '😊', '😍', '😘', '😜', '🤔', '😎', '😭', '😡',
  '👍', '👏', '🙏', '❤️', '🎉', '🔥', '💯', '🌊',
];

enum PendingKind { image, video, file, voice }

class PendingFile {
  const PendingFile({
    required this.path,
    required this.name,
    required this.size,
    required this.kind,
    this.durationMs = 0,
  });

  final String path;
  final String name;
  final int size;
  final PendingKind kind;
  final int durationMs;

  static PendingKind kindOf(String path) {
    final ext = p.extension(path).toLowerCase();
    if (const ['.jpg', '.jpeg', '.png', '.gif', '.webp', '.heic'].contains(ext)) {
      return PendingKind.image;
    }
    if (const ['.mp4', '.mov', '.m4v', '.webm', '.3gp'].contains(ext)) {
      return PendingKind.video;
    }
    return PendingKind.file;
  }
}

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
  late final CallController _call = CallController(widget.client);
  final AudioRecorder _recorder = AudioRecorder();
  bool _recording = false;
  DateTime? _recordStart;
  bool _callRouteOpen = false;
  final List<PendingFile> _pending = [];
  WhaleMessage? _replyTo;
  bool _searching = false;
  String _query = '';
  int _lastCount = 0;
  bool _sending = false;
  Timer? _typingTimer;
  Timer? _readTimer;

  WhaleClient get client => widget.client;

  @override
  void initState() {
    super.initState();
    client.addListener(_onChanged);
    _call.addListener(_onCallChanged);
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
    _call.removeListener(_onCallChanged);
    _call.dispose();
    _recorder.dispose();
    super.dispose();
  }

  void _onCallChanged() {
    if (!mounted) return;
    if (_call.inCall && !_callRouteOpen) {
      _callRouteOpen = true;
      Navigator.of(context, rootNavigator: true)
          .push(PageRouteBuilder<void>(
            opaque: false,
            pageBuilder: (context, animation, secondary) =>
                CallOverlay(call: _call),
          ))
          .whenComplete(() => _callRouteOpen = false);
    } else if (!_call.inCall && _callRouteOpen) {
      _callRouteOpen = false;
      Navigator.of(context, rootNavigator: true).maybePop();
    }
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

  void _toast(String text) {
    if (!mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(text)));
  }

  // ---------------- 附件先攒着 ----------------

  Future<void> _addPending(String path) async {
    final name = p.basename(path);
    final size = await _sizeOf(path);
    setState(() => _pending.add(PendingFile(
          path: path,
          name: name,
          size: size,
          kind: PendingFile.kindOf(path),
        )));
  }

  Future<int> _sizeOf(String path) async {
    try {
      final bytes = await File(path).length();
      return bytes;
    } catch (_) {
      return 0;
    }
  }

  Future<void> _pickImage() async {
    final picked = await _picker.pickImage(source: ImageSource.gallery, imageQuality: 88);
    if (picked != null) await _addPending(picked.path);
  }

  Future<void> _takePhoto() async {
    final picked = await _picker.pickImage(source: ImageSource.camera, imageQuality: 88);
    if (picked != null) await _addPending(picked.path);
  }

  Future<void> _pickVideo() async {
    final picked = await _picker.pickVideo(source: ImageSource.gallery);
    if (picked != null) await _addPending(picked.path);
  }

  Future<void> _pickFile() async {
    final files = await FilePicker.pickFiles();
    for (final file in files) {
      final path = file.path;
      if (path != null) await _addPending(path);
    }
  }

  Future<void> _toggleRecording() async {
    if (_recording) {
      await _stopRecording();
      return;
    }
    try {
      if (!await _recorder.hasPermission()) {
        _toast('没有麦克风权限');
        return;
      }
      final dir = await getTemporaryDirectory();
      final path = p.join(
        dir.path,
        'voice_${DateTime.now().millisecondsSinceEpoch}.m4a',
      );
      await _recorder.start(
        const RecordConfig(
          encoder: AudioEncoder.aacLc,
          bitRate: 64000,
          sampleRate: 44100,
          numChannels: 1,
        ),
        path: path,
      );
      setState(() {
        _recording = true;
        _recordStart = DateTime.now();
      });
    } catch (error) {
      _toast('录音失败：$error');
    }
  }

  Future<void> _stopRecording() async {
    if (!_recording) return;
    final started = _recordStart;
    final path = await _recorder.stop();
    final elapsed = started == null
        ? 0
        : DateTime.now().difference(started).inMilliseconds;
    setState(() {
      _recording = false;
      _recordStart = null;
    });
    if (path == null || elapsed < 600) {
      _toast('录音太短了');
      return;
    }
    final size = await _sizeOf(path);
    setState(() => _pending.add(PendingFile(
          path: path,
          name: '语音 ${(elapsed / 1000).toStringAsFixed(0)} 秒',
          size: size,
          kind: PendingKind.voice,
          durationMs: elapsed,
        )));
  }

  Future<void> _send() async {
    if (_sending) return;
    final text = _input.text.trim();
    if (text.isEmpty && _pending.isEmpty) return;

    final pending = List<PendingFile>.of(_pending);
    final replyTo = _replyTo;
    setState(() {
      _sending = true;
      _pending.clear();
      _replyTo = null;
    });
    _input.clear();
    client.sendTyping(false);

    try {
      for (final item in pending) {
        switch (item.kind) {
          case PendingKind.image:
            await client.sendImageFile(item.path);
          case PendingKind.video:
            await client.sendVideoFile(item.path);
          case PendingKind.file:
            await client.sendAnyFile(item.path);
          case PendingKind.voice:
            await client.sendVoiceFile(item.path, item.durationMs);
        }
      }
      if (text.isNotEmpty) {
        await client.sendText(text, replyTo: replyTo?.id);
      }
    } catch (error) {
      _toast('发送失败：$error');
    } finally {
      if (mounted) setState(() => _sending = false);
    }
  }

  // ---------------- 下载 ----------------

  Future<void> _download(String mediaId, String name) async {
    try {
      final bytes = await client.fetchMedia(mediaId);
      final ext = p.extension(name).replaceFirst('.', '');
      await FileSaver.instance.saveFile(
        name: p.basenameWithoutExtension(name),
        bytes: bytes,
        fileExtension: ext.isEmpty ? 'bin' : ext,
      );
      _toast('已保存到下载目录');
    } catch (error) {
      _toast('保存失败：$error');
    }
  }

  // ---------------- 菜单 ----------------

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
              leading: const Icon(Icons.movie_outlined),
              title: const Text('视频'),
              onTap: () {
                Navigator.of(sheetContext).pop();
                _pickVideo();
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
      return client
          .search(_query)
          .where((m) => m.chatId == client.activeChatId)
          .toList(growable: false)
          .reversed
          .toList(growable: false);
    }
    return client.messagesOf(client.activeChatId).reversed.toList(growable: false);
  }

  ConversationInfo? get _activeConversation {
    for (final conversation in client.conversations) {
      if (conversation.id == client.activeChatId) return conversation;
    }
    return null;
  }

  @override
  Widget build(BuildContext context) {
    final status = client.connected
        ? (client.hostTyping ? '对方正在输入…' : '在线')
        : '离线，连上后会补发';
    return Scaffold(
      drawer: _ConversationDrawer(client: client),
      appBar: AppBar(
        title: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(_activeConversation?.title ?? client.hostName),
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
            tooltip: '语音通话',
            onPressed: () => _call.startCall(withVideo: false),
            icon: const Icon(Icons.call_outlined),
          ),
          IconButton(
            tooltip: '视频通话',
            onPressed: () => _call.startCall(withVideo: true),
            icon: const Icon(Icons.videocam_outlined),
          ),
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
      backgroundColor: client.theme.background,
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
                      onDownload: _download,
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
            if (_pending.isNotEmpty)
              SizedBox(
                height: 64,
                child: ListView.builder(
                  scrollDirection: Axis.horizontal,
                  itemCount: _pending.length,
                  itemBuilder: (context, index) {
                    final item = _pending[index];
                    return Container(
                      margin: const EdgeInsets.only(right: 8, bottom: 6),
                      padding: const EdgeInsets.only(left: 10, right: 2),
                      decoration: BoxDecoration(
                        color: WhaleColors.card,
                        borderRadius: BorderRadius.circular(10),
                      ),
                      child: Row(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Icon(
                            switch (item.kind) {
                              PendingKind.image => Icons.image_outlined,
                              PendingKind.video => Icons.movie_outlined,
                              PendingKind.file => Icons.insert_drive_file_outlined,
                              PendingKind.voice => Icons.mic_none,
                            },
                            size: 16,
                            color: WhaleColors.accent,
                          ),
                          const SizedBox(width: 6),
                          ConstrainedBox(
                            constraints: const BoxConstraints(maxWidth: 140),
                            child: Column(
                              mainAxisAlignment: MainAxisAlignment.center,
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(item.name,
                                    maxLines: 1,
                                    overflow: TextOverflow.ellipsis,
                                    style: const TextStyle(fontSize: 11)),
                                Text(_bytes(item.size),
                                    style: const TextStyle(
                                        fontSize: 10, color: WhaleColors.textMuted)),
                              ],
                            ),
                          ),
                          IconButton(
                            onPressed: () => setState(() => _pending.removeAt(index)),
                            icon: const Icon(Icons.close, size: 14),
                            padding: EdgeInsets.zero,
                            constraints: const BoxConstraints(minWidth: 30),
                          ),
                        ],
                      ),
                    );
                  },
                ),
              ),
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
                    const Text('引用：',
                        style: TextStyle(fontSize: 11, color: WhaleColors.textMuted)),
                    Expanded(
                      child: Text(
                        switch (_replyTo!.payload) {
                          TextPayload(:final text) => text,
                          ImagePayload() => '[图片]',
                          VideoPayload() => '[视频]',
                          FilePayload(:final name) => '[文件] $name',
                          _ => '[消息]',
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
                IconButton(
                  tooltip: _recording ? '结束录音' : '录语音',
                  onPressed: _toggleRecording,
                  icon: Icon(
                    _recording ? Icons.stop_circle_outlined : Icons.mic_none,
                    color: _recording ? Colors.redAccent : null,
                  ),
                ),
                Expanded(
                  child: TextField(
                    controller: _input,
                    minLines: 1,
                    maxLines: 4,
                    keyboardType: TextInputType.multiline,
                    onChanged: _onInputChanged,
                    decoration: InputDecoration(
                      hintText: client.connected ? '发消息…' : '未连接',
                      isDense: true,
                      filled: true,
                      fillColor: WhaleColors.card,
                      border: OutlineInputBorder(
                        borderRadius: BorderRadius.circular(20),
                        borderSide: BorderSide.none,
                      ),
                      contentPadding: const EdgeInsets.symmetric(
                          horizontal: 14, vertical: 12),
                    ),
                  ),
                ),
                IconButton.filled(
                  onPressed: _sending ? null : _send,
                  icon: _sending
                      ? const SizedBox(
                          width: 16,
                          height: 16,
                          child: CircularProgressIndicator(strokeWidth: 2),
                        )
                      : const Icon(Icons.send, size: 18),
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }

  static String _bytes(int size) {
    if (size < 1024) return '$size B';
    if (size < 1024 * 1024) return '${(size / 1024).toStringAsFixed(1)} KB';
    return '${(size / 1024 / 1024).toStringAsFixed(1)} MB';
  }
}

class _MessageBubble extends StatelessWidget {
  const _MessageBubble({
    required this.client,
    required this.message,
    required this.onReply,
    required this.onDelete,
    required this.onDownload,
  });

  final WhaleClient client;
  final WhaleMessage message;
  final VoidCallback onReply;
  final VoidCallback onDelete;
  final Future<void> Function(String mediaId, String name) onDownload;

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
                  color: _mine
                      ? client.theme.selfBubble
                      : client.theme.peerBubble,
                  borderRadius: BorderRadius.circular(client.theme.radius),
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
    final color =
        _mine ? client.theme.selfText : client.theme.peerText;
    return switch (payload) {
      TextPayload(:final text) => Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            if (message.reasoning != null && message.reasoning!.isNotEmpty)
              _ThinkingBlock(reasoning: message.reasoning!, mine: _mine),
            Text(
              text,
              style: TextStyle(
                color: color,
                fontSize: client.theme.fontSize,
                height: client.theme.lineHeight,
              ),
            ),
          ],
        ),
      StickerPayload(:final stickerId) => Text(
          stickerId,
          style: const TextStyle(fontSize: 40),
        ),
      ImagePayload(:final mediaId, :final caption) => Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            GestureDetector(
              onTap: () => _openImage(context, mediaId),
              child: ClipRRect(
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
                          child: Center(
                              child: CircularProgressIndicator(strokeWidth: 2)),
                        ),
                  errorBuilder: (context, error, stack) => const SizedBox(
                    width: 160,
                    height: 60,
                    child: Center(
                        child: Text('图片加载失败',
                            style: TextStyle(fontSize: 12))),
                  ),
                ),
              ),
            ),
            if (caption != null && caption.isNotEmpty)
              Padding(
                padding: const EdgeInsets.fromLTRB(6, 6, 6, 2),
                child: Text(caption, style: TextStyle(color: color, fontSize: 13)),
              ),
          ],
        ),
      VideoPayload(:final mediaId, :final durationMs) => GestureDetector(
          onTap: () => _openVideo(context, mediaId),
          child: Container(
            width: 220,
            height: 140,
            decoration: BoxDecoration(
              color: Colors.black45,
              borderRadius: BorderRadius.circular(8),
            ),
            child: Stack(
              alignment: Alignment.center,
              children: [
                const Icon(Icons.movie_outlined, size: 40, color: Colors.white24),
                const Icon(Icons.play_circle_fill, size: 44, color: Colors.white70),
                Positioned(
                  right: 8,
                  bottom: 8,
                  child: Text(
                    durationMs <= 0 ? '视频' : _duration(durationMs),
                    style: const TextStyle(fontSize: 11, color: Colors.white70),
                  ),
                ),
              ],
            ),
          ),
        ),
      FilePayload file => _fileOrMedia(context, file, color),
      VoicePayload(:final mediaId, :final durationMs) => _VoiceBubble(
          client: client,
          mediaId: mediaId,
          durationMs: durationMs,
          mine: _mine,
        ),
      CallPayload() => Padding(
          padding: const EdgeInsets.all(8),
          child: Text('通话消息', style: TextStyle(color: color)),
        ),
      SystemPayload(:final text) => Text(text, style: TextStyle(color: color)),
    };
  }

  /// 「文件」如果其实是图片/视频，就按媒体显示。
  Widget _fileOrMedia(BuildContext context, FilePayload payload, Color color) {
    final mime = payload.mimeType.toLowerCase();
    final ext = p.extension(payload.name).toLowerCase();
    final imageExts = const ['.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp'];
    final videoExts = const ['.mp4', '.mov', '.m4v', '.webm', '.mkv', '.avi'];
    if (mime.startsWith('image/') || imageExts.contains(ext)) {
      return GestureDetector(
        onTap: () => _openImage(context, payload.mediaId),
        child: ClipRRect(
          borderRadius: BorderRadius.circular(8),
          child: Image.network(
            client.mediaUrl(payload.mediaId),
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
              child: Center(
                child: Text('图片加载失败', style: TextStyle(fontSize: 12)),
              ),
            ),
          ),
        ),
      );
    }
    if (mime.startsWith('video/') || videoExts.contains(ext)) {
      return GestureDetector(
        onTap: () => _openVideo(context, payload.mediaId),
        child: Container(
          width: 220,
          height: 140,
          decoration: BoxDecoration(
            color: Colors.black45,
            borderRadius: BorderRadius.circular(8),
          ),
          child: const Stack(
            alignment: Alignment.center,
            children: [
              Icon(Icons.movie_outlined, size: 40, color: Colors.white24),
              Icon(Icons.play_circle_fill, size: 44, color: Colors.white70),
            ],
          ),
        ),
      );
    }
    return Padding(
      padding: const EdgeInsets.all(6),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Icon(Icons.insert_drive_file_outlined, color: color),
          const SizedBox(width: 8),
          ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 150),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(payload.name,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: TextStyle(color: color, fontSize: 13)),
                Text(
                  _bytes(payload.size),
                  style: TextStyle(
                    fontSize: 11,
                    color: _mine ? Colors.white70 : WhaleColors.textMuted,
                  ),
                ),
              ],
            ),
          ),
          IconButton(
            onPressed: () => onDownload(payload.mediaId, payload.name),
            icon: Icon(Icons.download_outlined,
                size: 18, color: _mine ? Colors.white : WhaleColors.accent),
          ),
        ],
      ),
    );
  }

  void _openImage(BuildContext context, String mediaId) {
    Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (_) => MobileImageViewerPage(
          url: client.mediaUrl(mediaId),
          headers: client.mediaHeaders,
          title: '图片',
          onSave: () => onDownload(mediaId, 'image.jpg'),
        ),
      ),
    );
  }

  void _openVideo(BuildContext context, String mediaId) {
    Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (_) => MobileVideoViewerPage(
          url: client.mediaUrl(mediaId),
          headers: client.mediaHeaders,
          title: '视频',
          onSave: () => onDownload(mediaId, 'video.mp4'),
        ),
      ),
    );
  }

  Future<void> _showActions(BuildContext context) async {
    final isMedia = message.payload is ImagePayload ||
        message.payload is VideoPayload ||
        message.payload is FilePayload;
    final action = await showModalBottomSheet<String>(
      context: context,
      backgroundColor: WhaleColors.panel,
      builder: (sheetContext) => SafeArea(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            if (message.payload is TextPayload)
              ListTile(
                leading: const Icon(Icons.copy, size: 20),
                title: const Text('复制'),
                onTap: () => Navigator.of(sheetContext).pop('copy'),
              ),
            ListTile(
              leading: const Icon(Icons.reply, size: 20),
              title: const Text('引用'),
              onTap: () => Navigator.of(sheetContext).pop('reply'),
            ),
            if (isMedia)
              ListTile(
                leading: const Icon(Icons.download_outlined, size: 20),
                title: const Text('下载'),
                onTap: () => Navigator.of(sheetContext).pop('download'),
              ),
            ListTile(
              leading: const Icon(Icons.delete_outline, size: 20),
              title: const Text('删除'),
              onTap: () => Navigator.of(sheetContext).pop('delete'),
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
    } else if (action == 'download') {
      switch (message.payload) {
        case ImagePayload(:final mediaId):
          await onDownload(mediaId, 'image.jpg');
        case VideoPayload(:final mediaId):
          await onDownload(mediaId, 'video.mp4');
        case FilePayload(:final mediaId, :final name):
          await onDownload(mediaId, name);
        default:
          break;
      }
    }
  }

  static String _bytes(int size) {
    if (size < 1024) return '$size B';
    if (size < 1024 * 1024) return '${(size / 1024).toStringAsFixed(1)} KB';
    return '${(size / 1024 / 1024).toStringAsFixed(1)} MB';
  }

  static String _duration(int ms) {
    final total = (ms / 1000).round();
    final minutes = (total ~/ 60).toString().padLeft(2, '0');
    final seconds = (total % 60).toString().padLeft(2, '0');
    return '$minutes:$seconds';
  }
}

/// 语音条：下载到临时文件后用 video_player 播放（音频轨也能放）。
class _VoiceBubble extends StatefulWidget {
  const _VoiceBubble({
    required this.client,
    required this.mediaId,
    required this.durationMs,
    required this.mine,
  });

  final WhaleClient client;
  final String mediaId;
  final int durationMs;
  final bool mine;

  @override
  State<_VoiceBubble> createState() => _VoiceBubbleState();
}

class _VoiceBubbleState extends State<_VoiceBubble> {
  VideoPlayerController? _controller;
  bool _loading = false;

  @override
  void dispose() {
    _controller?.dispose();
    super.dispose();
  }

  Future<void> _toggle() async {
    if (_loading) return;
    final controller = _controller;
    if (controller != null && controller.value.isPlaying) {
      await controller.pause();
      setState(() {});
      return;
    }
    setState(() => _loading = true);
    try {
      var active = controller;
      if (active == null) {
        final path = await widget.client.cacheMedia(
          widget.mediaId,
          fileName: 'voice_${widget.mediaId}.m4a',
        );
        active = VideoPlayerController.file(File(path));
        await active.initialize();
        active.addListener(() {
          if (mounted) setState(() {});
        });
        _controller = active;
      }
      await active.play();
    } catch (_) {
      // 播放失败就静默
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final color = widget.mine ? Colors.white : WhaleColors.textPrimary;
    final controller = _controller;
    final playing = controller?.value.isPlaying ?? false;
    final total = widget.durationMs > 0
        ? widget.durationMs
        : (controller?.value.duration.inMilliseconds ?? 1000);
    final position = controller?.value.position.inMilliseconds ?? 0;
    final progress = total <= 0 ? 0.0 : (position / total).clamp(0.0, 1.0);
    return Padding(
      padding: const EdgeInsets.all(6),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          IconButton(
            onPressed: _loading ? null : _toggle,
            icon: _loading
                ? SizedBox(
                    width: 22,
                    height: 22,
                    child: CircularProgressIndicator(strokeWidth: 2, color: color),
                  )
                : Icon(
                    playing ? Icons.pause_circle_filled : Icons.play_circle_filled,
                    color: color,
                    size: 30,
                  ),
          ),
          const SizedBox(width: 4),
          SizedBox(
            width: 110,
            child: ClipRRect(
              borderRadius: BorderRadius.circular(4),
              child: LinearProgressIndicator(
                value: progress,
                minHeight: 4,
                backgroundColor: Colors.white24,
                valueColor: AlwaysStoppedAnimation<Color>(
                  widget.mine ? Colors.white : WhaleColors.accent,
                ),
              ),
            ),
          ),
          const SizedBox(width: 8),
          Text(
            _fmt(widget.durationMs),
            style: TextStyle(fontSize: 11, color: color),
          ),
        ],
      ),
    );
  }

  static String _fmt(int ms) {
    final total = (ms / 1000).round();
    final minutes = (total ~/ 60).toString().padLeft(2, '0');
    final seconds = (total % 60).toString().padLeft(2, '0');
    return '$minutes:$seconds';
  }
}

/// 会话抽屉：普通聊天 + 各个 AI 角色。
class _ConversationDrawer extends StatelessWidget {
  const _ConversationDrawer({required this.client});

  final WhaleClient client;

  @override
  Widget build(BuildContext context) {
    final conversations = List<ConversationInfo>.of(client.conversations);
    conversations.sort((a, b) {
      if (a.kind != b.kind) return a.kind == ConversationKind.chat ? -1 : 1;
      return b.updatedAt.compareTo(a.updatedAt);
    });
    return Drawer(
      backgroundColor: WhaleColors.panel,
      child: SafeArea(
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 16, 16, 10),
              child: Row(
                children: const [
                  Text('🐋', style: TextStyle(fontSize: 20)),
                  SizedBox(width: 8),
                  Text(
                    '鲸聊',
                    style: TextStyle(fontSize: 16, fontWeight: FontWeight.w700),
                  ),
                ],
              ),
            ),
            const Divider(height: 1),
            Expanded(
              child: ListView(
                children: [
                  for (final conversation in conversations)
                    ListTile(
                      selected: conversation.id == client.activeChatId,
                      selectedTileColor: WhaleColors.card,
                      leading: Text(
                        conversation.kind == ConversationKind.ai ? '🤖' : '📱',
                        style: const TextStyle(fontSize: 18),
                      ),
                      title: Text(conversation.title),
                      subtitle: conversation.kind == ConversationKind.ai
                          ? Text(
                              conversation.role.isEmpty ? 'AI 会话' : conversation.role,
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                            )
                          : null,
                      onTap: () {
                        client.activeChatId = conversation.id;
                        Navigator.of(context).pop();
                      },
                    ),
                ],
              ),
            ),
            const Divider(height: 1),
            ListTile(
              leading: const Icon(Icons.palette_outlined),
              title: const Text('导入主题包'),
              subtitle: Text(client.theme.name,
                  style: const TextStyle(fontSize: 11)),
              onTap: () async {
                final files = await FilePicker.pickFiles(
                  type: FileType.custom,
                  allowedExtensions: const ['json'],
                );
                final path = files.isEmpty ? null : files.first.path;
                if (path == null) return;
                try {
                  final raw = await File(path).readAsString();
                  await client.applyTheme(BubbleTheme.decode(raw));
                  if (context.mounted) {
                    Navigator.of(context).pop();
                  }
                } catch (error) {
                  if (context.mounted) {
                    ScaffoldMessenger.of(context).showSnackBar(
                      SnackBar(content: Text('导入失败：$error')),
                    );
                  }
                }
              },
            ),
            ListTile(
              leading: const Icon(Icons.link_off),
              title: const Text('解除配对'),
              onTap: () async {
                Navigator.of(context).pop();
                await client.unpair();
              },
            ),
          ],
        ),
      ),
    );
  }
}

/// AI 思考过程：默认收起，点箭头展开。
class _ThinkingBlock extends StatefulWidget {
  const _ThinkingBlock({required this.reasoning, required this.mine});

  final String reasoning;
  final bool mine;

  @override
  State<_ThinkingBlock> createState() => _ThinkingBlockState();
}

class _ThinkingBlockState extends State<_ThinkingBlock> {
  bool _expanded = false;

  @override
  Widget build(BuildContext context) {
    final color = widget.mine ? Colors.white70 : WhaleColors.textMuted;
    return Container(
      margin: const EdgeInsets.only(bottom: 8),
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
      decoration: BoxDecoration(
        color: Colors.black.withValues(alpha: 0.18),
        borderRadius: BorderRadius.circular(8),
        border: Border.all(color: Colors.white.withValues(alpha: 0.12)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          InkWell(
            onTap: () => setState(() => _expanded = !_expanded),
            child: Row(
              mainAxisSize: MainAxisSize.min,
              children: [
                const Text('🧠', style: TextStyle(fontSize: 12)),
                const SizedBox(width: 6),
                Text(
                  _expanded ? '收起思考过程' : '思考过程',
                  style: TextStyle(fontSize: 11, color: color),
                ),
                Icon(
                  _expanded ? Icons.keyboard_arrow_up : Icons.keyboard_arrow_down,
                  size: 16,
                  color: color,
                ),
              ],
            ),
          ),
          if (_expanded)
            Padding(
              padding: const EdgeInsets.only(top: 6, bottom: 2),
              child: SelectableText(
                widget.reasoning,
                style: TextStyle(
                  fontSize: 12,
                  height: 1.45,
                  color: color,
                  fontStyle: FontStyle.italic,
                ),
              ),
            ),
        ],
      ),
    );
  }
}
