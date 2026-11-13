import 'package:material_ui/material_ui.dart';
import 'package:video_player/video_player.dart';

import '../theme.dart';

/// 手机端图片查看：双指缩放 + 保存。
class MobileImageViewerPage extends StatelessWidget {
  const MobileImageViewerPage({
    super.key,
    required this.url,
    required this.headers,
    required this.title,
    required this.onSave,
  });

  final String url;
  final Map<String, String> headers;
  final String title;
  final Future<void> Function() onSave;

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: Colors.black,
      appBar: AppBar(
        backgroundColor: Colors.black,
        title: Text(title, style: const TextStyle(fontSize: 14)),
        actions: [
          IconButton(
            tooltip: '保存',
            onPressed: () async {
              await onSave();
              if (context.mounted) {
                ScaffoldMessenger.of(context).showSnackBar(
                  const SnackBar(content: Text('已保存')),
                );
              }
            },
            icon: const Icon(Icons.download_outlined),
          ),
        ],
      ),
      body: InteractiveViewer(
        minScale: 0.5,
        maxScale: 6,
        child: Center(
          child: Image.network(
            url,
            headers: headers,
            fit: BoxFit.contain,
            loadingBuilder: (context, child, progress) => progress == null
                ? child
                : const Center(child: CircularProgressIndicator()),
            errorBuilder: (context, error, stack) => const Text(
              '图片加载失败',
              style: TextStyle(color: Colors.white70),
            ),
          ),
        ),
      ),
    );
  }
}

/// 手机端视频播放。
class MobileVideoViewerPage extends StatefulWidget {
  const MobileVideoViewerPage({
    super.key,
    required this.url,
    required this.headers,
    required this.title,
    required this.onSave,
  });

  final String url;
  final Map<String, String> headers;
  final String title;
  final Future<void> Function() onSave;

  @override
  State<MobileVideoViewerPage> createState() => _MobileVideoViewerPageState();
}

class _MobileVideoViewerPageState extends State<MobileVideoViewerPage> {
  VideoPlayerController? _controller;
  String? _error;

  @override
  void initState() {
    super.initState();
    _init();
  }

  Future<void> _init() async {
    try {
      final controller = VideoPlayerController.networkUrl(
        Uri.parse(widget.url),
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
          IconButton(
            tooltip: '保存',
            onPressed: () async {
              await widget.onSave();
              if (context.mounted) {
                ScaffoldMessenger.of(context).showSnackBar(
                  const SnackBar(content: Text('已保存')),
                );
              }
            },
            icon: const Icon(Icons.download_outlined),
          ),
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
                          size: 40,
                        ),
                      ),
                    ],
                  ),
      ),
    );
  }
}
