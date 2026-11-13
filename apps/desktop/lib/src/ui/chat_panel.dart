import 'dart:async';
import 'dart:io';

import 'package:audioplayers/audioplayers.dart';
import 'package:desktop_drop/desktop_drop.dart';
import 'package:file_picker/file_picker.dart';
import 'package:flutter/services.dart';
import 'package:intl/intl.dart';
import 'package:material_ui/material_ui.dart';
import 'package:path/path.dart' as p;
import 'package:record/record.dart';
import 'package:whale_protocol/whale_protocol.dart';

import '../call/call_controller.dart';
import '../host/host_service.dart';
import '../theme.dart';
import 'media_viewer.dart';
import 'pairing_dialog.dart';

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
    if (const ['.jpg', '.jpeg', '.png', '.gif', '.webp', '.bmp', '.heic']
        .contains(ext)) {
      return PendingKind.image;
    }
    if (const ['.mp4', '.mov', '.m4v', '.webm', '.mkv', '.avi'].contains(ext)) {
      return PendingKind.video;
    }
    return PendingKind.file;
  }
}

class ChatPanel extends StatefulWidget {
  const ChatPanel({super.key, required this.host, required this.call});

  final HostService host;
  final CallController call;

  @override
  State<ChatPanel> createState() => _ChatPanelState();
}

class _ChatPanelState extends State<ChatPanel> {
  final TextEditingController _input = TextEditingController();
  final ScrollController _scroll = ScrollController();
  final List<PendingFile> _pending = [];
  WhaleMessage? _replyTo;
  bool _searching = false;
  String _query = '';
  int _lastCount = 0;
  bool _dragging = false;
  bool _sending = false;
  bool _recording = false;
  DateTime? _recordStart;
  Timer? _typingTimer;
  Timer? _recordTicker;
  final AudioRecorder _recorder = AudioRecorder();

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
    _recordTicker?.cancel();
    _recorder.dispose();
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

  // ---------------- 附件先攒着 ----------------

  Future<void> _addPaths(Iterable<String> paths) async {
    final added = <PendingFile>[];
    for (final path in paths) {
      final file = File(path);
      if (!file.existsSync()) continue;
      final size = await file.length();
      added.add(PendingFile(
        path: path,
        name: p.basename(path),
        size: size,
        kind: PendingFile.kindOf(path),
      ));
    }
    if (added.isEmpty) return;
    setState(() => _pending.addAll(added));
  }

  Future<void> _pickFiles({FileType type = FileType.any}) async {
    final files = await FilePicker.pickFiles(type: type);
    await _addPaths(files.map((file) => file.path).whereType<String>());
  }

  void _removePending(int index) {
    setState(() => _pending.removeAt(index));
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
    host.sendTyping(false);

    try {
      for (final item in pending) {
        switch (item.kind) {
          case PendingKind.image:
            await host.sendImageFile(item.path);
          case PendingKind.video:
            await host.sendVideoFile(item.path);
          case PendingKind.file:
            await host.sendAnyFile(item.path);
          case PendingKind.voice:
            await host.sendVoiceFile(item.path, item.durationMs);
        }
      }
      if (text.isNotEmpty) {
        await host.sendText(text, replyTo: replyTo?.id);
      }
    } catch (error) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('发送失败：$error')),
        );
      }
    } finally {
      if (mounted) setState(() => _sending = false);
    }
  }

  Future<void> _toggleRecording() async {
    if (_recording) {
      await _stopRecording();
    } else {
      await _startRecording();
    }
  }

  Future<void> _startRecording() async {
    try {
      if (!await _recorder.hasPermission()) {
        _toast('没有麦克风权限');
        return;
      }
      final dir = Directory(host.tempDir);
      await dir.create(recursive: true);
      final path = p.join(
        dir.path,
        'voice_${DateTime.now().millisecondsSinceEpoch}.m4a',
      );
      // 用 AAC(m4a)：体积小，手机端用 video_player 就能直接放。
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
      _recordTicker?.cancel();
      _recordTicker = Timer.periodic(const Duration(milliseconds: 500), (_) {
        if (mounted) setState(() {});
      });
    } catch (error) {
      _toast('录音失败：$error');
    }
  }

  Future<void> _stopRecording() async {
    if (!_recording) return;
    final started = _recordStart;
    setState(() => _recording = false);
    _recordTicker?.cancel();
    try {
      final path = await _recorder.stop();
      final elapsed = started == null
          ? 0
          : DateTime.now().difference(started).inMilliseconds;
      if (path == null || elapsed < 600) {
        if (path != null) {
          final file = File(path);
          if (file.existsSync()) await file.delete();
        }
        _toast('录音太短了');
        return;
      }
      final size = await File(path).length();
      setState(() {
        _pending.add(PendingFile(
          path: path,
          name: '语音 ${(elapsed / 1000).toStringAsFixed(0)} 秒',
          size: size,
          kind: PendingKind.voice,
          durationMs: elapsed,
        ));
        _recordStart = null;
      });
    } catch (error) {
      _toast('停止录音失败：$error');
    }
  }

  void _toast(String text) {
    if (!mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(text)));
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
      return host
          .search(_query)
          .where((m) => m.chatId == host.activeChatId)
          .toList(growable: false)
          .reversed
          .toList(growable: false);
    }
    return host.messagesOf(host.activeChatId).reversed.toList(growable: false);
  }

  @override
  Widget build(BuildContext context) {
    final peer = host.peer;
    return DropTarget(
      onDragEntered: (_) => setState(() => _dragging = true),
      onDragExited: (_) => setState(() => _dragging = false),
      onDragDone: (details) async {
        setState(() => _dragging = false);
        await _addPaths(details.files.map((file) => file.path));
      },
      child: Stack(
        children: [
          Container(
            color: host.theme.background,
            child: Column(
              children: [
                _Header(
                  host: host,
                  call: widget.call,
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
                                  onReply: () =>
                                      setState(() => _replyTo = message),
                                  onDelete: () =>
                                      host.deleteMessage(message.id),
                                );
                              },
                            )),
                ),
                if (peer != null) ...[
                  const Divider(height: 1),
                  Composer(
                    controller: _input,
                    pending: _pending,
                    replyTo: _replyTo,
                    sending: _sending,
                    onCancelReply: () => setState(() => _replyTo = null),
                    onRemovePending: _removePending,
                    onChanged: _onInputChanged,
                    onSend: _send,
                    onPickImage: () => _pickFiles(type: FileType.image),
                    onPickVideo: () => _pickFiles(type: FileType.video),
                    onPickFile: () => _pickFiles(),
                    onStickers: _showStickers,
                    onToggleRecording: _toggleRecording,
                    recording: _recording,
                    recordSeconds: _recordStart == null
                        ? 0
                        : DateTime.now().difference(_recordStart!).inSeconds,
                    enabled: host.running,
                  ),
                ],
              ],
            ),
          ),
          if (_dragging)
            IgnorePointer(
              child: Container(
                color: WhaleColors.primary.withValues(alpha: 0.12),
                alignment: Alignment.center,
                child: Container(
                  padding: const EdgeInsets.symmetric(horizontal: 26, vertical: 18),
                  decoration: BoxDecoration(
                    color: WhaleColors.card,
                    borderRadius: BorderRadius.circular(16),
                    border: Border.all(color: WhaleColors.accent, width: 2),
                  ),
                  child: const Column(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Icon(Icons.file_download_outlined,
                          size: 40, color: WhaleColors.accent),
                      SizedBox(height: 10),
                      Text('松手加入待发送',
                          style: TextStyle(color: WhaleColors.textPrimary)),
                    ],
                  ),
                ),
              ),
            ),
        ],
      ),
    );
  }
}

class _Header extends StatelessWidget {
  const _Header({
    required this.host,
    required this.call,
    required this.searching,
    required this.onSearchToggle,
    required this.onQueryChanged,
  });

  final HostService host;
  final CallController call;
  final bool searching;
  final VoidCallback onSearchToggle;
  final ValueChanged<String> onQueryChanged;

  Future<void> _startCall(BuildContext context, {required bool video}) async {
    try {
      await call.startCall(withVideo: video);
    } catch (error) {
      if (context.mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('发起通话失败：$error')),
        );
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final peer = host.peer;
    final conversation = host.conversationById(host.activeChatId);
    final isAi = conversation?.kind == ConversationKind.ai;
    final bridgeStatus = host.bridgeRunning
        ? 'AI 在线 · DSH 桥已连接'
        : (host.bridgeHint == null ? 'AI 未连接（桥没启动）' : 'AI 未连接 · ${host.bridgeHint}');
    final status = peer == null
        ? '未配对'
        : isAi
            ? (conversation!.role.isEmpty ? bridgeStatus : '${conversation.role} · $bridgeStatus')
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
                  conversation?.title ?? (peer?.name ?? '鲸聊 WhaleChat'),
                  style: const TextStyle(
                    fontSize: 16,
                    fontWeight: FontWeight.w600,
                    color: WhaleColors.textPrimary,
                  ),
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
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
            tooltip: '语音通话',
            onPressed: host.phoneOnline
                ? () => _startCall(context, video: false)
                : null,
            icon: const Icon(Icons.call_outlined, size: 20),
          ),
          IconButton(
            tooltip: '视频通话',
            onPressed: host.phoneOnline
                ? () => _startCall(context, video: true)
                : null,
            icon: const Icon(Icons.videocam_outlined, size: 20),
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
    final theme = host.theme;
    final background = mine ? theme.selfBubble : theme.peerBubble;
    final foreground = mine ? theme.selfText : theme.peerText;

    return GestureDetector(
      onSecondaryTapDown: (details) => _menu(context, details.globalPosition),
      onLongPressStart: (details) => _menu(context, details.globalPosition),
      child: Container(
        constraints: BoxConstraints(maxWidth: theme.maxWidth),
        padding: EdgeInsets.all(_padding),
        decoration: BoxDecoration(
          color: background,
          borderRadius: BorderRadius.circular(theme.radius),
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
      TextPayload(:final text) => Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            if (message.reasoning != null && message.reasoning!.isNotEmpty)
              ThinkingBlock(reasoning: message.reasoning!, mine: mine),
            SelectableText(
              text,
              style: TextStyle(
                color: foreground,
                fontSize: host.theme.fontSize,
                height: host.theme.lineHeight,
              ),
            ),
          ],
        ),
      StickerPayload(:final stickerId) => Text(
          stickerId,
          style: const TextStyle(fontSize: 44),
        ),
      ImagePayload(:final mediaId, :final caption) => Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            GestureDetector(
              onTap: () => _openImage(context, mediaId),
              child: ClipRRect(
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
            ),
            if (caption != null && caption.isNotEmpty)
              Padding(
                padding: const EdgeInsets.fromLTRB(6, 6, 6, 2),
                child: Text(caption, style: TextStyle(color: foreground)),
              ),
          ],
        ),
      VideoPayload(:final mediaId, :final durationMs) => _VideoCard(
          host: host,
          mediaId: mediaId,
          durationMs: durationMs,
          onPlay: () => _openVideo(context, mediaId),
        ),
      FilePayload file => _fileOrMedia(context, file, foreground),
      VoicePayload(:final mediaId, :final durationMs) => _VoiceBubble(
          host: host,
          mediaId: mediaId,
          durationMs: durationMs,
          mine: mine,
        ),
      SystemPayload(:final text) =>
        Text(text, style: TextStyle(color: foreground)),
      CallPayload() => const Padding(
          padding: EdgeInsets.all(8),
          child: Text('通话消息'),
        ),
    };
  }

  /// 如果「文件」其实是图片/视频，就按媒体渲染，别让用户看到一行文件。
  Widget _fileOrMedia(
    BuildContext context,
    FilePayload payload,
    Color foreground,
  ) {
    final mime = payload.mimeType.toLowerCase();
    final ext = p.extension(payload.name).toLowerCase();
    final imageExts = const ['.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp'];
    final videoExts = const ['.mp4', '.mov', '.m4v', '.webm', '.mkv', '.avi'];
    if (mime.startsWith('image/') || imageExts.contains(ext)) {
      return Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          GestureDetector(
            onTap: () => _openImage(context, payload.mediaId),
            child: ClipRRect(
              borderRadius: BorderRadius.circular(8),
              child: Image.file(
                File(host.mediaPathFor(payload.mediaId)),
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
          ),
          Padding(
            padding: const EdgeInsets.fromLTRB(2, 4, 2, 2),
            child: Text(
              payload.name,
              style: TextStyle(fontSize: 11, color: foreground),
            ),
          ),
        ],
      );
    }
    if (mime.startsWith('video/') || videoExts.contains(ext)) {
      return Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          _VideoCard(
            host: host,
            mediaId: payload.mediaId,
            durationMs: 0,
            onPlay: () => _openVideo(context, payload.mediaId),
          ),
          Padding(
            padding: const EdgeInsets.fromLTRB(2, 4, 2, 2),
            child: Text(
              payload.name,
              style: TextStyle(fontSize: 11, color: foreground),
            ),
          ),
        ],
      );
    }
    return _FileCard(
      name: payload.name,
      size: payload.size,
      onOpen: () => Process.start('explorer', [host.mediaPathFor(payload.mediaId)]),
      onDownload: () => _saveMedia(context, payload.mediaId, payload.name),
    );
  }

  void _openImage(BuildContext context, String mediaId) {
    final record = host.mediaRecord(mediaId);
    Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (viewerContext) => ImageViewerPage(
          image: FileImage(File(host.mediaPathFor(mediaId))),
          title: record?.name ?? '图片',
          onSave: () => _saveMedia(viewerContext, mediaId, record?.name ?? 'image'),
        ),
      ),
    );
  }

  void _openVideo(BuildContext context, String mediaId) {
    final record = host.mediaRecord(mediaId);
    Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (viewerContext) => VideoViewerPage(
          title: record?.name ?? '视频',
          filePath: host.mediaPathFor(mediaId),
          onSave: () => _saveMedia(viewerContext, mediaId, record?.name ?? 'video'),
        ),
      ),
    );
  }

  Future<void> _saveMedia(
    BuildContext context,
    String mediaId,
    String fallbackName,
  ) async {
    final record = host.mediaRecord(mediaId);
    final file = File(host.mediaPathFor(mediaId));
    if (!file.existsSync()) return;
    await FilePicker.saveFile(
      fileName: record?.name ?? fallbackName,
      bytes: await file.readAsBytes(),
    );
    if (context.mounted) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('已保存')),
      );
    }
  }

  Future<void> _menu(BuildContext context, Offset position) async {
    final overlay = Overlay.of(context).context.findRenderObject() as RenderBox;
    final isMedia = message.payload is ImagePayload ||
        message.payload is VideoPayload ||
        message.payload is FilePayload;
    final selected = await showMenu<String>(
      context: context,
      position: RelativeRect.fromLTRB(
        position.dx,
        position.dy,
        overlay.size.width - position.dx,
        overlay.size.height - position.dy,
      ),
      items: [
        const PopupMenuItem(value: 'copy', child: Text('复制')),
        const PopupMenuItem(value: 'reply', child: Text('引用')),
        if (isMedia) const PopupMenuItem(value: 'download', child: Text('下载')),
        const PopupMenuItem(value: 'delete', child: Text('删除')),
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
      case 'download':
        switch (message.payload) {
          case ImagePayload(:final mediaId):
            await _saveMedia(context, mediaId, 'image');
          case VideoPayload(:final mediaId):
            await _saveMedia(context, mediaId, 'video');
          case FilePayload(:final mediaId, :final name):
            await _saveMedia(context, mediaId, name);
          default:
            break;
        }
      case 'delete':
        onDelete();
    }
  }
}

class _VideoCard extends StatelessWidget {
  const _VideoCard({
    required this.host,
    required this.mediaId,
    required this.durationMs,
    required this.onPlay,
  });

  final HostService host;
  final String mediaId;
  final int durationMs;
  final VoidCallback onPlay;

  @override
  Widget build(BuildContext context) {
    return InkWell(
      onTap: onPlay,
      child: Container(
        width: 240,
        height: 150,
        decoration: BoxDecoration(
          color: Colors.black45,
          borderRadius: BorderRadius.circular(8),
        ),
        child: Stack(
          alignment: Alignment.center,
          children: [
            const Icon(Icons.movie_outlined, size: 46, color: Colors.white24),
            const Icon(Icons.play_circle_fill, size: 46, color: Colors.white70),
            Positioned(
              right: 8,
              bottom: 8,
              child: Text(
                durationMs <= 0 ? '视频' : formatDuration(durationMs),
                style: const TextStyle(fontSize: 11, color: Colors.white70),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// DeepSeek Harness 的思考过程：默认折叠，点箭头展开。
class ThinkingBlock extends StatefulWidget {
  const ThinkingBlock({super.key, required this.reasoning, required this.mine});

  final String reasoning;
  final bool mine;

  @override
  State<ThinkingBlock> createState() => _ThinkingBlockState();
}

class _ThinkingBlockState extends State<ThinkingBlock> {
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
                const SizedBox(width: 4),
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
                  fontSize: 11.5,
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

/// 语音条：点一下播放，再点暂停。
class _VoiceBubble extends StatefulWidget {
  const _VoiceBubble({
    required this.host,
    required this.mediaId,
    required this.durationMs,
    required this.mine,
  });

  final HostService host;
  final String mediaId;
  final int durationMs;
  final bool mine;

  @override
  State<_VoiceBubble> createState() => _VoiceBubbleState();
}

class _VoiceBubbleState extends State<_VoiceBubble> {
  final AudioPlayer _player = AudioPlayer();
  StreamSubscription<PlayerState>? _stateSub;
  StreamSubscription<Duration>? _posSub;
  PlayerState _state = PlayerState.stopped;
  Duration _position = Duration.zero;

  @override
  void initState() {
    super.initState();
    _stateSub = _player.onPlayerStateChanged.listen((state) {
      if (mounted) setState(() => _state = state);
    });
    _posSub = _player.onPositionChanged.listen((position) {
      if (mounted) setState(() => _position = position);
    });
    _player.onPlayerComplete.listen((_) {
      if (mounted) {
        setState(() {
          _state = PlayerState.stopped;
          _position = Duration.zero;
        });
      }
    });
  }

  @override
  void dispose() {
    _stateSub?.cancel();
    _posSub?.cancel();
    _player.dispose();
    super.dispose();
  }

  Future<void> _toggle() async {
    if (_state == PlayerState.playing) {
      await _player.pause();
    } else {
      await _player.play(DeviceFileSource(widget.host.mediaPathFor(widget.mediaId)));
    }
  }

  @override
  Widget build(BuildContext context) {
    final color = widget.mine ? Colors.white : WhaleColors.textPrimary;
    final total = widget.durationMs > 0
        ? widget.durationMs
        : (_position.inMilliseconds > 0 ? _position.inMilliseconds : 1000);
    final progress = (_position.inMilliseconds / total).clamp(0.0, 1.0);
    return Padding(
      padding: const EdgeInsets.all(6),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          IconButton(
            onPressed: _toggle,
            icon: Icon(
              _state == PlayerState.playing
                  ? Icons.pause_circle_filled
                  : Icons.play_circle_filled,
              color: color,
              size: 30,
            ),
          ),
          const SizedBox(width: 4),
          SizedBox(
            width: 120,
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
            formatDuration(widget.durationMs),
            style: TextStyle(fontSize: 11, color: color),
          ),
        ],
      ),
    );
  }
}

String formatDuration(int ms) {
  final total = (ms / 1000).round();
  final minutes = (total ~/ 60).toString().padLeft(2, '0');
  final seconds = (total % 60).toString().padLeft(2, '0');
  return '$minutes:$seconds';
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
            ImagePayload() => '[图片]',
            VideoPayload() => '[视频]',
            FilePayload(:final name) => '[文件] $name',
            StickerPayload(:final stickerId) => stickerId,
            SystemPayload(:final text) => text,
            _ => '[消息]',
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
  const _FileCard({
    required this.name,
    required this.size,
    required this.onOpen,
    required this.onDownload,
  });

  final String name;
  final int size;
  final VoidCallback onOpen;
  final VoidCallback onDownload;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.all(6),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          const Icon(Icons.insert_drive_file_outlined, size: 30),
          const SizedBox(width: 10),
          Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(name,
                  style: const TextStyle(fontSize: 13), maxLines: 1,
                  overflow: TextOverflow.ellipsis),
              Text(
                formatBytes(size),
                style: const TextStyle(fontSize: 11, color: Colors.white70),
              ),
            ],
          ),
          const SizedBox(width: 10),
          IconButton(
            tooltip: '下载',
            onPressed: onDownload,
            icon: const Icon(Icons.download_outlined, size: 18),
          ),
        ],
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
    required this.pending,
    required this.replyTo,
    required this.sending,
    required this.onCancelReply,
    required this.onRemovePending,
    required this.onChanged,
    required this.onSend,
    required this.onPickImage,
    required this.onPickVideo,
    required this.onPickFile,
    required this.onStickers,
    required this.onToggleRecording,
    required this.recording,
    required this.recordSeconds,
    required this.enabled,
  });

  final TextEditingController controller;
  final List<PendingFile> pending;
  final WhaleMessage? replyTo;
  final bool sending;
  final VoidCallback onCancelReply;
  final ValueChanged<int> onRemovePending;
  final ValueChanged<String> onChanged;
  final VoidCallback onSend;
  final VoidCallback onPickImage;
  final VoidCallback onPickVideo;
  final VoidCallback onPickFile;
  final VoidCallback onStickers;
  final VoidCallback onToggleRecording;
  final bool recording;
  final int recordSeconds;
  final bool enabled;

  @override
  Widget build(BuildContext context) {
    return Container(
      color: WhaleColors.panel,
      padding: const EdgeInsets.fromLTRB(16, 10, 16, 12),
      child: Column(
        children: [
          if (pending.isNotEmpty) ...[
            SizedBox(
              height: 62,
              child: ListView.builder(
                scrollDirection: Axis.horizontal,
                itemCount: pending.length,
                itemBuilder: (context, index) {
                  final item = pending[index];
                  return Container(
                    margin: const EdgeInsets.only(right: 8, bottom: 6),
                    padding: const EdgeInsets.symmetric(horizontal: 10),
                    decoration: BoxDecoration(
                      color: WhaleColors.card,
                      borderRadius: BorderRadius.circular(10),
                      border: Border.all(color: WhaleColors.line),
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
                          size: 18,
                          color: WhaleColors.accent,
                        ),
                        const SizedBox(width: 8),
                        ConstrainedBox(
                          constraints: const BoxConstraints(maxWidth: 170),
                          child: Column(
                            mainAxisAlignment: MainAxisAlignment.center,
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                item.name,
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: const TextStyle(fontSize: 12),
                              ),
                              Text(
                                formatBytes(item.size),
                                style: const TextStyle(
                                  fontSize: 10,
                                  color: WhaleColors.textMuted,
                                ),
                              ),
                            ],
                          ),
                        ),
                        IconButton(
                          onPressed: () => onRemovePending(index),
                          icon: const Icon(Icons.close, size: 14),
                          padding: EdgeInsets.zero,
                          constraints: const BoxConstraints(minWidth: 28),
                        ),
                      ],
                    ),
                  );
                },
              ),
            ),
          ],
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
          if (recording)
            Container(
              margin: const EdgeInsets.only(bottom: 8),
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
              decoration: BoxDecoration(
                color: const Color(0xFF3A1C24),
                borderRadius: BorderRadius.circular(10),
                border: Border.all(color: Colors.redAccent.withValues(alpha: 0.5)),
              ),
              child: Row(
                children: [
                  const Icon(Icons.fiber_manual_record,
                      size: 12, color: Colors.redAccent),
                  const SizedBox(width: 8),
                  Text(
                    '录音中 ${formatDuration(recordSeconds * 1000)}',
                    style: const TextStyle(fontSize: 12, color: Colors.white),
                  ),
                  const Spacer(),
                  TextButton(
                    onPressed: onToggleRecording,
                    child: const Text('结束并加入待发送'),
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
                tooltip: '视频',
                onPressed: enabled ? onPickVideo : null,
                icon: const Icon(Icons.movie_outlined),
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
                child: Focus(
                  onKeyEvent: (node, event) {
                    if (event is KeyDownEvent &&
                        event.logicalKey == LogicalKeyboardKey.enter &&
                        !HardwareKeyboard.instance.isShiftPressed) {
                      onSend();
                      return KeyEventResult.handled;
                    }
                    return KeyEventResult.ignored;
                  },
                  child: TextField(
                    controller: controller,
                    enabled: enabled,
                    minLines: 1,
                    maxLines: 5,
                    keyboardType: TextInputType.multiline,
                    onChanged: onChanged,
                    decoration: InputDecoration(
                      hintText: enabled ? '发消息，回车发送，Shift+回车换行' : '服务未启动',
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
              ),
              IconButton(
                tooltip: recording ? '结束录音' : '录语音',
                onPressed: enabled ? onToggleRecording : null,
                icon: Icon(
                  recording ? Icons.stop_circle_outlined : Icons.mic_none,
                  color: recording ? Colors.redAccent : null,
                ),
              ),
              const SizedBox(width: 8),
              FilledButton(
                onPressed: enabled && !sending ? onSend : null,
                child: sending
                    ? const SizedBox(
                        width: 16,
                        height: 16,
                        child: CircularProgressIndicator(strokeWidth: 2),
                      )
                    : const Text('发送'),
              ),
            ],
          ),
        ],
      ),
    );
  }
}
