import 'dart:convert';
import 'dart:typed_data';

import 'errors.dart';

/// 单个二进制分片的数据上限（64 KiB），WebSocket 上稳妥的尺寸。
const int kChunkSize = 64 * 1024;

/// 单个传输（一次图片/语音/视频/文件）允许的最大字节数。
const int kMaxTransferBytes = 512 * 1024 * 1024;

const int _magic = 0x57; // 'W'
const int _headerLengthBytes = 2;
const int _prefixLength = 1 + _headerLengthBytes;

/// 一个二进制分片：头 + 数据。
///
/// 线上布局：`[magic:1][headerLength:2 BE][header:utf8 JSON][data]`，
/// 头是 `{"t":"<transferId>","i":<index>,"n":<total>}`。
class MediaChunk {
  const MediaChunk({
    required this.transferId,
    required this.index,
    required this.total,
    required this.data,
  });

  final String transferId;
  final int index;
  final int total;
  final Uint8List data;

  bool get isLast => index == total - 1;

  /// 编码成一个 WebSocket 二进制帧。
  Uint8List encode() {
    final header = utf8.encode(
      jsonEncode({'t': transferId, 'i': index, 'n': total}),
    );
    if (header.length > 0xFFFF) {
      throw const ProtocolException('分片头过长', field: 'header');
    }
    final buffer = Uint8List(_prefixLength + header.length + data.length);
    final view = ByteData.view(buffer.buffer);
    buffer[0] = _magic;
    view.setUint16(1, header.length, Endian.big);
    buffer.setRange(_prefixLength, _prefixLength + header.length, header);
    buffer.setRange(
      _prefixLength + header.length,
      buffer.length,
      data,
    );
    return buffer;
  }

  /// 从一个 WebSocket 二进制帧解出分片。
  static MediaChunk decode(Uint8List frame) {
    if (frame.length < _prefixLength) {
      throw const ProtocolException('分片太短', field: 'chunk');
    }
    if (frame[0] != _magic) {
      throw const ProtocolException('分片魔数不匹配', field: 'chunk');
    }
    final view = ByteData.view(frame.buffer, frame.offsetInBytes, frame.length);
    final headerLength = view.getUint16(1, Endian.big);
    if (_prefixLength + headerLength > frame.length) {
      throw const ProtocolException('分片头越界', field: 'chunk');
    }
    final Map<String, Object?> header;
    try {
      final decoded = jsonDecode(
        utf8.decode(
          frame.sublist(_prefixLength, _prefixLength + headerLength),
        ),
      );
      if (decoded is! Map) {
        throw const ProtocolException('分片头不是对象', field: 'chunk');
      }
      header = decoded.map((key, value) => MapEntry(key.toString(), value));
    } on FormatException catch (error) {
      throw ProtocolException('分片头 JSON 损坏: ${error.message}', field: 'chunk');
    }
    final transferId = header['t'];
    final index = header['i'];
    final total = header['n'];
    if (transferId is! String || transferId.isEmpty) {
      throw const ProtocolException('分片头缺少 t', field: 'chunk');
    }
    if (index is! int || total is! int || total <= 0 || index < 0 || index >= total) {
      throw const ProtocolException('分片头 i/n 非法', field: 'chunk');
    }
    return MediaChunk(
      transferId: transferId,
      index: index,
      total: total,
      data: Uint8List.sublistView(frame, _prefixLength + headerLength),
    );
  }

  @override
  String toString() => 'MediaChunk($transferId, $index/$total, ${data.length}B)';
}

/// 把一个内存里的媒体拆成可直接发送的分片。
List<MediaChunk> splitMedia({
  required String transferId,
  required Uint8List data,
  int chunkSize = kChunkSize,
}) {
  if (transferId.trim().isEmpty) {
    throw const ProtocolException('transferId 不能为空', field: 'transferId');
  }
  if (chunkSize <= 0) {
    throw const ProtocolException('chunkSize 必须大于 0', field: 'chunkSize');
  }
  if (data.length > kMaxTransferBytes) {
    throw const ProtocolException('单次传输超过上限', field: 'data');
  }
  final total = data.isEmpty ? 1 : (data.length + chunkSize - 1) ~/ chunkSize;
  return List<MediaChunk>.generate(total, (index) {
    final start = index * chunkSize;
    final end = start + chunkSize > data.length ? data.length : start + chunkSize;
    return MediaChunk(
      transferId: transferId,
      index: index,
      total: total,
      data: Uint8List.sublistView(data, start, end),
    );
  }, growable: false);
}

class _InFlight {
  _InFlight(this.total) : parts = List<Uint8List?>.filled(total, null);

  final int total;
  final List<Uint8List?> parts;
  int received = 0;

  bool get isComplete => received == total;

  Uint8List assemble() {
    var length = 0;
    for (final part in parts) {
      length += part!.length;
    }
    final out = Uint8List(length);
    var offset = 0;
    for (final part in parts) {
      out.setRange(offset, offset + part!.length, part);
      offset += part.length;
    }
    return out;
  }
}

/// 接收端把分片拼回完整数据。支持乱序、重复（重复直接忽略）与多路并发。
class ChunkAssembler {
  ChunkAssembler({this.maxInFlight = 8});

  /// 同时进行的传输数量上限，防止对端刷爆内存。
  final int maxInFlight;

  final Map<String, _InFlight> _transfers = {};

  /// 正在拼接收的传输 id。
  Iterable<String> get pending => _transfers.keys;

  /// 喂入一个分片；拼齐时返回完整数据，否则返回 null。
  Uint8List? add(MediaChunk chunk) {
    var transfer = _transfers[chunk.transferId];
    if (transfer == null) {
      if (_transfers.length >= maxInFlight) {
        throw const ProtocolException('并发传输过多', field: 'transferId');
      }
      transfer = _InFlight(chunk.total);
      _transfers[chunk.transferId] = transfer;
    } else if (transfer.total != chunk.total) {
      throw const ProtocolException('分片总数前后不一致', field: 'total');
    }
    if (transfer.parts[chunk.index] != null) {
      // 重复分片：忽略，等待其余。
      return null;
    }
    transfer.parts[chunk.index] = Uint8List.fromList(chunk.data);
    transfer.received += 1;
    if (!transfer.isComplete) return null;
    final assembled = transfer.assemble();
    _transfers.remove(chunk.transferId);
    return assembled;
  }

  /// 直接喂原始 WebSocket 二进制帧。
  Uint8List? addFrame(Uint8List frame) => add(MediaChunk.decode(frame));

  /// 放弃某个传输（对端取消 / 超时）。
  void cancel(String transferId) {
    _transfers.remove(transferId);
  }

  void clear() => _transfers.clear();
}
