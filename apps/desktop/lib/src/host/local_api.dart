import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:whale_protocol/whale_protocol.dart';

/// 47802：只给本机进程（DSH 插件）用的 HTTP API。
///
/// 只绑 127.0.0.1，不对外网开放。接口：
/// - `GET  /health`                     服务与手机在线状态
/// - `GET  /messages?after=&from=&wait=` 增量拉取（`wait` 秒内长轮询）
/// - `POST /send   {"text": "..."}`      以 DSH 身份发一条消息给手机
/// - `POST /read   {"seq": 12}`          标记已读
class LocalApiServer {
  LocalApiServer({
    required this.health,
    required this.sendText,
    required this.messagesAfter,
    required this.markRead,
  });

  final Map<String, Object?> Function() health;
  final Future<WhaleMessage> Function(String text) sendText;
  final List<WhaleMessage> Function(int after, String? from) messagesAfter;
  final void Function(int seq) markRead;

  HttpServer? _server;

  int get port => _server?.port ?? 0;

  Future<void> start(int port) async {
    final server = await HttpServer.bind(InternetAddress.loopbackIPv4, port);
    _server = server;
    server.listen(_handle);
  }

  Future<void> stop() async {
    await _server?.close(force: true);
    _server = null;
  }

  Future<void> _handle(HttpRequest request) async {
    final response = request.response;
    response.headers.contentType = ContentType.json;
    try {
      final path = request.uri.path;

      if (request.method == 'GET' && (path == '/' || path == '/health')) {
        _json(response, 200, health());
        return;
      }

      if (request.method == 'GET' && path == '/messages') {
        final after = int.tryParse(request.uri.queryParameters['after'] ?? '') ?? 0;
        final from = request.uri.queryParameters['from'];
        final waitSeconds = int.tryParse(request.uri.queryParameters['wait'] ?? '') ?? 0;
        final deadline = DateTime.now().add(Duration(seconds: waitSeconds.clamp(0, 30)));
        var found = messagesAfter(after, from);
        while (found.isEmpty && DateTime.now().isBefore(deadline)) {
          await Future<void>.delayed(const Duration(milliseconds: 300));
          found = messagesAfter(after, from);
        }
        _json(response, 200, {
          'messages': found.map((m) => m.toJson()).toList(growable: false),
          'cursor': found.isEmpty ? after : found.last.seq,
        });
        return;
      }

      if (request.method == 'POST' && path == '/send') {
        final body = await _readJson(request);
        final text = body['text'];
        if (text is! String || text.trim().isEmpty) {
          _json(response, 400, {'error': 'text 不能为空'});
          return;
        }
        final message = await sendText(text.trim());
        _json(response, 200, {'message': message.toJson()});
        return;
      }

      if (request.method == 'POST' && path == '/read') {
        final body = await _readJson(request);
        final seq = body['seq'];
        if (seq is! int) {
          _json(response, 400, {'error': 'seq 应为整数'});
          return;
        }
        markRead(seq);
        _json(response, 200, {'ok': true});
        return;
      }

      _json(response, 404, {'error': 'not found'});
    } catch (error) {
      try {
        _json(response, 500, {'error': '$error'});
      } catch (_) {
        // 连接已断
      }
    }
  }

  Future<Map<String, Object?>> _readJson(HttpRequest request) async {
    final text = await utf8.decoder.bind(request).join();
    if (text.trim().isEmpty) return const {};
    final decoded = jsonDecode(text);
    if (decoded is! Map) {
      throw const ProtocolException('请求体应为 JSON 对象');
    }
    return decoded.map((key, value) => MapEntry(key.toString(), value));
  }

  void _json(HttpResponse response, int status, Map<String, Object?> body) {
    response.statusCode = status;
    response.write(jsonEncode(body));
    response.close();
  }
}
