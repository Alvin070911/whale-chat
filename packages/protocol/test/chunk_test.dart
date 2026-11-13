import 'dart:typed_data';

import 'package:test/test.dart';
import 'package:whale_protocol/whale_protocol.dart';

Uint8List _bytes(int length) =>
    Uint8List.fromList(List<int>.generate(length, (i) => i % 256));

void main() {
  group('MediaChunk', () {
    test('编码后能解回', () {
      final chunk = MediaChunk(
        transferId: 't-1',
        index: 1,
        total: 3,
        data: _bytes(10),
      );
      final decoded = MediaChunk.decode(chunk.encode());
      expect(decoded.transferId, 't-1');
      expect(decoded.index, 1);
      expect(decoded.total, 3);
      expect(decoded.data, chunk.data);
    });

    test('魔数不对拒绝', () {
      final frame = MediaChunk(
        transferId: 't-1',
        index: 0,
        total: 1,
        data: _bytes(4),
      ).encode();
      frame[0] = 0x00;
      expect(() => MediaChunk.decode(frame), throwsA(isA<ProtocolException>()));
    });

    test('截断的帧拒绝', () {
      expect(
        () => MediaChunk.decode(Uint8List.fromList([0x57])),
        throwsA(isA<ProtocolException>()),
      );
    });
  });

  group('分片与重组', () {
    test('64KiB 分片把 200KB 切成 4 片', () {
      final data = _bytes(200 * 1024);
      final chunks = splitMedia(transferId: 't-2', data: data);
      expect(chunks, hasLength(4));
      expect(chunks.map((c) => c.data.length).reduce((a, b) => a + b), 200 * 1024);
      expect(chunks.last.isLast, isTrue);
    });

    test('乱序重组还原原始数据', () {
      final data = _bytes(150 * 1024);
      final chunks = splitMedia(transferId: 't-3', data: data, chunkSize: 32 * 1024);
      final assembler = ChunkAssembler();
      Uint8List? result;
      for (final chunk in chunks.reversed) {
        result = assembler.addFrame(chunk.encode());
      }
      expect(result, isNotNull);
      expect(result, equals(data));
      expect(assembler.pending, isEmpty);
    });

    test('重复分片被忽略', () {
      final data = _bytes(100);
      final chunks = splitMedia(transferId: 't-4', data: data, chunkSize: 40);
      final assembler = ChunkAssembler();
      expect(assembler.add(chunks[0]), isNull);
      expect(assembler.add(chunks[0]), isNull);
      expect(assembler.add(chunks[1]), isNull);
      expect(assembler.add(chunks[2]), equals(data));
    });

    test('分片总数不一致报错', () {
      final assembler = ChunkAssembler();
      assembler.add(MediaChunk(transferId: 't-5', index: 0, total: 2, data: _bytes(4)));
      expect(
        () => assembler.add(
          MediaChunk(transferId: 't-5', index: 1, total: 3, data: _bytes(4)),
        ),
        throwsA(isA<ProtocolException>()),
      );
    });

    test('并发传输上限', () {
      final assembler = ChunkAssembler(maxInFlight: 1);
      assembler.add(MediaChunk(transferId: 'a', index: 0, total: 2, data: _bytes(2)));
      expect(
        () => assembler.add(
          MediaChunk(transferId: 'b', index: 0, total: 2, data: _bytes(2)),
        ),
        throwsA(isA<ProtocolException>()),
      );
      assembler.cancel('a');
      expect(assembler.pending, isEmpty);
    });

    test('空数据也能走通一片', () {
      final chunks = splitMedia(transferId: 't-6', data: Uint8List(0));
      expect(chunks, hasLength(1));
      expect(chunks.single.data, isEmpty);
    });
  });
}
