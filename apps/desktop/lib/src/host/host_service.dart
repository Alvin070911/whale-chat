import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:flutter/foundation.dart';
import 'package:path/path.dart' as p;
import 'package:video_player/video_player.dart';
import 'package:whale_protocol/whale_protocol.dart';

import '../data/app_paths.dart';
import '../data/message_store.dart';
import '../data/settings_store.dart';
import '../theme/bubble_theme.dart';
import 'lan.dart';
import 'local_api.dart';
import 'media_http.dart';

enum HostState { stopped, starting, running, failed }

/// 一次配对会话：二维码里带的东西。
class PairingSession {
  const PairingSession({
    required this.token,
    required this.expiresAt,
    required this.hostAddress,
    required this.port,
    required this.publicKeyBase64,
    required this.deviceName,
  });

  final String token;
  final DateTime expiresAt;
  final String hostAddress;
  final int port;
  final String publicKeyBase64;
  final String deviceName;

  bool get expired => DateTime.now().isAfter(expiresAt);

  PairingPayload get payload => PairingPayload(
        host: hostAddress,
        port: port,
        token: token,
        publicKeyBase64: publicKeyBase64,
        name: deviceName,
      );
}

String newMessageId() =>
    'm_${DateTime.now().microsecondsSinceEpoch.toRadixString(36)}_${randomToken(4)}';

/// 桌面端主机的全部运行时状态：本地服务、连接、消息、配对。
class HostService extends ChangeNotifier {
  HostService(this.paths);

  static const int wsPort = 47800;
  static const int mediaPort = 47801;
  static const int apiPort = 47802;

  final AppPaths paths;

  late final MessageStore store;
  late final SettingsStore settings;
  WhaleIdentity? _identity;

  HttpServer? _wsServer;
  MediaHttpServer? _mediaServer;
  LocalApiServer? _apiServer;

  HostState state = HostState.stopped;
  String? lastError;
  String? lanIp;

  Peer? peer;
  bool phoneOnline = false;
  bool peerTyping = false;
  int unread = 0;

  PairingSession? _pairing;

  WebSocket? _socket;
  SecureChannel? _channel;
  Uint8List? _sessionSecret;

  final List<WhaleMessage> messages = [];
  final List<ConversationInfo> conversations = [];
  final Map<String, int> unreadByChat = {};

  /// 当前打开的会话。
  String activeChatId = 'chat';

  int _maxSeq = 0;

  /// 当前气泡主题。
  BubbleTheme theme = BubbleTheme.fallback;

  /// 收到对端通话信令时回调（CallController 接）。
  void Function(CallFrame frame)? onCallFrame;

  /// 测试里会把它关掉，避免桥和测试抢消息。
  static bool bridgeAutoStart = true;

  /// DSH 桥进程（自动带起来，AI 会话才有回复）。
  Process? _bridge;
  bool bridgeRunning = false;
  String? bridgeHint;

  PairingSession? get pairing => _pairing;

  bool get running => state == HostState.running;

  String get deviceName => settings.deviceName;

  int get cursor => _maxSeq;

  /// 配对二维码内容。
  String? get pairingCode => _pairing?.payload.encode();

  String get publicKeyBase64 => _identity?.publicKeyBase64 ?? '';

  Future<void> init() async {
    settings = SettingsStore.load(paths.settingsPath);
    store = MessageStore.open(paths.dbPath);
    _identity = await _loadIdentity();
    peer = store.getPeer();
    _seedConversations();
    conversations
      ..clear()
      ..addAll(store.conversations());
    messages
      ..clear()
      ..addAll(store.recent(limit: 500));
    _maxSeq = store.maxSeq();
    theme = _loadTheme();
    if (peer != null) {
      await _deriveSession();
    }
    notifyListeners();
  }

  void _seedConversations() {
    final now = DateTime.now().millisecondsSinceEpoch;
    final existing = store.conversations();
    if (existing.isEmpty) {
      store.saveConversation(const ConversationInfo(
        id: 'chat',
        title: '聊天',
        kind: ConversationKind.chat,
        updatedAt: 0,
      ));
      store.saveConversation(ConversationInfo(
        id: 'ai:default',
        title: '大肥鱼',
        kind: ConversationKind.ai,
        role: '住在鲸聊里的鲸鱼，说话短、口语，像熟人不像助手',
        updatedAt: now,
      ));
      return;
    }
    // 老安装是「AI · 鲸鲸」，统一改成大肥鱼的人设
    for (final conversation in existing) {
      if (conversation.id == 'ai:default' && conversation.title == 'AI · 鲸鲸') {
        store.saveConversation(conversation.copyWith(
          title: '大肥鱼',
          role: '住在鲸聊里的鲸鱼，说话短、口语，像熟人不像助手',
        ));
      }
    }
  }

  List<ConversationInfo> get sortedConversations {
    final sorted = List<ConversationInfo>.of(conversations);
    sorted.sort((a, b) {
      // 普通聊天永远在最上面，其余按最近活跃排序
      if (a.kind != b.kind) return a.kind == ConversationKind.chat ? -1 : 1;
      return b.updatedAt.compareTo(a.updatedAt);
    });
    return sorted;
  }

  ConversationInfo? conversationById(String id) {
    for (final conversation in conversations) {
      if (conversation.id == id) return conversation;
    }
    return null;
  }

  List<WhaleMessage> messagesOf(String chatId) =>
      messages.where((m) => m.chatId == chatId).toList(growable: false);

  Future<ConversationInfo> createConversation({
    required String title,
    required String role,
  }) async {
    final info = ConversationInfo(
      id: 'ai:${randomToken(4)}',
      title: title.trim().isEmpty ? 'AI 会话' : title.trim(),
      kind: ConversationKind.ai,
      role: role.trim(),
      updatedAt: DateTime.now().millisecondsSinceEpoch,
    );
    store.saveConversation(info);
    conversations.add(info);
    notifyListeners();
    await _pushConversations();
    return info;
  }

  Future<void> deleteConversation(String id) async {
    if (id == 'chat') return;
    store.deleteConversation(id);
    conversations.removeWhere((c) => c.id == id);
    messages.removeWhere((m) => m.chatId == id);
    if (activeChatId == id) activeChatId = 'chat';
    notifyListeners();
    await _pushConversations();
  }

  Future<void> _pushConversations() async {
    await _send(ConversationsFrame(conversations: sortedConversations));
  }

  BubbleTheme _loadTheme() {
    try {
      final file = File(p.join(paths.root.path, 'theme.json'));
      if (file.existsSync()) {
        return BubbleTheme.decode(file.readAsStringSync());
      }
    } catch (error) {
      // 主题文件坏了就回落默认主题
      unawaited(paths.log('主题读取失败: $error'));
    }
    return BubbleTheme.fallback;
  }

  Future<void> saveTheme(BubbleTheme next) async {
    theme = next;
    try {
      await File(p.join(paths.root.path, 'theme.json'))
          .writeAsString(next.encode(), flush: true);
    } catch (error) {
      await paths.log('主题保存失败: $error');
    }
    notifyListeners();
  }

  Future<WhaleIdentity> _loadIdentity() async {
    final file = File(paths.identityPath);
    if (file.existsSync()) {
      try {
        final stored = base64.decode(file.readAsStringSync().trim());
        final identity = await WhaleIdentity.fromPrivateKey(
          Uint8List.fromList(stored),
        );
        settings.hostPublicKey = identity.publicKeyBase64;
        return identity;
      } catch (error) {
        await paths.log('身份密钥读取失败，重新生成: $error');
      }
    }
    final identity = await WhaleIdentity.generate();
    await file.writeAsString(base64.encode(identity.privateKeyBytes), flush: true);
    settings.hostPublicKey = identity.publicKeyBase64;
    return identity;
  }

  Future<void> _deriveSession() async {
    final current = peer;
    final identity = _identity;
    if (current == null || identity == null) return;
    final peerKey = base64DecodeSafe(current.publicKeyBase64);
    _sessionSecret = await deriveSessionSecret(
      identity: identity,
      peerPublicKey: Uint8List.fromList(peerKey),
    );
    _channel = SecureChannel.forHost(_sessionSecret!);
  }

  /// 媒体服务的 Bearer token：配对时会话密钥的 base64。
  String? get mediaToken =>
      _sessionSecret == null ? null : base64.encode(_sessionSecret!);

  // ---------------- 服务生命周期 ----------------

  Future<void> start() async {
    if (state == HostState.running || state == HostState.starting) return;
    state = HostState.starting;
    lastError = null;
    notifyListeners();
    try {
      lanIp = await resolveLanAddress();
      final ws = await HttpServer.bind(InternetAddress.anyIPv4, wsPort);
      _wsServer = ws;
      ws.listen(_handleWsRequest);

      final media = MediaHttpServer(
        store: store,
        mediaDir: paths.mediaDir,
        authorize: _authorizeMedia,
      );
      await media.start(mediaPort);
      _mediaServer = media;

      final api = LocalApiServer(
        health: _health,
        sendText: (text, chatId) => sendFromDsh(text, chatId: chatId),
        reply: (chatId, text, reasoning) => _addOutgoing(
          TextPayload(text),
          sender: MessageSenders.dsh,
          chatId: chatId,
          reasoning: reasoning,
        ),
        messagesAfter: _apiMessagesAfter,
        markRead: _apiMarkRead,
        conversations: () => sortedConversations,
      );
      await api.start(apiPort);
      _apiServer = api;

      state = HostState.running;
      await paths.log('服务已启动 ws=$wsPort media=$mediaPort api=$apiPort lan=$lanIp');
      unawaited(_startBridge());
    } catch (error) {
      state = HostState.failed;
      lastError = '$error';
      await paths.log('服务启动失败: $error');
      await stop();
    }
    notifyListeners();
  }

  Future<void> stop() async {
    _bridge?.kill();
    _bridge = null;
    bridgeRunning = false;
    await _socket?.close();
    _socket = null;
    _channel = null;
    phoneOnline = false;
    await _wsServer?.close(force: true);
    _wsServer = null;
    await _mediaServer?.stop();
    _mediaServer = null;
    await _apiServer?.stop();
    _apiServer = null;
    if (state != HostState.failed) state = HostState.stopped;
    notifyListeners();
  }

  /// 找到安装目录/开发目录里的 bridge.mjs。
  File? _findBridge() {
    final override = Platform.environment['WHALE_BRIDGE'];
    if (override != null && File(override).existsSync()) return File(override);
    final exeDir = File(Platform.resolvedExecutable).parent.path;
    final candidates = [
      p.join(exeDir, 'plugins', 'dsh-whale-chat', 'bridge.mjs'),
      p.join(exeDir, '..', '..', '..', '..', '..', 'plugins', 'dsh-whale-chat', 'bridge.mjs'),
      p.join(Directory.current.path, 'plugins', 'dsh-whale-chat', 'bridge.mjs'),
    ];
    for (final candidate in candidates) {
      final file = File(p.normalize(candidate));
      if (file.existsSync()) return file;
    }
    return null;
  }

  Future<void> _startBridge() async {
    if (!bridgeAutoStart) return;
    if (_bridge != null) return;
    final bridge = _findBridge();
    await paths.log('桥检查: exe=${Platform.resolvedExecutable} 找到=${bridge?.path ?? '无'}');
    if (bridge == null) {
      bridgeHint = '没找到 bridge.mjs';
      notifyListeners();
      return;
    }
    final envFile = File(p.join(bridge.parent.path, 'bridge.env'));
    final hasEnvFile = envFile.existsSync();
    final hasKey = Platform.environment['DEEPSEEK_API_KEY']?.isNotEmpty == true;
    if (!hasEnvFile && !hasKey) {
      bridgeHint = '桥需要 bridge.env（填 DEEPSEEK_API_KEY）';
      notifyListeners();
      await paths.log('DSH 桥未启动：缺少 bridge.env');
      return;
    }
    try {
      final process = await Process.start(
        'node',
        [bridge.path],
        workingDirectory: bridge.parent.path,
        runInShell: true,
      );
      _bridge = process;
      bridgeRunning = true;
      bridgeHint = null;
      process.stdout.listen((_) {});
      process.stderr.listen((data) {
        unawaited(paths.log('桥: ${utf8.decode(data).trim()}'));
      });
      unawaited(process.exitCode.then((code) {
        bridgeRunning = false;
        bridgeHint = '桥已退出（code=$code）';
        _bridge = null;
        notifyListeners();
      }));
      await paths.log('DSH 桥已启动 pid=${process.pid}');
    } catch (error) {
      bridgeRunning = false;
      bridgeHint = '桥启动失败：$error';
      await paths.log('DSH 桥启动失败: $error');
    }
    notifyListeners();
  }

  Future<void> restartBridge() async {
    _bridge?.kill();
    _bridge = null;
    bridgeRunning = false;
    await _startBridge();
  }

  bool _authorizeMedia(HttpHeaders headers) {
    final token = mediaToken;
    if (token == null) return false;
    final auth = headers.value('authorization');
    return auth == 'Bearer $token';
  }

  Map<String, Object?> _health() => {
        'ok': state == HostState.running,
        'device': deviceName,
        'cursor': _maxSeq,
        'phoneOnline': phoneOnline,
        'peer': peer?.name,
        'protocol': kProtocolVersion,
      };

  // ---------------- 配对 ----------------

  PairingSession beginPairing() {
    final session = PairingSession(
      token: randomToken(16),
      expiresAt: DateTime.now().add(const Duration(minutes: 5)),
      hostAddress: lanIp ?? '127.0.0.1',
      port: wsPort,
      publicKeyBase64: publicKeyBase64,
      deviceName: deviceName,
    );
    _pairing = session;
    notifyListeners();
    return session;
  }

  Future<void> unpair() async {
    store.clearPeer();
    peer = null;
    _channel = null;
    _sessionSecret = null;
    phoneOnline = false;
    await _socket?.close();
    _socket = null;
    notifyListeners();
  }

  // ---------------- WebSocket ----------------

  Future<void> _handleWsRequest(HttpRequest request) async {
    if (!WebSocketTransformer.isUpgradeRequest(request)) {
      request.response.statusCode = HttpStatus.ok;
      request.response.write('whalechat-ws');
      await request.response.close();
      return;
    }
    final socket = await WebSocketTransformer.upgrade(request);
    _attach(socket);
  }

  /// 串行化帧处理：握手（hello/pair.request）必须先于后续加密帧完成，
  /// 否则加密帧会在 channel 还没建好时被丢掉。
  Future<void> _frameQueue = Future<void>.value();

  void _attach(WebSocket socket) {
    // 只保留最新连接：重连后旧连接直接踢掉。
    final old = _socket;
    _socket = socket;
    _channel = null;
    _frameQueue = Future<void>.value();
    if (old != null && old != socket) {
      old.close();
    }
    socket.listen(
      (data) {
        _frameQueue = _frameQueue
            .then((_) => _onSocketData(socket, data))
            .catchError((Object error) async {
          await paths.log('帧处理异常: $error');
        });
      },
      onDone: () => _onSocketClosed(socket),
      onError: (_) => _onSocketClosed(socket),
      cancelOnError: true,
    );
  }

  void _onSocketClosed(WebSocket socket) {
    if (!identical(socket, _socket)) return;
    _socket = null;
    _channel = null;
    phoneOnline = false;
    peerTyping = false;
    notifyListeners();
  }

  Future<void> _onSocketData(WebSocket socket, dynamic data) async {
    if (data is! String) return;
    try {
      final decoded = jsonDecode(data);
      if (decoded is! Map) return;
      final json = decoded.map((key, value) => MapEntry(key.toString(), value));

      if (SecureChannel.isEncrypted(json)) {
        final channel = _channel;
        if (channel == null) {
          _rawSend(socket, ErrorFrame(code: 'unpaired', message: '设备未配对'));
          return;
        }
        final frameJson = await channel.open(json);
        await _onFrame(socket, WireFrame.fromJson(frameJson));
      } else {
        await _onFrame(socket, WireFrame.fromJson(json));
      }
    } on ProtocolException catch (error) {
      await paths.log('协议错误: ${error.message}');
      _rawSend(socket, ErrorFrame(code: 'protocol', message: error.message));
    } catch (error) {
      await paths.log('收到无法解析的帧: $error');
    }
  }

  Future<void> _onFrame(WebSocket socket, WireFrame frame) async {
    switch (frame) {
      case HelloFrame():
        await _handleHello(socket, frame);
      case PairRequestFrame():
        await _handlePairRequest(socket, frame);
      case MessageFrame():
        await _handleIncoming(frame.message);
      case AckFrame():
        _handleAck(frame);
      case TypingFrame():
        peerTyping = frame.typing;
        notifyListeners();
      case SyncRequestFrame():
        final found = store.after(frame.after, limit: frame.limit);
        await _send(SyncResponseFrame(
          messages: found,
          cursor: found.isEmpty ? frame.after : found.last.seq,
          hasMore: found.length >= frame.limit,
        ));
      case PingFrame():
        await _send(PongFrame());
      case CallFrame():
        onCallFrame?.call(frame);
      case WelcomeFrame() || PairOkFrame() || SyncResponseFrame() ||
          ConversationsFrame() || ErrorFrame() || PongFrame():
        await paths.log('主机不认识这个帧: ${frame.type}');
    }
  }

  Future<void> _handleHello(WebSocket socket, HelloFrame hello) async {
    final current = peer;
    if (current == null || current.deviceId != hello.deviceId) {
      _rawSend(socket, ErrorFrame(code: 'unpaired', message: '这台电脑还不认识这个设备，请重新扫码配对'));
      await socket.close();
      return;
    }
    await _deriveSession();
    phoneOnline = true;
    notifyListeners();
    await _send(WelcomeFrame(serverName: deviceName, cursor: _maxSeq));
    await _pushConversations();
  }

  Future<void> _handlePairRequest(WebSocket socket, PairRequestFrame request) async {
    final session = _pairing;
    if (session == null || session.expired || session.token != request.token) {
      _rawSend(socket, ErrorFrame(code: 'pair-failed', message: '配对码无效或已过期，请重新生成'));
      await socket.close();
      return;
    }
    final Uint8List peerKey;
    try {
      peerKey = Uint8List.fromList(base64DecodeSafe(request.devicePublicKey));
      if (peerKey.length != 32) throw const ProtocolException('设备公钥长度不对');
    } on ProtocolException catch (error) {
      _rawSend(socket, ErrorFrame(code: 'pair-failed', message: error.message));
      return;
    }
    final newPeer = Peer(
      deviceId: 'dev_${randomToken(6)}',
      name: request.deviceName.isEmpty ? '手机' : request.deviceName,
      publicKeyBase64: base64.encode(peerKey),
      pairedAt: DateTime.now().millisecondsSinceEpoch,
    );
    store.savePeer(newPeer);
    peer = newPeer;
    _sessionSecret = await deriveSessionSecret(
      identity: _identity!,
      peerPublicKey: peerKey,
    );
    _channel = SecureChannel.forHost(_sessionSecret!);
    _pairing = null;
    phoneOnline = true;

    // pair.ok 必须是明文：手机收到之后才开始加密。
    _rawSend(
      socket,
      PairOkFrame(
        deviceId: newPeer.deviceId,
        serverPublicKey: _identity!.publicKeyBase64,
        pairedAt: newPeer.pairedAt,
      ),
    );
    notifyListeners();
    await _send(WelcomeFrame(serverName: deviceName, cursor: _maxSeq));
    await _pushConversations();
    await _addOutgoing(
      SystemPayload('${newPeer.name} 已和这台电脑配对', code: 'paired'),
      chatId: 'chat',
    );
  }

  // ---------------- 收发消息 ----------------

  Future<void> _rawSend(WebSocket socket, WireFrame frame) async {
    try {
      socket.add(jsonEncode(frame.toJson()));
    } catch (_) {
      // 连接已断
    }
  }

  Future<void> _send(WireFrame frame) async {
    final socket = _socket;
    if (socket == null) return;
    final channel = _channel;
    if (channel == null) {
      await _rawSend(socket, frame);
      return;
    }
    try {
      final sealed = await channel.seal(frame.toJson());
      socket.add(jsonEncode(sealed));
    } catch (error) {
      await paths.log('发送失败: $error');
    }
  }

  Future<WhaleMessage> sendText(String text, {String? replyTo, String? chatId}) =>
      _addOutgoing(TextPayload(text), replyTo: replyTo, chatId: chatId);

  Future<WhaleMessage> sendImageFile(String filePath) async {
    final bytes = await File(filePath).readAsBytes();
    final record = await _mediaServer!.saveMedia(
      bytes,
      p.basename(filePath),
      guessMime(filePath),
    );
    return _addOutgoing(
      ImagePayload(mediaId: record.id, size: record.size, mimeType: record.mime),
    );
  }

  /// 发语音消息。
  Future<WhaleMessage> sendVoiceFile(String filePath, int durationMs) async {
    final bytes = await File(filePath).readAsBytes();
    final record = await _mediaServer!.saveMedia(
      bytes,
      p.basename(filePath),
      guessMime(filePath),
    );
    return _addOutgoing(VoicePayload(
      mediaId: record.id,
      durationMs: durationMs,
      size: bytes.length,
      mimeType: record.mime,
    ));
  }

  /// 发视频消息。时长尽量读出来，读不到就记 0。
  Future<WhaleMessage> sendVideoFile(String filePath) async {
    final bytes = await File(filePath).readAsBytes();
    final record = await _mediaServer!.saveMedia(
      bytes,
      p.basename(filePath),
      guessMime(filePath),
    );
    final duration = await _probeVideoDurationMs(filePath);
    return _addOutgoing(VideoPayload(
      mediaId: record.id,
      durationMs: duration,
      size: bytes.length,
      mimeType: record.mime,
    ));
  }

  Future<int> _probeVideoDurationMs(String filePath) async {
    try {
      final controller = VideoPlayerController.file(File(filePath));
      await controller.initialize();
      final ms = controller.value.duration.inMilliseconds;
      await controller.dispose();
      return ms;
    } catch (_) {
      return 0;
    }
  }

  Future<WhaleMessage> sendAnyFile(String filePath) async {
    final bytes = await File(filePath).readAsBytes();
    final record = await _mediaServer!.saveMedia(
      bytes,
      p.basename(filePath),
      guessMime(filePath),
    );
    return _addOutgoing(FilePayload(
      mediaId: record.id,
      name: record.name,
      size: record.size,
      mimeType: record.mime,
    ));
  }

  Future<WhaleMessage> sendSticker(String stickerId) =>
      _addOutgoing(StickerPayload(stickerId: stickerId));

  Future<WhaleMessage> sendFromDsh(String text, {String? chatId}) =>
      _addOutgoing(
        TextPayload(text.trim()),
        sender: MessageSenders.dsh,
        chatId: chatId,
      );

  Future<WhaleMessage> _addOutgoing(
    MessagePayload payload, {
    String? replyTo,
    String sender = MessageSenders.pc,
    String? chatId,
    String? reasoning,
  }) async {
    final message = WhaleMessage(
      id: newMessageId(),
      chatId: chatId ?? activeChatId,
      sender: sender,
      ts: DateTime.now().millisecondsSinceEpoch,
      seq: ++_maxSeq,
      replyTo: replyTo,
      status: MessageStatus.sent,
      payload: payload,
      reasoning: reasoning,
    );
    store.insert(message);
    store.touchConversation(message.chatId, message.ts);
    messages.add(message);
    final index = conversations.indexWhere((c) => c.id == message.chatId);
    if (index >= 0) {
      conversations[index] = conversations[index].copyWith(updatedAt: message.ts);
    }
    notifyListeners();
    await _send(MessageFrame(message));
    return message;
  }

  Future<void> _handleIncoming(WhaleMessage incoming) async {
    if (incoming.sender != MessageSenders.mobile) {
      // 自己发出去的会由服务端回显，忽略客户端重复上报。
      return;
    }
    final stored = incoming.copyWith(
      chatId: incoming.chatId.isEmpty ? 'chat' : incoming.chatId,
      seq: ++_maxSeq,
      status: MessageStatus.delivered,
    );
    store.insert(stored);
    store.touchConversation(stored.chatId, stored.ts);
    messages.add(stored);
    unread++;
    unreadByChat[stored.chatId] = (unreadByChat[stored.chatId] ?? 0) + 1;
    notifyListeners();
    await _send(MessageFrame(stored));
    await _send(AckFrame(messageId: stored.id, status: MessageStatus.delivered));
  }

  void _handleAck(AckFrame ack) {
    store.updateStatus(ack.messageId, ack.status);
    final index = messages.indexWhere((m) => m.id == ack.messageId);
    if (index >= 0) {
      messages[index] = messages[index].copyWith(status: ack.status);
    }
    notifyListeners();
  }

  Future<void> markAllRead() async {
    final pending = messages
        .where((m) => m.sender == MessageSenders.mobile && m.status != MessageStatus.read)
        .toList(growable: false);
    unread = 0;
    if (pending.isEmpty) {
      notifyListeners();
      return;
    }
    for (final message in pending) {
      store.updateStatus(message.id, MessageStatus.read);
      final index = messages.indexWhere((m) => m.id == message.id);
      if (index >= 0) {
        messages[index] = messages[index].copyWith(status: MessageStatus.read);
      }
      await _send(AckFrame(messageId: message.id, status: MessageStatus.read));
    }
    notifyListeners();
  }

  Future<void> sendCallFrame(CallFrame frame) => _send(frame);

  void sendTyping(bool typing) {
    final socket = _socket;
    if (socket == null) return;
    unawaited(_send(TypingFrame(chatId: activeChatId, typing: typing)));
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

  // ---------------- 本地 API ----------------

  List<WhaleMessage> _apiMessagesAfter(int after, String? from, String? chatId) {
    var found = messages.where((m) => m.seq > after).toList(growable: false);
    if (chatId != null && chatId.isNotEmpty) {
      found = found.where((m) => m.chatId == chatId).toList(growable: false);
    }
    if (from == null || from.isEmpty) return found;
    return found.where((m) => m.sender == from).toList(growable: false);
  }

  void _apiMarkRead(int seq) {
    for (final message in messages.where(
      (m) => m.sender == MessageSenders.mobile && m.seq <= seq && m.status != MessageStatus.read,
    )) {
      store.updateStatus(message.id, MessageStatus.read);
      final index = messages.indexWhere((m) => m.id == message.id);
      if (index >= 0) {
        messages[index] = messages[index].copyWith(status: MessageStatus.read);
      }
    }
    unread = 0;
    notifyListeners();
  }

  String mediaPathFor(String mediaId) => p.join(paths.mediaDir, mediaId);

  /// 录音等临时文件放这里。
  String get tempDir => p.join(paths.root.path, 'tmp');

  MediaRecord? mediaRecord(String mediaId) => store.getMedia(mediaId);

  @override
  void dispose() {
    _wsServer?.close(force: true);
    _mediaServer?.stop();
    _apiServer?.stop();
    store.close();
    super.dispose();
  }
}

String guessMime(String path) {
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
    '.m4a' => 'audio/mp4',
    '.mp3' => 'audio/mpeg',
    '.aac' => 'audio/aac',
    _ => 'application/octet-stream',
  };
}
