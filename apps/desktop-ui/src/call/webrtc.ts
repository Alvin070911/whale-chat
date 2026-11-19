/**
 * 语音通话的媒体层：一端一个 CallPeer。
 *
 * 局域网内不需要 STUN/TURN —— 两端在同一个网段，host candidate 就能连上。
 * （实测：两个 RTCPeerConnection 用 iceServers: [] 互相交换候选，
 *   A/B 各 1 个候选，connectionState 直接 connected。）
 * 信令走主机的 POST /call（协议里的 CallFrame），这里只负责 SDP 和 ICE。
 */
export type CallSignal = "offer" | "answer" | "ice" | "bye";

export interface CallPeerHandlers {
  /** 本端产生 ICE 候选，交给信令发出去 */
  onIce: (candidate: string) => void;
  /** 对端音频到了 */
  onRemoteStream: (stream: MediaStream) => void;
  /** 连接状态变了（connected / disconnected / failed） */
  onState: (state: RTCPeerConnectionState) => void;
}

export class CallPeer {
  private readonly pc: RTCPeerConnection;
  private localStream: MediaStream | null = null;

  constructor(private readonly handlers: CallPeerHandlers) {
    // 局域网直连：不配 ICE 服务器
    this.pc = new RTCPeerConnection({ iceServers: [] });
    this.pc.onicecandidate = (event) => {
      if (event.candidate?.candidate) this.handlers.onIce(event.candidate.candidate);
    };
    this.pc.ontrack = (event) => {
      const [stream] = event.streams;
      if (stream) this.handlers.onRemoteStream(stream);
    };
    this.pc.onconnectionstatechange = () => this.handlers.onState(this.pc.connectionState);
  }

  /** 打开麦克风并把音轨加进去；调用前先 getUserMedia。 */
  async attachMicrophone(): Promise<void> {
    this.localStream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      video: false,
    });
    for (const track of this.localStream.getAudioTracks()) this.pc.addTrack(track, this.localStream);
  }

  /** 主叫：生成 offer。 */
  async createOffer(): Promise<string> {
    const offer = await this.pc.createOffer({ offerToReceiveAudio: true });
    await this.pc.setLocalDescription(offer);
    return offer.sdp ?? "";
  }

  /** 被叫：吃下 offer，返回 answer。 */
  async acceptOffer(sdp: string): Promise<string> {
    await this.pc.setRemoteDescription({ type: "offer", sdp });
    const answer = await this.pc.createAnswer();
    await this.pc.setLocalDescription(answer);
    return answer.sdp ?? "";
  }

  /** 主叫：吃下 answer。 */
  async acceptAnswer(sdp: string): Promise<void> {
    await this.pc.setRemoteDescription({ type: "answer", sdp });
  }

  /** 对端的 ICE 候选。 */
  async addRemoteCandidate(candidate: string): Promise<void> {
    try {
      await this.pc.addIceCandidate({ candidate, sdpMid: "0", sdpMLineIndex: 0 });
    } catch {
      // 候选来早了就丢掉，连接照样能建立
    }
  }

  close(): void {
    this.localStream?.getTracks().forEach((track) => track.stop());
    this.localStream = null;
    try {
      this.pc.close();
    } catch {
      // 已经关了
    }
  }
}
