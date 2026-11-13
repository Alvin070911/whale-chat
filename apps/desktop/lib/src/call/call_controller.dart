import 'dart:async';
import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:flutter_webrtc/flutter_webrtc.dart';
import 'package:whale_protocol/whale_protocol.dart';

import '../host/host_service.dart';

enum CallState { idle, dialing, ringing, connected }

/// 1:1 语音/视频通话：局域网直连，信令走鲸聊的 call 帧。
class CallController extends ChangeNotifier {
  CallController(this.host) {
    host.onCallFrame = _onSignal;
  }

  final HostService host;

  final RTCVideoRenderer localRenderer = RTCVideoRenderer();
  final RTCVideoRenderer remoteRenderer = RTCVideoRenderer();

  RTCPeerConnection? _pc;
  MediaStream? _local;
  bool _renderersReady = false;

  CallState state = CallState.idle;
  bool video = false;
  bool muted = false;
  String? callId;
  String? pendingOfferSdp;

  bool get inCall => state != CallState.idle;
  bool get connected => state == CallState.connected;

  Future<void> _ensureRenderers() async {
    if (_renderersReady) return;
    await localRenderer.initialize();
    await remoteRenderer.initialize();
    _renderersReady = true;
  }

  Future<RTCPeerConnection> _newPeer() async {
    final pc = await createPeerConnection({
      'iceServers': <dynamic>[],
      'sdpSemantics': 'unified-plan',
    });
    pc.onIceCandidate = (candidate) {
      if (candidate.candidate == null) return;
      _send(CallSignal.ice, candidate: jsonEncode({
        'candidate': candidate.candidate,
        'sdpMid': candidate.sdpMid,
        'sdpMLineIndex': candidate.sdpMLineIndex,
      }));
    };
    pc.onTrack = (event) {
      if (event.streams.isNotEmpty) {
        remoteRenderer.srcObject = event.streams.first;
        notifyListeners();
      }
    };
    pc.onConnectionState = (value) {
      if (value == RTCPeerConnectionState.RTCPeerConnectionStateConnected) {
        state = CallState.connected;
        notifyListeners();
      }
    };
    return pc;
  }

  Future<void> startCall({required bool withVideo}) async {
    if (inCall) return;
    await _ensureRenderers();
    video = withVideo;
    state = CallState.dialing;
    callId = 'call_${DateTime.now().millisecondsSinceEpoch}';
    notifyListeners();

    try {
      _pc = await _newPeer();
      _local = await navigator.mediaDevices.getUserMedia({
        'audio': true,
        'video': withVideo ? {'facingMode': 'user'} : false,
      });
      localRenderer.srcObject = _local;
      for (final track in _local!.getTracks()) {
        await _pc!.addTrack(track, _local!);
      }
      final offer = await _pc!.createOffer();
      await _pc!.setLocalDescription(offer);
      _send(
        CallSignal.offer,
        sdp: offer.sdp,
        media: withVideo ? 'video' : 'audio',
      );
    } catch (error) {
      await _teardown();
      state = CallState.idle;
      notifyListeners();
      rethrow;
    }
  }

  void _onSignal(CallFrame frame) {
    switch (frame.signal) {
      case CallSignal.offer:
        _handleOffer(frame);
      case CallSignal.answer:
        _handleAnswer(frame);
      case CallSignal.ice:
        _handleIce(frame);
      case CallSignal.bye:
        hangup();
    }
  }

  Future<void> _handleOffer(CallFrame frame) async {
    if (inCall) {
      // 忙线，直接回 bye
      _send(CallSignal.bye, callId: frame.callId);
      return;
    }
    await _ensureRenderers();
    callId = frame.callId;
    video = frame.media == 'video';
    pendingOfferSdp = frame.sdp;
    state = CallState.ringing;
    notifyListeners();
  }

  Future<void> acceptIncoming() async {
    final sdp = pendingOfferSdp;
    final id = callId;
    if (sdp == null || id == null) return;
    try {
      _pc = await _newPeer();
      _local = await navigator.mediaDevices.getUserMedia({
        'audio': true,
        'video': video ? {'facingMode': 'user'} : false,
      });
      localRenderer.srcObject = _local;
      for (final track in _local!.getTracks()) {
        await _pc!.addTrack(track, _local!);
      }
      await _pc!.setRemoteDescription(RTCSessionDescription(sdp, 'offer'));
      final answer = await _pc!.createAnswer();
      await _pc!.setLocalDescription(answer);
      _send(CallSignal.answer, sdp: answer.sdp);
      state = CallState.connected;
      pendingOfferSdp = null;
      notifyListeners();
    } catch (_) {
      await hangup();
    }
  }

  Future<void> _handleAnswer(CallFrame frame) async {
    final pc = _pc;
    if (pc == null || frame.sdp == null) return;
    await pc.setRemoteDescription(RTCSessionDescription(frame.sdp, 'answer'));
    state = CallState.connected;
    notifyListeners();
  }

  Future<void> _handleIce(CallFrame frame) async {
    final pc = _pc;
    final raw = frame.candidate;
    if (pc == null || raw == null) return;
    try {
      final json = jsonDecode(raw) as Map<String, Object?>;
      await pc.addCandidate(RTCIceCandidate(
        json['candidate'] as String?,
        json['sdpMid'] as String?,
        json['sdpMLineIndex'] as int?,
      ));
    } catch (_) {
      // 单个 candidate 失败不影响通话
    }
  }

  Future<void> hangup() async {
    if (callId != null && state != CallState.idle) {
      _send(CallSignal.bye);
    }
    await _teardown();
    state = CallState.idle;
    callId = null;
    pendingOfferSdp = null;
    notifyListeners();
  }

  void toggleMute() {
    final tracks = _local?.getAudioTracks() ?? const <MediaStreamTrack>[];
    for (final track in tracks) {
      track.enabled = !track.enabled;
    }
    muted = !muted;
    notifyListeners();
  }

  Future<void> _teardown() async {
    await _local?.dispose();
    _local = null;
    localRenderer.srcObject = null;
    remoteRenderer.srcObject = null;
    await _pc?.close();
    _pc = null;
  }

  void _send(
    CallSignal signal, {
    String? sdp,
    String? candidate,
    String? callId,
    String? media,
  }) {
    final id = callId ?? this.callId;
    if (id == null) return;
    unawaited(host.sendCallFrame(CallFrame(
      callId: id,
      signal: signal,
      media: media ?? (video ? 'video' : 'audio'),
      sdp: sdp,
      candidate: candidate,
    )));
  }

  @override
  void dispose() {
    host.onCallFrame = null;
    unawaited(_teardown());
    localRenderer.dispose();
    remoteRenderer.dispose();
    super.dispose();
  }
}
