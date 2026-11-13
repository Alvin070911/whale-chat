import 'dart:io';

import 'package:material_ui/material_ui.dart';
import 'package:video_player/video_player.dart';

import '../theme.dart';

/// 应用内图片查看器：可缩放、可另存。
class ImageViewerPage extends StatelessWidget {
  const ImageViewerPage({
    super.key,
    required this.image,
    required this.title,
    this.onSave,
  });

  final ImageProvider image;
  final String title;
  final Future<void> Function()? onSave;

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: Colors.black,
      appBar: AppBar(
        backgroundColor: Colors.black,
        title: Text(title, style: const TextStyle(fontSize: 14)),
        actions: [
          if (onSave != null)
            TextButton.icon(
              onPressed: () async {
                await onSave!();
                if (context.mounted) {
                  ScaffoldMessenger.of(context).showSnackBar(
                    const SnackBar(content: Text('已保存')),
                  );
                }
              },
              icon: const Icon(Icons.download_outlined, size: 18),
              label: const Text('保存'),
            ),
          const SizedBox(width: 8),
        ],
      ),
      body: InteractiveViewer(
        minScale: 0.5,
        maxScale: 6,
        child: Center(
          child: Image(
            image: image,
            fit: BoxFit.contain,
            errorBuilder: (context, error, stack) => const Text(
              '图片已丢失',
              style: TextStyle(color: Colors.white70),
            ),
          ),
        ),
      ),
    );
  }
}

/// 应用内视频播放器：本地文件或带鉴权的局域网地址都能放。
class VideoViewerPage extends StatefulWidget {
  const VideoViewerPage({
    super.key,
    required this.title,
    this.filePath,
    this.url,
    this.headers = const {},
    this.onSave,
  });

  final String title;
  final String? filePath;
  final String? url;
  final Map<String, String> headers;
  final Future<void> Function()? onSave;

  @override
  State<VideoViewerPage> createState() => _VideoViewerPageState();
}

class _VideoViewerPageState extends State<VideoViewerPage> {
  VideoPlayerController? _controller;
  String? _error;

  @override
  void initState() {
    super.initState();
    _init();
  }

  Future<void> _init() async {
    try {
      final path = widget.filePath;
      final url = widget.url;
      final controller = path != null
          ? VideoPlayerController.file(File(path))
          : VideoPlayerController.networkUrl(
              Uri.parse(url!),
              httpHeaders: widget.headers,
            );
      await controller.initialize();
      await controller.play();
      if (!mounted) {
        await controller.dispose();
        return;
      }
      setState(() => _controller = controller);
    } catch (error) {
      if (mounted) setState(() => _error = '$error');
    }
  }

  @override
  void dispose() {
    _controller?.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final controller = _controller;
    return Scaffold(
      backgroundColor: Colors.black,
      appBar: AppBar(
        backgroundColor: Colors.black,
        title: Text(widget.title, style: const TextStyle(fontSize: 14)),
        actions: [
          if (controller != null)
            IconButton(
              tooltip: '全屏',
              onPressed: () {
                Navigator.of(context).push(
                  MaterialPageRoute<void>(
                    builder: (context) => _FullscreenVideo(controller: controller),
                  ),
                );
              },
              icon: const Icon(Icons.open_in_full, size: 18),
            ),
          if (widget.onSave != null)
            TextButton.icon(
              onPressed: () async {
                await widget.onSave!();
                if (context.mounted) {
                  ScaffoldMessenger.of(context).showSnackBar(
                    const SnackBar(content: Text('已保存')),
                  );
                }
              },
              icon: const Icon(Icons.download_outlined, size: 18),
              label: const Text('保存'),
            ),
          const SizedBox(width: 8),
        ],
      ),
      body: Center(
        child: _error != null
            ? Text('播放失败：$_error', style: const TextStyle(color: Colors.white70))
            : controller == null
                ? const CircularProgressIndicator()
                : Column(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      AspectRatio(
                        aspectRatio: controller.value.aspectRatio == 0
                            ? 16 / 9
                            : controller.value.aspectRatio,
                        child: VideoPlayer(controller),
                      ),
                      const SizedBox(height: 12),
                      VideoProgressIndicator(
                        controller,
                        allowScrubbing: true,
                        colors: const VideoProgressColors(
                          playedColor: WhaleColors.primary,
                          bufferedColor: Colors.white24,
                          backgroundColor: Colors.white10,
                        ),
                      ),
                      const SizedBox(height: 8),
                      Row(
                        mainAxisAlignment: MainAxisAlignment.center,
                        children: [
                          IconButton(
                            onPressed: () {
                              controller.value.isPlaying
                                  ? controller.pause()
                                  : controller.play();
                              setState(() {});
                            },
                            icon: Icon(
                              controller.value.isPlaying
                                  ? Icons.pause_circle_filled
                                  : Icons.play_circle_filled,
                              color: Colors.white,
                              size: 34,
                            ),
                          ),
                          const SizedBox(width: 8),
                          Text(
                            _duration(controller.value.position),
                            style: const TextStyle(color: Colors.white70),
                          ),
                          const Text(' / ', style: TextStyle(color: Colors.white38)),
                          Text(
                            _duration(controller.value.duration),
                            style: const TextStyle(color: Colors.white70),
                          ),
                        ],
                      ),
                    ],
                  ),
      ),
    );
  }

  static String _duration(Duration d) {
    final minutes = d.inMinutes.remainder(60).toString().padLeft(2, '0');
    final seconds = d.inSeconds.remainder(60).toString().padLeft(2, '0');
    return d.inHours > 0 ? '${d.inHours}:$minutes:$seconds' : '$minutes:$seconds';
  }
}

class _FullscreenVideo extends StatelessWidget {
  const _FullscreenVideo({required this.controller});

  final VideoPlayerController controller;

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: Colors.black,
      body: GestureDetector(
        onTap: () => Navigator.of(context).pop(),
        child: Center(
          child: AspectRatio(
            aspectRatio: controller.value.aspectRatio == 0
                ? 16 / 9
                : controller.value.aspectRatio,
            child: VideoPlayer(controller),
          ),
        ),
      ),
    );
  }
}
