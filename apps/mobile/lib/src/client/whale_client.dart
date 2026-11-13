import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:math';
import 'dart:typed_data';

import 'package:http/http.dart' as http;
import 'package:material_ui/material_ui.dart';
import 'package:path/path.dart' as p;
import 'package:path_provider/path_provider.dart';
import 'package:video_player/video_player.dart';
import 'package:whale_protocol/whale_protocol.dart';
import 'package:web_socket_channel/io.dart';

import '../data/mobile_settings.dart';
import '../data/mobile_store.dart';
import '../theme/bubble_theme.dart';

enum ClientStatus { idle, connecting, pairing, connected, error }

/// 手机端连接：配对、加密收发、断线重连、离线补发。
class WhaleClient extends ChangeNotifier {
  WhaleClient({required this.settings, required this.store});

  final MobileSettings settings;
  final MobileStore store;

  final List<WhaleMessage> messages = [];
  final List<ConversationInfo> conversations = [];
  final Random _random = Random();

  /// 当前打开的会话（发消息、拉同步都按它来）。
  String activeChatId = 'chat';

  /// 气泡主题（和电脑端同一个 JSON 格式）。
  BubbleTheme theme = BubbleTheme.fallback;

  WhaleIdentity? _identity;
  IOWebSocketChannel? _ws;
  StreamSubscription<dynamic>? _sub;
  SecureChannel? _channel;
  Uint8List? _masterKey;
  Timer? _reconnectTimer;
  Timer? _pingTimer;
  bool _closing = false;
  int _maxSeq = 0;

  ClientStatus status = ClientStatus.idle;
  String? error;
  String hostName = '这台电脑';
  bool hostTyping = false;

  /// 收到新消息时回调（用于通知）。
  void Function(WhaleMessage message)? onIncoming;

  /// 收到通话信令时回调。
  void Function(CallFrame frame)? onCallFrame;

  bool get paired => settings.paired;

  bool get connected => status == ClientStatus.connected;

  String get hostAddress => settings.host ?? '';

  int get port => settings.port;

  /// 媒体服务端口跟 WS 端口约定差 1。
  int get mediaPort => settings.port + 1;

  Future<void> init() async {
    final key = settings.identityKey;
    if (key != null && key.isNotEmpty) {
      _identity = await WhaleIdentity.fromPrivateKey(
        Uint8List.fromList(base64DecodeSafe(key)),
      );
    } else {
      _identity = await WhaleIdentity.generate();
      settings.identityKey = base64.encode(_identity!.privateKeyBytes);
    }
    hostName = settings.hostName;
    final savedTheme = settings.themeJson;
    if (savedTheme != null && savedTheme.isNotEmpty) {
      try {
        theme = BubbleTheme.decode(savedTheme);
      } catch (_) {
        theme = BubbleTheme.fallback;
      }
    }
    messages
      ..clear()
      ..addAll(store.recent());
    conversations
      ..clear()
      ..addAll(store.conversations());
    if (conversations.isEmpty) {
      conversations.add(const ConversationInfo(
        id: 'chat',
        title: '聊天',
        kind: ConversationKind.chat,
      ));
    }
    _maxSeq = store.maxSeq();
    notifyListeners();
  }

  WhaleIdentity get identity => _identity!;

  // ---------------- 配对 ----------------

  Future<void> startPairing(PairingPayload payload) async {
    settings
      ..host = payload.host
      ..port = payload.port
      ..hostPublicKey = payload.publicKeyBase64;
    if (payload.name.isNotEmpty) settings.hostName = payload.name;
    status = ClientStatus.pairing;
    error = null;
    notifyListeners();
    await _openSocket();
    _sendPlain(
      PairRequestFrame(
        token: payload.token,
        deviceName: settings.deviceName,
        devicePublicKey: identity.publicKeyBase64,
      ),
    );
  }

  Future<void> _finishPairing(PairOkFrame frame) async {
    final master = await deriveSessionSecret(
      identity: identity,
      peerPublicKey: Uint8List.fromList(base64DecodeSafe(frame.serverPublicKey)),
    );
    _masterKey = master;
    _channel = SecureChannel.forClient(master);
    settings
      ..deviceId = frame.deviceId
      ..hostPublicKey = base64.encode(base64DecodeSafe(frame.serverPublicKey));
    notifyListeners();
  }

  // ---------------- 连接 ----------------

  Future<void> connect() async {
    if (!settings.paired) return;
    _closing = false;
    status = ClientStatus.connecting;
    error = null;
    notifyListeners();
    try {
      await _openSocket();
      _masterKey ??= await deriveSessionSecret(
        identity: identity,
        peerPublicKey: Uint8List.fromList(base64DecodeSafe(settings.hostPublicKey!)),
      );
      // hello 必须明文发；发完立刻切到加密通道。
      _sendPlain(
        HelloFrame(
          deviceId: settings.deviceId!,
          deviceName: settings.deviceName,
          platform: 'android',
          appVersion: '0.1.0',
          since: _maxSeq,
        ),
      );
      _channel = SecureChannel.forClient(_masterKey!);
    } catch (e) {
      _fail('连不上电脑：$e');
      _scheduleReconnect();
    }
  }

  Future<void> _openSocket() async {
    await _sub?.cancel();
    await _ws?.sink.close();
    final uri = Uri.parse('ws://${settings.host}:${settings.port}');
    final channel = IOWebSocketChannel.connect(
      uri,
      pingInterval: const Duration(seconds: 20),
      connectTimeout: const Duration(seconds: 8),
    );
    await channel.ready;
    _ws = channel;
    _frameQueue = Future<void>.value();
    _sub = channel.stream.listen(
      (data) {
        _frameQueue = _frameQueue
            .then((_) => _process(data))
            .catchError((Object _) {});
      },
      onDone: _onClosed,
      onError: (Object _) => _onClosed(),
      cancelOnError: true,
    );
    _startPing();
  }

  void _startPing() {
    _pingTimer?.cancel();
    _pingTimer = Timer.periodic(const Duration(seconds: 25), (_) {
      if (status == ClientStatus.connected) {
        unawaited(_send(PingFrame()));
      }
    });
  }

  void _onClosed() {
    if (_closing) return;
    status = ClientStatus.idle;
    hostTyping = false;
    notifyListeners();
    _scheduleReconnect();
  }

  void _scheduleReconnect() {
    if (!settings.paired || _closing) return;
    _reconnectTimer?.cancel();
    final delay = Duration(seconds: min(15, 2 + _retryCount * 2));
    _retryCount++;
    _reconnectTimer = Timer(delay, () {
      if (!_closing && !connected) connect();
    });
  }

  int _retryCount = 0;

  void _fail(String message) {
    error = message;
    status = ClientStatus.error;
    notifyListeners();
  }

  Future<void> disconnect() async {
    _closing = true;
    _reconnectTimer?.cancel();
    _pingTimer?.cancel();
    await _sub?.cancel();
    await _ws?.sink.close();
    _ws = null;
    _channel = null;
    status = ClientStatus.idle;
    notifyListeners();
  }

  Future<void> unpair() async {
    await disconnect();
    await settings.clearPairing();
    _masterKey = null;
    _channel = null;
    status = ClientStatus.idle;
    notifyListeners();
  }

  // ---------------- 收发 ----------------

  void _sendPlain(WireFrame frame) {
    _ws?.sink.add(jsonEncode(frame.toJson()));
  }

  Future<void> _send(WireFrame frame) async {
    final ws = _ws;
    if (ws == null) return;
    final channel = _channel;
    if (channel == null) {
      _sendPlain(frame);
      return;
    }
    try {
      final sealed = await channel.seal(frame.toJson());
      ws.sink.add(jsonEncode(sealed));
    } catch (_) {
      // 连接已断
    }
  }

  Future<void> _frameQueue = Future<void>.value();

  Future<void> _process(dynamic data) async {
    if (data is! String) return;
    try {
      final decoded = jsonDecode(data);
      if (decoded is! Map) return;
      final json = decoded.map((key, value) => MapEntry(key.toString(), value));
      if (SecureChannel.isEncrypted(json)) {
        final channel = _channel;
        if (channel == null) return;
        final frameJson = await channel.open(json);
        await _handle(WireFrame.fromJson(frameJson));
      } else {
        await _handle(WireFrame.fromJson(json));
      }
    } on ProtocolException catch (e) {
      _fail(e.message);
    } catch (_) {
      // 忽略坏帧
    }
  }

  Future<void> _handle(WireFrame frame) async {
    switch (frame) {
      case PairOkFrame():
        await _finishPairing(frame);
      case WelcomeFrame():
        status = ClientStatus.connected;
        hostName = frame.serverName;
        settings.hostName = frame.serverName;
        _retryCount = 0;
        error = null;
        notifyListeners();
        if (frame.cursor > _maxSeq) {
          await _send(SyncRequestFrame(after: _maxSeq));
        }
      case MessageFrame():
        _handleMessage(frame.message);
      case AckFrame():
        store.updateStatus(frame.messageId, frame.status);
        final index = messages.indexWhere((m) => m.id == frame.messageId);
        if (index >= 0) {
          messages[index] = messages[index].copyWith(status: frame.status);
        }
        notifyListeners();
      case ConversationsFrame():
        conversations
          ..clear()
          ..addAll(frame.conversations);
        store.clearConversations();
        for (final conversation in frame.conversations) {
          store.saveConversation(conversation);
        }
        notifyListeners();
      case TypingFrame():
        hostTyping = frame.typing;
        notifyListeners();
      case SyncResponseFrame():
        for (final message in frame.messages) {
          _applyIncoming(message);
        }
        if (frame.hasMore) {
          await _send(SyncRequestFrame(after: _maxSeq));
        }
      case PingFrame():
        await _send(PongFrame());
      case ErrorFrame():
        error = frame.message;
        if (frame.code == 'unpaired') {
          status = ClientStatus.error;
        }
        notifyListeners();
      case CallFrame():
        onCallFrame?.call(frame);
      case HelloFrame() ||
            PairRequestFrame() ||
            SyncRequestFrame() ||
            ConversationsFrame() ||
            PongFrame():
        break;
    }
  }

  void _handleMessage(WhaleMessage incoming) {
    _applyIncoming(incoming);
  }

  void _applyIncoming(WhaleMessage incoming) {
    // 主机回显自己发的消息：用 id 对齐本地乐观消息，补上 seq 和状态。
    final existingIndex = messages.indexWhere((m) => m.id == incoming.id);
    final resolved = incoming.seq > 0 ? incoming : incoming;
    store.upsert(resolved);
    _maxSeq = max(_maxSeq, resolved.seq);
    if (existingIndex >= 0) {
      messages[existingIndex] = resolved;
    } else {
      messages.add(resolved);
      if (resolved.sender != MessageSenders.mobile) {
        onIncoming?.call(resolved);
      }
    }
    messages.sort((a, b) {
      final sa = a.seq == 0 ? 1 << 62 : a.seq;
      final sb = b.seq == 0 ? 1 << 62 : b.seq;
      final cmp = sa.compareTo(sb);
      return cmp != 0 ? cmp : a.ts.compareTo(b.ts);
    });
    notifyListeners();
  }

  List<WhaleMessage> messagesOf(String chatId) =>
      messages.where((m) => m.chatId == chatId).toList(growable: false);

  Future<WhaleMessage> _sendPayload(
    MessagePayload payload, {
    String? replyTo,
    String? chatId,
  }) async {
    final message = WhaleMessage(
      id: newId(),
      chatId: chatId ?? activeChatId,
      sender: MessageSenders.mobile,
      ts: DateTime.now().millisecondsSinceEpoch,
      seq: 0,
      replyTo: replyTo,
      status: MessageStatus.sending,
      payload: payload,
    );
    store.upsert(message);
    messages.add(message);
    notifyListeners();
    await _send(MessageFrame(message));
    return message;
  }

  Future<WhaleMessage> sendText(String text, {String? replyTo}) =>
      _sendPayload(TextPayload(text.trim()), replyTo: replyTo);

  Future<WhaleMessage> sendTo(String chatId, String text) =>
      _sendPayload(TextPayload(text.trim()), chatId: chatId);

  Future<WhaleMessage> sendSticker(String sticker) =>
      _sendPayload(StickerPayload(stickerId: sticker));

  Future<void> sendImageFile(String path) async {
    final file = File(path);
    final bytes = await file.readAsBytes();
    final uploaded = await _upload(bytes, p.basename(path), _guessMime(path));
    await _sendPayload(
      ImagePayload(mediaId: uploaded, size: bytes.length, mimeType: _guessMime(path)),
    );
  }

  Future<void> sendVoiceFile(String path, int durationMs) async {
    final file = File(path);
    final bytes = await file.readAsBytes();
    final mime = _guessMime(path);
    final uploaded = await _upload(bytes, p.basename(path), mime);
    await _sendPayload(VoicePayload(
      mediaId: uploaded,
      durationMs: durationMs,
      size: bytes.length,
      mimeType: mime,
    ));
  }

  Future<void> sendVideoFile(String path) async {
    final file = File(path);
    final bytes = await file.readAsBytes();
    final mime = _guessMime(path);
    final uploaded = await _upload(bytes, p.basename(path), mime);
    final duration = await _probeVideoDuration(path);
    await _sendPayload(VideoPayload(
      mediaId: uploaded,
      durationMs: duration,
      size: bytes.length,
      mimeType: mime,
    ));
  }

  Future<int> _probeVideoDuration(String path) async {
    try {
      final controller = VideoPlayerController.file(File(path));
      await controller.initialize();
      final ms = controller.value.duration.inMilliseconds;
      await controller.dispose();
      return ms;
    } catch (_) {
      return 0;
    }
  }

  Future<void> sendAnyFile(String path) async {
    final file = File(path);
    final bytes = await file.readAsBytes();
    final mime = _guessMime(path);
    final uploaded = await _upload(bytes, p.basename(path), mime);
    await _sendPayload(FilePayload(
      mediaId: uploaded,
      name: p.basename(path),
      size: bytes.length,
      mimeType: mime,
    ));
  }

  Future<String> _upload(Uint8List bytes, String name, String mime) async {
    final token = _masterKey == null ? null : base64.encode(_masterKey!);
    if (token == null) {
      throw StateError('还没有和电脑配对');
    }
    final uri = Uri.parse(
      'http://${settings.host}:$mediaPort/upload?name=${Uri.encodeQueryComponent(name)}&mime=${Uri.encodeQueryComponent(mime)}',
    );
    final response = await http
        .post(uri, headers: {'Authorization': 'Bearer $token'}, body: bytes)
        .timeout(const Duration(seconds: 60));
    if (response.statusCode != 200) {
      throw StateError('上传失败：${response.statusCode}');
    }
    final json = jsonDecode(response.body) as Map<String, Object?>;
    return json['id']! as String;
  }

  /// 媒体下载地址（带配对 token）。
  String mediaUrl(String mediaId) {
    final token = _masterKey == null ? '' : base64.encode(_masterKey!);
    return 'http://${settings.host}:$mediaPort/media/$mediaId?token=$token';
  }

  Map<String, String> get mediaHeaders => {
        if (_masterKey != null) 'Authorization': 'Bearer ${base64.encode(_masterKey!)}',
      };

  /// 下载媒体原始字节（保存到手机本地时用）。
  Future<Uint8List> fetchMedia(String mediaId) async {
    final response = await http
        .get(Uri.parse(mediaUrl(mediaId)), headers: mediaHeaders)
        .timeout(const Duration(seconds: 60));
    if (response.statusCode != 200) {
      throw StateError('下载失败：${response.statusCode}');
    }
    return response.bodyBytes;
  }

  /// 把媒体下载到临时目录并返回路径（语音/视频本地播放用）。
  Future<String> cacheMedia(String mediaId, {String? fileName}) async {
    final dir = await getTemporaryDirectory();
    final target = File(p.join(dir.path, fileName ?? 'media_$mediaId'));
    if (!target.existsSync() || await target.length() == 0) {
      final bytes = await fetchMedia(mediaId);
      await target.writeAsBytes(bytes, flush: true);
    }
    return target.path;
  }

  Future<void> applyTheme(BubbleTheme next) async {
    theme = next;
    settings.themeJson = next.encode();
    notifyListeners();
  }

  Future<void> markRead() async {
    for (final message in messages.where(
      (m) => m.sender != MessageSenders.mobile && m.status != MessageStatus.read,
    )) {
      store.updateStatus(message.id, MessageStatus.read);
      final index = messages.indexWhere((m) => m.id == message.id);
      if (index >= 0) {
        messages[index] = messages[index].copyWith(status: MessageStatus.read);
      }
      await _send(AckFrame(messageId: message.id, status: MessageStatus.read));
    }
    notifyListeners();
  }

  Future<void> sendCallFrame(CallFrame frame) async {
    if (!connected) return;
    await _send(frame);
  }

  void sendTyping(bool typing) {
    if (!connected) return;
    unawaited(_send(TypingFrame(chatId: 'main', typing: typing)));
  }

  Future<void> deleteMessage(String id) async {
    store.delete(id);
    messages.removeWhere((m) => m.id == id);
    notifyListeners();
  }

  List<WhaleMessage> search(String query) {
    if (query.trim().isEmpty) return const [];
    return store.search(query.trim());
  }

  String newId() =>
      'm_${DateTime.now().microsecondsSinceEpoch.toRadixString(36)}_${_random.nextInt(1 << 32).toRadixString(36)}';

  static String _guessMime(String path) {
    final ext = p.extension(path).toLowerCase();
    return switch (ext) {
      '.jpg' || '.jpeg' => 'image/jpeg',
      '.png' => 'image/png',
      '.gif' => 'image/gif',
      '.webp' => 'image/webp',
      '.heic' => 'image/heic',
      '.pdf' => 'application/pdf',
      '.txt' => 'text/plain',
      '.mp4' => 'video/mp4',
      '.mov' => 'video/quicktime',
      '.m4a' => 'audio/mp4',
      '.wav' => 'audio/wav',
      '.mp3' => 'audio/mpeg',
      '.aac' => 'audio/aac',
      _ => 'application/octet-stream',
    };
  }

  @override
  void dispose() {
    _closing = true;
    _reconnectTimer?.cancel();
    _pingTimer?.cancel();
    _sub?.cancel();
    _ws?.sink.close();
    super.dispose();
  }
}
