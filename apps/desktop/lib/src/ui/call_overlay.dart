import 'package:flutter_webrtc/flutter_webrtc.dart';
import 'package:material_ui/material_ui.dart';

import '../call/call_controller.dart';
import '../theme.dart';

/// 通话浮层：来电、呼叫中、通话中都用它。
class CallOverlay extends StatelessWidget {
  const CallOverlay({super.key, required this.call});

  final CallController call;

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: call,
      builder: (context, child) {
        if (!call.inCall) return const SizedBox.shrink();
        return Positioned.fill(
          child: ColoredBox(
            color: Colors.black54,
            child: Center(
              child: call.state == CallState.ringing
                  ? _IncomingCard(call: call)
                  : _CallCard(call: call),
            ),
          ),
        );
      },
    );
  }
}

class _IncomingCard extends StatelessWidget {
  const _IncomingCard({required this.call});

  final CallController call;

  @override
  Widget build(BuildContext context) {
    return Container(
      width: 320,
      padding: const EdgeInsets.all(24),
      decoration: BoxDecoration(
        color: WhaleColors.card,
        borderRadius: BorderRadius.circular(18),
        border: Border.all(color: WhaleColors.line),
      ),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          const Text('📞', style: TextStyle(fontSize: 44)),
          const SizedBox(height: 12),
          Text(
            '手机来电',
            style: const TextStyle(fontSize: 18, color: WhaleColors.textPrimary),
          ),
          const SizedBox(height: 4),
          Text(
            call.video ? '视频通话' : '语音通话',
            style: const TextStyle(fontSize: 12, color: WhaleColors.textMuted),
          ),
          const SizedBox(height: 20),
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceEvenly,
            children: [
              FilledButton.tonal(
                onPressed: () => call.hangup(),
                child: const Text('拒绝'),
              ),
              FilledButton(
                onPressed: () => call.acceptIncoming(),
                child: const Text('接听'),
              ),
            ],
          ),
        ],
      ),
    );
  }
}

class _CallCard extends StatelessWidget {
  const _CallCard({required this.call});

  final CallController call;

  @override
  Widget build(BuildContext context) {
    return Container(
      width: 640,
      height: 420,
      decoration: BoxDecoration(
        color: const Color(0xFF0A0F18),
        borderRadius: BorderRadius.circular(18),
        border: Border.all(color: WhaleColors.line),
      ),
      clipBehavior: Clip.antiAlias,
      child: Stack(
        children: [
          if (call.video)
            Positioned.fill(
              child: RTCVideoView(
                call.remoteRenderer,
                mirror: false,
                objectFit: RTCVideoViewObjectFit.RTCVideoViewObjectFitCover,
              ),
            )
          else
            const Center(
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Text('🎧', style: TextStyle(fontSize: 56)),
                  SizedBox(height: 10),
                  Text('语音通话中', style: TextStyle(color: Colors.white70)),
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
                  width: 160,
                  height: 110,
                  child: RTCVideoView(call.localRenderer, mirror: true),
                ),
              ),
            ),
          Positioned(
            left: 0,
            right: 0,
            bottom: 16,
            child: Row(
              mainAxisAlignment: MainAxisAlignment.center,
              children: [
                _RoundButton(
                  icon: call.muted ? Icons.mic_off : Icons.mic,
                  label: call.muted ? '已静音' : '静音',
                  onTap: call.toggleMute,
                ),
                const SizedBox(width: 20),
                _RoundButton(
                  icon: Icons.call_end,
                  label: '挂断',
                  color: Colors.redAccent,
                  onTap: () => call.hangup(),
                ),
              ],
            ),
          ),
          Positioned(
            left: 14,
            top: 14,
            child: Text(
              call.state == CallState.dialing ? '正在呼叫…' : '通话中',
              style: const TextStyle(color: Colors.white70, fontSize: 12),
            ),
          ),
        ],
      ),
    );
  }
}

class _RoundButton extends StatelessWidget {
  const _RoundButton({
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
              padding: const EdgeInsets.all(12),
              child: Icon(icon, color: Colors.white, size: 22),
            ),
          ),
        ),
        const SizedBox(height: 6),
        Text(label, style: const TextStyle(fontSize: 11, color: Colors.white70)),
      ],
    );
  }
}
