import { useEffect, useRef, useState } from "react";
import { api } from "../api";
import { MicIcon, MicOffIcon, PhoneIcon, PhoneOffIcon, VideoIcon } from "../Icons";

export interface CallSession {
  callId: string;
  media: "audio" | "video";
  role: "caller" | "callee";
  offerSdp?: string;
  answerSdp?: string;
  candidates: string[];
  /** 对端音频流（连上之后由 App 塞进来） */
  remoteStream?: MediaStream;
}

export default function CallOverlay({
  session,
  onEnd,
  onToast,
}: {
  session: CallSession;
  onEnd: () => void;
  onToast: (text: string) => void;
}) {
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const localRef = useRef<HTMLVideoElement | null>(null);
  const remoteRef = useRef<HTMLVideoElement | null>(null);
  const appliedAnswer = useRef(false);
  const answeredRef = useRef(false);
  const appliedCandidates = useRef(0);
  const started = useRef(false);
  const endedRef = useRef(false);

  const [status, setStatus] = useState(session.role === "caller" ? "正在呼叫…" : "接通中…");
  const [muted, setMuted] = useState(false);
  const [cameraOn, setCameraOn] = useState(session.media === "video");
  const [connected, setConnected] = useState(false);
  // 被叫方：必须用户按了「接听」才应答，否则一有来电就自动接通
  const [accepted, setAccepted] = useState(session.role === "caller");

  const hangup = (notify = true) => {
    if (endedRef.current) return;
    endedRef.current = true;
    if (notify) {
      api.call({ callId: session.callId, signal: "bye", media: session.media }).catch(() => undefined);
    }
    pcRef.current?.close();
    localStreamRef.current?.getTracks().forEach((track) => track.stop());
    onEnd();
  };

  useEffect(() => {
    if (started.current) return;
    started.current = true;

    (async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: true,
          video: session.media === "video" ? { width: 1280, height: 720 } : false,
        });
        localStreamRef.current = stream;
        if (localRef.current) {
          localRef.current.srcObject = stream;
          void localRef.current.play().catch(() => undefined);
        }
        const pc = new RTCPeerConnection({ iceServers: [] });
        pcRef.current = pc;
        stream.getTracks().forEach((track) => pc.addTrack(track, stream));

        pc.onicecandidate = (event) => {
          if (!event.candidate) return;
          api
            .call({
              callId: session.callId,
              signal: "ice",
              media: session.media,
              candidate: event.candidate.candidate,
            })
            .catch(() => undefined);
        };
        pc.ontrack = (event) => {
          if (remoteRef.current) {
            remoteRef.current.srcObject = event.streams[0] ?? new MediaStream([event.track]);
            void remoteRef.current.play().catch(() => undefined);
          }
          setConnected(true);
          setStatus("已接通");
        };
        pc.onconnectionstatechange = () => {
          if (pc.connectionState === "connected") {
            setConnected(true);
            setStatus("已接通");
          }
          if (pc.connectionState === "failed") {
            setStatus("连接失败");
          }
          if (pc.connectionState === "disconnected") {
            setStatus("信号不太好…");
          }
        };

        if (session.role === "caller") {
          const offer = await pc.createOffer();
          await pc.setLocalDescription(offer);
          await api.call({
            callId: session.callId,
            signal: "offer",
            media: session.media,
            sdp: offer.sdp,
          });
        } else {
          await pc.setRemoteDescription({ type: "offer", sdp: session.offerSdp ?? "" });
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          await api.call({
            callId: session.callId,
            signal: "answer",
            media: session.media,
            sdp: answer.sdp,
          });
          setStatus("已接听，正在建立连接…");
        }
      } catch (error) {
        onToast(error instanceof Error ? error.message : "通话启动失败");
        hangup(false);
      }
    })();

    return () => {
      pcRef.current?.close();
      localStreamRef.current?.getTracks().forEach((track) => track.stop());
    };
  }, []);
  useEffect(() => {
    const pc = pcRef.current;
    if (!pc || session.role !== "caller" || !session.answerSdp || appliedAnswer.current) return;
    appliedAnswer.current = true;
    pc.setRemoteDescription({ type: "answer", sdp: session.answerSdp })
      .then(() => setStatus("已接通"))
      .catch(() => setStatus("接通失败"));
  }, [session.answerSdp]);

  useEffect(() => {
    const pc = pcRef.current;
    if (!pc) return;
    for (let index = appliedCandidates.current; index < session.candidates.length; index += 1) {
      const candidate = session.candidates[index];
      if (candidate) {
        pc.addIceCandidate({ candidate, sdpMLineIndex: 0 }).catch(() => undefined);
      }
    }
    appliedCandidates.current = session.candidates.length;
  }, [session.candidates.length]);

  // 被叫方：用户点了「接听」才应答（不重建 peer）
  useEffect(() => {
    const pc = pcRef.current;
    if (!pc || session.role !== "callee" || !accepted || answeredRef.current) return;
    answeredRef.current = true;
    (async () => {
      try {
        await pc.setRemoteDescription({ type: "offer", sdp: session.offerSdp ?? "" });
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        await api.call({ callId: session.callId, signal: "answer", media: session.media, sdp: answer.sdp });
        setStatus("已接听，正在建立连接…");
      } catch {
        setStatus("接听失败");
      }
    })();
  }, [accepted]);

  const toggleMute = () => {
    const next = !muted;
    setMuted(next);
    localStreamRef.current?.getAudioTracks().forEach((track) => (track.enabled = !next));
  };

  const toggleCamera = () => {
    const next = !cameraOn;
    setCameraOn(next);
    localStreamRef.current?.getVideoTracks().forEach((track) => (track.enabled = next));
  };

  return (
    <div className="call-layer">
      <div className="call-stage">
        <video ref={remoteRef} className="call-remote" autoPlay playsInline />
        {session.media === "video" && (
          <div className="call-local">
            <video ref={localRef} autoPlay playsInline muted />
          </div>
        )}
        <div className="call-info">
          <div className="who">{session.media === "video" ? "视频通话" : "语音通话"}</div>
          <div className="state">{connected ? "已接通 · " + status : status}</div>
        </div>
      </div>
      <div className="call-controls">
        {!accepted && (
          <button
            className="call-btn accept"
            title="接听"
            onClick={() => setAccepted(true)}
          >
            <PhoneIcon size={20} />
          </button>
        )}
        <button className="call-btn" onClick={toggleMute} title={muted ? "取消静音" : "静音"}>
          {muted ? <MicOffIcon size={20} /> : <MicIcon size={20} />}
        </button>
        {session.media === "video" && (
          <button className="call-btn" onClick={toggleCamera} title={cameraOn ? "关闭摄像头" : "打开摄像头"}>
            <VideoIcon size={20} />
          </button>
        )}
        <button className="call-btn hangup" onClick={() => hangup()} title="挂断">
          <PhoneOffIcon size={20} />
        </button>
      </div>
    </div>
  );
}
