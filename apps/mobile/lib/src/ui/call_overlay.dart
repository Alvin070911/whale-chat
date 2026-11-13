import 'package:flutter_webrtc/flutter_webrtc.dart';
import 'package:material_ui/material_ui.dart';

import '../call/call_controller.dart';

/// 手机端通话界面：来电弹全屏卡片，通话中全屏视频。
class CallOverlay extends StatelessWidget {
  const CallOverlay({super.key, required this.call});

  final CallController call;

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: call,
      builder: (context, child) {
        if (!call.inCall) return const SizedBox.shrink();
        return Material(
          color: const Color(0xFF070B12),
          child: SafeArea(
            child: call.state == CallState.ringing
                ? _Incoming(call: call)
                : _InCall(call: call),
          ),
        );
      },
    );
  }
}

class _Incoming extends StatelessWidget {
  const _Incoming({required this.call});

  final CallController call;

  @override
  Widget build(BuildContext context) {
    return Column(
      mainAxisAlignment: MainAxisAlignment.center,
      children: [
        const Text('📞', style: TextStyle(fontSize: 64)),
        const SizedBox(height: 16),
        Text(
          call.video ? '电脑打来视频电话' : '电脑打来语音电话',
          style: const TextStyle(fontSize: 18, color: Colors.white),
        ),
        const SizedBox(height: 48),
        Row(
          mainAxisAlignment: MainAxisAlignment.spaceEvenly,
          children: [
            _Round(
              icon: Icons.call_end,
              color: Colors.redAccent,
              label: '拒绝',
              onTap: () => call.hangup(),
            ),
            _Round(
              icon: call.video ? Icons.videocam : Icons.call,
              color: Colors.green,
              label: '接听',
              onTap: () => call.acceptIncoming(),
            ),
          ],
        ),
      ],
    );
  }
}

class _InCall extends StatelessWidget {
  const _InCall({required this.call});

  final CallController call;

  @override
  Widget build(BuildContext context) {
    return Stack(
      children: [
        if (call.video)
          Positioned.fill(
            child: RTCVideoView(
              call.remoteRenderer,
              objectFit: RTCVideoViewObjectFit.RTCVideoViewObjectFitCover,
            ),
          )
        else
          const Center(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                Text('🎧', style: TextStyle(fontSize: 64)),
                SizedBox(height: 12),
                Text('通话中', style: TextStyle(color: Colors.white70)),
              ],
            ),
          ),
        if (call.video)
          Positioned(
            right: 12,
            top: 12,
            child: ClipRRect(
              borderRadius: BorderRadius.circular(10),
              child: SizedBox(
                width: 100,
                height: 140,
                child: RTCVideoView(call.localRenderer, mirror: true),
              ),
            ),
          ),
        Positioned(
          left: 0,
          right: 0,
          bottom: 32,
          child: Row(
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              _Round(
                icon: call.muted ? Icons.mic_off : Icons.mic,
                label: call.muted ? '已静音' : '静音',
                onTap: call.toggleMute,
              ),
              const SizedBox(width: 28),
              _Round(
                icon: Icons.call_end,
                color: Colors.redAccent,
                label: '挂断',
                onTap: () => call.hangup(),
              ),
            ],
          ),
        ),
        if (call.error != null)
          Positioned(
            left: 16,
            right: 16,
            top: 16,
            child: Text(
              call.error!,
              style: const TextStyle(color: Colors.redAccent, fontSize: 12),
            ),
          ),
      ],
    );
  }
}

class _Round extends StatelessWidget {
  const _Round({
    required this.icon,
    required this.label,
    required this.onTap,
    this.color,
  });

  final IconData icon;
  final String label;
  final VoidCallback onTap;
  final Color? color;

  @override
  Widget build(BuildContext context) {
    return Column(
      mainAxisSize: MainAxisSize.min,
      children: [
        Material(
          color: color ?? Colors.white24,
          shape: const CircleBorder(),
          child: InkWell(
            customBorder: const CircleBorder(),
            onTap: onTap,
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Icon(icon, color: Colors.white, size: 26),
            ),
          ),
        ),
        const SizedBox(height: 8),
        Text(label, style: const TextStyle(fontSize: 12, color: Colors.white70)),
      ],
    );
  }
}
