import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:crypto/crypto.dart';
import 'package:path/path.dart' as p;

import '../data/message_store.dart';

/// 47801：媒体上传 / 下载。
///
/// 认证用配对时算出的会话密钥（base64）当 Bearer token，只有已配对设备能传能下。
class MediaHttpServer {
  MediaHttpServer({
    required this.store,
    required this.mediaDir,
    required this.authorize,
  });

  final MessageStore store;
  final String mediaDir;

  /// 返回 true 表示这次请求来自已配对设备。
  final bool Function(HttpHeaders headers) authorize;

  HttpServer? _server;

  int get port => _server?.port ?? 0;

  Future<void> start(int port) async {
    final server = await HttpServer.bind(InternetAddress.anyIPv4, port);
    _server = server;
    server.listen(_handle);
  }

  Future<void> stop() async {
    await _server?.close(force: true);
    _server = null;
  }

  Future<void> _handle(HttpRequest request) async {
    final response = request.response;
    try {
      if (request.uri.path == '/ping') {
        response.statusCode = 200;
        response.write('whalechat-media');
        await response.close();
        return;
      }
      if (!authorize(request.headers)) {
        response.statusCode = HttpStatus.unauthorized;
        await response.close();
        return;
      }

      if (request.method == 'POST' && request.uri.path == '/upload') {
        final name = request.uri.queryParameters['name'] ?? 'file';
        final mime = request.uri.queryParameters['mime'] ?? 'application/octet-stream';
        final builder = BytesBuilder(copy: false);
        await for (final chunk in request) {
          builder.add(chunk);
        }
        final bytes = builder.takeBytes();
        final record = await saveMedia(bytes, name, mime);
        response.statusCode = 200;
        response.headers.contentType = ContentType.json;
        response.write(jsonEncode({'id': record.id, 'size': record.size, 'name': record.name}));
        await response.close();
        return;
      }

      if (request.method == 'GET' && request.uri.pathSegments.isNotEmpty &&
          request.uri.pathSegments.first == 'media') {
        final id = request.uri.pathSegments.last;
        final record = store.getMedia(id);
        final file = File(p.join(mediaDir, id));
        if (record == null || !file.existsSync()) {
          response.statusCode = HttpStatus.notFound;
          await response.close();
          return;
        }
        response.statusCode = 200;
        response.headers.contentType = ContentType.parse(record.mime);
        response.headers.set('Content-Disposition', 'inline; filename="${record.name}"');
        response.contentLength = file.lengthSync();
        await response.addStream(file.openRead());
        await response.close();
        return;
      }

      response.statusCode = HttpStatus.notFound;
      await response.close();
    } catch (error) {
      try {
        response.statusCode = HttpStatus.internalServerError;
        response.write('$error');
        await response.close();
      } catch (_) {
        // 连接已断开
      }
    }
  }

  Future<MediaRecord> saveMedia(Uint8List bytes, String name, String mime) async {
    final id = sha256Hex(bytes);
    final file = File(p.join(mediaDir, id));
    if (!file.existsSync()) {
      await file.writeAsBytes(bytes, flush: true);
    }
    final record = MediaRecord(id: id, name: name, mime: mime, size: bytes.length);
    store.saveMedia(record);
    return record;
  }
}

/// sha256 十六进制，用于媒体内容寻址（同内容只存一份）。
String sha256Hex(Uint8List bytes) => sha256.convert(bytes).toString();
