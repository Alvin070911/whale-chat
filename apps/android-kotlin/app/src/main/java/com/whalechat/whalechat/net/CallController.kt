package com.whalechat.whalechat.net

import android.content.Context
import androidx.compose.runtime.mutableStateOf
import com.whalechat.whalechat.protocol.Frame
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import org.webrtc.AudioSource
import org.webrtc.AudioTrack
import org.webrtc.Camera1Enumerator
import org.webrtc.Camera2Enumerator
import org.webrtc.CameraVideoCapturer
import org.webrtc.DataChannel
import org.webrtc.DefaultVideoDecoderFactory
import org.webrtc.DefaultVideoEncoderFactory
import org.webrtc.EglBase
import org.webrtc.IceCandidate
import org.webrtc.MediaConstraints
import org.webrtc.MediaStream
import org.webrtc.MediaStreamTrack
import org.webrtc.PeerConnection
import org.webrtc.PeerConnectionFactory
import org.webrtc.RtpReceiver
import org.webrtc.SdpObserver
import org.webrtc.SessionDescription
import org.webrtc.SurfaceTextureHelper
import org.webrtc.SurfaceViewRenderer
import org.webrtc.VideoSource
import org.webrtc.VideoTrack

/** 一次通话的界面状态。 */
data class CallUi(
    val callId: String,
    val video: Boolean,
    val incoming: Boolean,
    val connected: Boolean,
    val offerSdp: String? = null,
)

/**
 * WebRTC 通话：信令走鲸聊那条加密连接（call 帧），媒体走 P2P。
 * 电脑端发起时手机弹接听；手机这边也能主动打。
 */
class CallController(private val context: Context, private val client: WhaleClient) {
    val ui = mutableStateOf<CallUi?>(null)

    private val eglBase: EglBase by lazy { EglBase.create() }
    private var factory: PeerConnectionFactory? = null
    private var pc: PeerConnection? = null
    private var audioSource: AudioSource? = null
    private var audioTrack: AudioTrack? = null
    private var videoSource: VideoSource? = null
    private var videoTrack: VideoTrack? = null
    private var capturer: CameraVideoCapturer? = null
    private var textureHelper: SurfaceTextureHelper? = null

    var localRenderer: SurfaceViewRenderer? = null
    var remoteRenderer: SurfaceViewRenderer? = null

    private var pendingCandidates = mutableListOf<IceCandidate>()
    private var remoteReady = false
    private var muted = false

    fun attachRenderer(renderer: SurfaceViewRenderer, local: Boolean) {
        renderer.setMirror(local)
        renderer.init(eglBase.eglBaseContext, null)
        if (local) {
            localRenderer = renderer
            videoTrack?.addSink(renderer)
        } else {
            remoteRenderer = renderer
        }
    }

    private fun factory(): PeerConnectionFactory {
        factory?.let { return it }
        PeerConnectionFactory.initialize(
            PeerConnectionFactory.InitializationOptions.builder(context)
                .setEnableInternalTracer(false)
                .createInitializationOptions(),
        )
        val created = PeerConnectionFactory.builder()
            .setVideoEncoderFactory(DefaultVideoEncoderFactory(eglBase.eglBaseContext, true, true))
            .setVideoDecoderFactory(DefaultVideoDecoderFactory(eglBase.eglBaseContext))
            .createPeerConnectionFactory()
        factory = created
        return created
    }

    private fun makePeer(media: String) {
        val rtcConfig = PeerConnection.RTCConfiguration(
            listOf(PeerConnection.IceServer.builder("stun:stun.l.google.com:19302").createIceServer()),
        ).apply {
            sdpSemantics = PeerConnection.SdpSemantics.UNIFIED_PLAN
            bundlePolicy = PeerConnection.BundlePolicy.MAXBUNDLE
        }
        val f = factory()
        val connection = f.createPeerConnection(rtcConfig, object : PeerConnection.Observer {
            override fun onSignalingChange(state: PeerConnection.SignalingState?) = Unit
            override fun onIceConnectionChange(state: PeerConnection.IceConnectionState?) {
                if (state == PeerConnection.IceConnectionState.CONNECTED) {
                    ui.value = ui.value?.copy(connected = true)
                }
            }

            override fun onIceConnectionReceivingChange(receiving: Boolean) = Unit
            override fun onIceGatheringChange(state: PeerConnection.IceGatheringState?) = Unit
            override fun onIceCandidate(candidate: IceCandidate?) {
                val c = candidate ?: return
                val id = ui.value?.callId ?: return
                val mediaType = ui.value?.let { if (it.video) "video" else "audio" } ?: "audio"
                client.sendCall(id, "ice", mediaType, candidate = c.sdp)
            }

            override fun onIceCandidatesRemoved(candidates: Array<out IceCandidate>?) = Unit
            override fun onAddStream(stream: MediaStream?) = Unit
            override fun onRemoveStream(stream: MediaStream?) = Unit
            override fun onDataChannel(channel: DataChannel?) = Unit
            override fun onRenegotiationNeeded() = Unit
            override fun onAddTrack(receiver: RtpReceiver?, streams: Array<out MediaStream>?) = Unit
            override fun onTrack(transceiver: org.webrtc.RtpTransceiver?) {
                val track = transceiver?.receiver?.track()
                if (track is VideoTrack) {
                    runCatching { track.addSink(remoteRenderer) }
                }
            }
        }) ?: throw IllegalStateException("建不起 PeerConnection")
        pc = connection

        val audio = f.createAudioSource(MediaConstraints())
        audioSource = audio
        val aTrack = f.createAudioTrack("audio0", audio)
        audioTrack = aTrack
        connection.addTrack(aTrack, listOf("stream0"))

        if (media == "video") {
            val video = startCamera(f, connection)
            videoTrack = video
        }
    }

    private fun startCamera(f: PeerConnectionFactory, connection: PeerConnection): VideoTrack? {
        val enumerator = if (Camera2Enumerator.isSupported(context)) Camera2Enumerator(context) else Camera1Enumerator(true)
        val name = enumerator.deviceNames.firstOrNull { enumerator.isFrontFacing(it) }
            ?: enumerator.deviceNames.firstOrNull() ?: return null
        val created = enumerator.createCapturer(name, null) ?: return null
        capturer = created
        val helper = SurfaceTextureHelper.create("capture", eglBase.eglBaseContext)
        textureHelper = helper
        val source = f.createVideoSource(created.isScreencast)
        videoSource = source
        created.initialize(helper, context, source.capturerObserver)
        created.startCapture(640, 480, 24)
        val track = f.createVideoTrack("video0", source)
        connection.addTrack(track, listOf("stream0"))
        localRenderer?.let { track.addSink(it) }
        return track
    }

    // ---------------- 发起 / 接听 ----------------

    fun startOutgoing(video: Boolean) {
        val callId = "call_" + System.currentTimeMillis().toString(36)
        ui.value = CallUi(callId, video, incoming = false, connected = false)
        makePeer(if (video) "video" else "audio")
        val connection = pc ?: return
        val constraints = MediaConstraints().apply {
            mandatory.add(MediaConstraints.KeyValuePair("OfferToReceiveAudio", "true"))
            if (video) mandatory.add(MediaConstraints.KeyValuePair("OfferToReceiveVideo", "true"))
        }
        connection.createOffer(object : SdpObserverAdapter() {
            override fun onCreateSuccess(sdp: SessionDescription?) {
                val local = sdp ?: return
                connection.setLocalDescription(SdpObserverAdapter(), local)
                client.sendCall(callId, "offer", if (video) "video" else "audio", sdp = local.description)
            }
        }, constraints)
    }

    /** 收到电脑打来的 offer。 */
    fun onIncoming(callId: String, video: Boolean, sdp: String?) {
        if (ui.value != null) return
        ui.value = CallUi(callId, video, incoming = true, connected = false, offerSdp = sdp)
    }

    fun accept() {
        val current = ui.value ?: return
        val sdp = current.offerSdp ?: return
        ui.value = current.copy(incoming = false, offerSdp = null)
        makePeer(if (current.video) "video" else "audio")
        val connection = pc ?: return
        connection.setRemoteDescription(
            SdpObserverAdapter() {
                remoteReady = true
                flushCandidates()
                connection.createAnswer(object : SdpObserverAdapter() {
                    override fun onCreateSuccess(answer: SessionDescription?) {
                        val local = answer ?: return
                        connection.setLocalDescription(SdpObserverAdapter(), local)
                        client.sendCall(current.callId, "answer", if (current.video) "video" else "audio", sdp = local.description)
                    }
                }, MediaConstraints())
            },
            SessionDescription(SessionDescription.Type.OFFER, sdp),
        )
    }

    fun onSignal(frame: Frame) {
        val signal = frame.str("signal") ?: return
        val callId = frame.str("callId") ?: return
        when (signal) {
            "offer" -> onIncoming(callId, frame.str("media") == "video", frame.str("sdp"))
            "answer" -> {
                if (ui.value?.callId != callId) return
                val sdp = frame.str("sdp") ?: return
                pc?.setRemoteDescription(
                    SdpObserverAdapter() {
                        remoteReady = true
                        flushCandidates()
                    },
                    SessionDescription(SessionDescription.Type.ANSWER, sdp),
                )
            }

            "ice" -> {
                val candidate = frame.str("candidate") ?: return
                if (ui.value?.callId != callId) return
                val ice = IceCandidate("0", 0, candidate)
                if (remoteReady) pc?.addIceCandidate(ice) else pendingCandidates.add(ice)
            }

            "bye" -> finish(sendBye = false)
        }
    }

    private fun flushCandidates() {
        val connection = pc ?: return
        pendingCandidates.forEach { connection.addIceCandidate(it) }
        pendingCandidates.clear()
    }

    fun toggleMute(): Boolean {
        muted = !muted
        audioTrack?.setEnabled(!muted)
        return muted
    }

    fun decline() {
        val current = ui.value ?: return
        client.sendCall(current.callId, "bye", if (current.video) "video" else "audio")
        finish(sendBye = false)
    }

    fun hangup() = finish(sendBye = true)

    private fun finish(sendBye: Boolean) {
        val current = ui.value
        if (sendBye && current != null) {
            client.sendCall(current.callId, "bye", if (current.video) "video" else "audio")
        }
        runCatching { capturer?.stopCapture() }
        runCatching { capturer?.dispose() }
        capturer = null
        runCatching { localRenderer?.release() }
        runCatching { remoteRenderer?.release() }
        localRenderer = null
        remoteRenderer = null
        runCatching { videoTrack?.dispose() }
        videoTrack = null
        runCatching { videoSource?.dispose() }
        videoSource = null
        runCatching { textureHelper?.dispose() }
        textureHelper = null
        runCatching { audioTrack?.dispose() }
        audioTrack = null
        runCatching { audioSource?.dispose() }
        audioSource = null
        runCatching { pc?.close() }
        pc = null
        pendingCandidates.clear()
        remoteReady = false
        ui.value = null
    }

    private open class SdpObserverAdapter(private val onSuccess: (() -> Unit)? = null) : SdpObserver {
        override fun onCreateSuccess(sdp: SessionDescription?) = Unit
        override fun onSetSuccess() {
            onSuccess?.invoke()
        }

        override fun onCreateFailure(error: String?) = Unit
        override fun onSetFailure(error: String?) = Unit
    }
}
