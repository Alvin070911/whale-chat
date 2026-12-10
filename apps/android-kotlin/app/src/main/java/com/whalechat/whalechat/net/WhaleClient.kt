package com.whalechat.whalechat.net

import android.content.Context
import com.whalechat.whalechat.data.AppPrefs
import com.whalechat.whalechat.data.MessageStore
import com.whalechat.whalechat.protocol.Base64
import com.whalechat.whalechat.protocol.ChatMessage
import com.whalechat.whalechat.protocol.ConversationInfo
import com.whalechat.whalechat.protocol.Crypto
import com.whalechat.whalechat.protocol.Frame
import com.whalechat.whalechat.protocol.PairingPayload
import com.whalechat.whalechat.protocol.ProtocolException
import com.whalechat.whalechat.protocol.SecureChannel
import com.whalechat.whalechat.protocol.Wire
import com.whalechat.whalechat.ui.deco.DecoParser
import com.whalechat.whalechat.ui.deco.DecoSelection
import com.whalechat.whalechat.ui.deco.DecoState
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.jsonObject
import okhttp3.MediaType.Companion.toMediaTypeOrNull
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import java.io.File
import java.net.URLEncoder
import java.util.concurrent.TimeUnit

enum class ClientStatus { Idle, Connecting, Pairing, Connected, Error }

/** 手机端连接：配对、加密收发、断线重连、媒体上传下载。 */
class WhaleClient(val context: Context, val prefs: AppPrefs, val store: MessageStore) {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val http = OkHttpClient.Builder()
        .pingInterval(20, TimeUnit.SECONDS)
        .connectTimeout(8, TimeUnit.SECONDS)
        .readTimeout(60, TimeUnit.SECONDS)
        .writeTimeout(60, TimeUnit.SECONDS)
        .build()

    private var socket: WebSocket? = null
    private var channel: SecureChannel? = null
    private var master: ByteArray? = null
    private var pendingPairToken: String? = null
    private var reconnectJob: Job? = null
    private var retry = 0
    private var closing = false
    private var maxSeq = 0L
    private val frameLock = Mutex()

    private val _messages = MutableStateFlow<List<ChatMessage>>(emptyList())
    val messages: StateFlow<List<ChatMessage>> = _messages

    private val _conversations = MutableStateFlow<List<ConversationInfo>>(emptyList())
    val conversations: StateFlow<List<ConversationInfo>> = _conversations

    private val _status = MutableStateFlow(ClientStatus.Idle)
    val status: StateFlow<ClientStatus> = _status

    private val _error = MutableStateFlow<String?>(null)
    val error: StateFlow<String?> = _error

    private val _hostTyping = MutableStateFlow(false)
    val hostTyping: StateFlow<Boolean> = _hostTyping

    private val _hostName = MutableStateFlow(prefs.host.ifEmpty { "这台电脑" })
    val hostName: StateFlow<String> = _hostName

    var activeChatId: String = "chat"
        private set

    /** 收到别人发的消息时回调（通知用）。 */
    var onIncoming: ((ChatMessage) -> Unit)? = null

    /** 收到通话信令时回调。 */
    var onCall: ((Frame) -> Unit)? = null  // 通话功能已移除，保留字段避免大改

    private val _space = MutableStateFlow<Frame?>(null)
    /** 空间的最近一次回包（op + payload）。 */
    val space: StateFlow<Frame?> = _space

    private val _deco = MutableStateFlow<DecoState?>(null)
    /** 装扮：自己一份、电脑一份（规范第 4 章）。 */
    val deco: StateFlow<DecoState?> = _deco

    private val _decoCatalog = MutableStateFlow<JsonObject?>(null)
    val decoCatalog: StateFlow<JsonObject?> = _decoCatalog

    /** 发自己的装扮选择：主机存下来并回推 state。 */
    fun sendDeco(selection: DecoSelection) {
        val payload = buildJsonObject {
            put("enable", JsonPrimitive(selection.enable))
            put("frame", JsonPrimitive(selection.frame ?: ""))
            put("bubble", JsonPrimitive(selection.bubble ?: ""))
            put("pendants", kotlinx.serialization.json.JsonArray(selection.pendants.map { JsonPrimitive(it) }))
            put("background", JsonPrimitive(selection.background ?: ""))
        }
        send(Wire.deco("set", payload))
    }

    /** 换头像：先传到主机，再把 mediaId 记到 owner 上（target = self / dsh）。 */
    fun setAvatar(target: String, bytes: ByteArray, name: String, mime: String) {
        scope.launch {
            try {
                val id = upload(bytes, name, mime)
                sendDecoAvatar(target, id)
            } catch (error: Exception) {
                _error.value = "头像上传失败：" + (error.message ?: "")
            }
        }
    }

    /** 上传一张自定义装饰（气泡/框/挂件/背景），传完通知主机登记。 */
  fun uploadCustom(kind: String, bytes: ByteArray, name: String, mime: String) {
    scope.launch {
      try {
        val id = upload(bytes, name, mime)
        send(
          Wire.deco(
            "custom",
            buildJsonObject {
              put("kind", JsonPrimitive(kind))
              put("name", JsonPrimitive(name.substringBeforeLast('.').take(24)))
              put("mediaId", JsonPrimitive(id))
            },
          ),
        )
        _error.value = ""
      } catch (error: Exception) {
        _error.value = "装饰上传失败：" + (error.message ?: "")
      }
    }
  }

  /** 表情包列表：走 47801（手机够不着 127.0.0.1 的 API）。 */
  suspend fun stickers(): List<Pair<String, String>> = withContext(Dispatchers.IO) {
    runCatching {
      val token = authHeader() ?: return@runCatching emptyList()
      val url = "http://" + prefs.host + ":" + prefs.mediaPort + "/stickers"
      val response = http.newCall(Request.Builder().url(url).header("Authorization", token).build()).execute()
      val body = response.body?.string() ?: return@runCatching emptyList()
      val root = kotlinx.serialization.json.Json.parseToJsonElement(body) as JsonObject
      val arr = root["stickers"] as? kotlinx.serialization.json.JsonArray ?: return@runCatching emptyList()
      arr.mapNotNull { item ->
        val obj = item as? JsonObject ?: return@mapNotNull null
        val name = (obj["name"] as? kotlinx.serialization.json.JsonPrimitive)?.content ?: return@mapNotNull null
        val id = (obj["mediaId"] as? kotlinx.serialization.json.JsonPrimitive)?.content ?: return@mapNotNull null
        name to id
      }
    }.getOrDefault(emptyList())
  }

  /** 删掉一个自己上传的装饰。 */
  fun deleteCustomDeco(id: String) {
    scope.launch {
      runCatching {
        val token = authHeader() ?: return@runCatching
        val url = "http://" + prefs.host + ":" + prefs.mediaPort + "/deco-delete"
        val body = buildJsonObject { put("id", JsonPrimitive(id)) }.toString()
        http.newCall(
          Request.Builder().url(url).header("Authorization", token)
            .post(body.toRequestBody("application/json".toMediaTypeOrNull())).build(),
        ).execute()
      }
    }
  }

  /** 上传并登记一张表情包。 */
  fun uploadSticker(bytes: ByteArray, name: String, mime: String) {
    scope.launch {
      runCatching {
        val id = upload(bytes, name, mime)
        val token = authHeader() ?: return@runCatching
        val url = "http://" + prefs.host + ":" + prefs.mediaPort + "/sticker-add"
        val body = buildJsonObject {
          put("mediaId", JsonPrimitive(id))
          put("name", JsonPrimitive(name))
        }.toString()
        http.newCall(
          Request.Builder().url(url).header("Authorization", token)
            .post(body.toRequestBody("application/json".toMediaTypeOrNull())).build(),
        ).execute()
      }
    }
  }

  /** 删一张表情包。 */
  fun removeSticker(id: String) {
    scope.launch {
      runCatching {
        val token = authHeader() ?: return@runCatching
        val url = "http://" + prefs.host + ":" + prefs.mediaPort + "/sticker?id=" + id
        http.newCall(Request.Builder().url(url).header("Authorization", token).delete().build()).execute()
      }
    }
  }

  /** 发一张表情包。 */
  fun sendSticker(mediaId: String, name: String) {
    scope.launch {
      runCatching {
        val token = authHeader() ?: return@runCatching
        val url = "http://" + prefs.host + ":" + prefs.mediaPort + "/sticker"
        val body = buildJsonObject {
          put("mediaId", JsonPrimitive(mediaId))
          put("name", JsonPrimitive(name))
        }.toString()
        http.newCall(
          Request.Builder()
            .url(url)
            .header("Authorization", token)
            .post(body.toRequestBody("application/json".toMediaTypeOrNull()))
            .build(),
        ).execute()
      }
    }
  }

  /** 读人格（走 47801）。 */
  suspend fun persona(): String = withContext(Dispatchers.IO) {
    runCatching {
      val token = authHeader() ?: return@runCatching ""
      val url = "http://" + prefs.host + ":" + prefs.mediaPort + "/persona"
      val response = http.newCall(Request.Builder().url(url).header("Authorization", token).build()).execute()
      val body = response.body?.string() ?: return@runCatching ""
      val root = kotlinx.serialization.json.Json.parseToJsonElement(body) as JsonObject
      (root["markdown"] as? kotlinx.serialization.json.JsonPrimitive)?.content ?: ""
    }.getOrDefault("")
  }

  /** 存人格。 */
  fun savePersona(markdown: String) {
    scope.launch {
      runCatching {
        val token = authHeader() ?: return@runCatching
        val url = "http://" + prefs.host + ":" + prefs.mediaPort + "/persona"
        val body = buildJsonObject { put("markdown", JsonPrimitive(markdown)) }.toString()
        http.newCall(
          Request.Builder()
            .url(url)
            .header("Authorization", token)
            .post(body.toRequestBody("application/json".toMediaTypeOrNull()))
            .build(),
        ).execute()
      }
    }
  }

  fun resetAvatar(target: String) {
        sendDecoAvatar(target, "")
    }

    private fun sendDecoAvatar(target: String, mediaId: String) {
        send(
            Wire.deco(
                "avatar",
                buildJsonObject {
                    put("target", JsonPrimitive(target))
                    put("mediaId", JsonPrimitive(mediaId))
                },
            ),
        )
    }

    fun requestDeco() {
        // 本机动过装扮就把选择推回去（主机是唯一存储，手机只是缓存）
        if (prefs.decoTouched) {
            sendDeco(
                DecoSelection(
                    enable = prefs.decoEnable,
                    frame = prefs.decoFrame.ifEmpty { null },
                    bubble = prefs.decoBubble.ifEmpty { null },
                    pendants = prefs.decoPendants,
                    background = prefs.decoBackground.ifEmpty { null },
                ),
            )
        }
        send(Wire.deco("get"))
        send(Wire.deco("catalog"))
    }

    /** bundled://deco/x.png → 主机上的实际地址。 */
    fun decoUrl(url: String): String {
        if (url.startsWith("bundled://deco/")) {
            return "http://" + prefs.host + ":" + prefs.mediaPort + "/deco/" + url.substringAfter("bundled://deco/")
        }
        return url
    }

    /** 让界面显示一条错误。 */
    fun reportError(message: String) {
        _error.value = message
    }

    /** 发一条空间请求。 */
    fun sendSpace(op: String, payload: kotlinx.serialization.json.JsonObject = kotlinx.serialization.json.JsonObject(emptyMap())) {
        android.util.Log.d("WhaleSpace", "send space op=" + op)
        send(Wire.space(op, payload))
    }

    /** 删除会话（走 space 通道，主机删除后回推会话列表）。 */
    /** 新建会话：群聊已经去掉了，只会建 AI 会话。 */
    fun createConversation(title: String) {
        sendSpace(
            "conversation.create",
            buildJsonObject {
                put("kind", JsonPrimitive("ai"))
                put("title", JsonPrimitive(title))
                put("role", JsonPrimitive(""))
            },
        )
    }


  fun deleteConversation(id: String) {
        sendSpace(
            "conversation.delete",
            kotlinx.serialization.json.JsonObject(mapOf("id" to kotlinx.serialization.json.JsonPrimitive(id))),
        )
    }

    val connected: Boolean get() = _status.value == ClientStatus.Connected
    val paired: Boolean get() = prefs.paired

    fun init() {
        val stored = store.recent(500)
        _messages.value = stored
        maxSeq = store.maxSeq()
        val conversations = store.conversations().ifEmpty {
            listOf(ConversationInfo("chat", "聊天", "chat"))
        }
        _conversations.value = conversations
        scope.launch {
            runCatching {
                val saved = prefs.master()
                if (saved != null) {
                    master = saved
                    channel = SecureChannel(saved, hostSide = false)
                }
            }
            // 已经配对过就直接连，不用用户再点一次
            if (prefs.paired) connect()
        }
    }

    fun selectChat(chatId: String) {
        activeChatId = chatId
    }

    fun messagesOf(chatId: String): List<ChatMessage> = _messages.value.filter { it.chatId == chatId }

    // ---------------- 配对 ----------------

    fun pair(payload: PairingPayload) {
        prefs.host = payload.host
        prefs.port = payload.port
        prefs.hostPublicKey = payload.publicKeyBase64
        if (payload.name.isNotEmpty()) _hostName.value = payload.name
        pendingPairToken = payload.token
        _status.value = ClientStatus.Pairing
        _error.value = null
        openSocket()
    }

    fun unpair() {
        disconnect()
        prefs.clearPairing()
        master = null
        channel = null
        _status.value = ClientStatus.Idle
    }

    // ---------------- 连接 ----------------

    fun connect() {
        if (!prefs.paired) return
        if (_status.value == ClientStatus.Pairing) return
        if (_status.value == ClientStatus.Connecting || _status.value == ClientStatus.Connected) return
        pendingPairToken = null
        closing = false
        _status.value = ClientStatus.Connecting
        _error.value = null
        openSocket()
    }

    /** 下拉刷新：连着就向主机补一次全量历史，断了就直接重连。 */
    fun pullRefresh(): Boolean {
        return when (_status.value) {
            ClientStatus.Connected -> sendOrFalse(Wire.syncRequest(0))
            ClientStatus.Connecting, ClientStatus.Pairing -> false
            else -> {
                pendingPairToken = null
                closing = false
                _status.value = ClientStatus.Connecting
                _error.value = null
                openSocket()
                false
            }
        }
    }

    private fun openSocket() {
        val host = prefs.host
        if (host.isEmpty()) {
            _error.value = "还没填电脑地址"
            _status.value = ClientStatus.Error
            return
        }
        socket?.close(1000, null)
        val request = Request.Builder().url("ws://" + host + ":" + prefs.port).build()
        socket = http.newWebSocket(request, object : WebSocketListener() {
            override fun onOpen(webSocket: WebSocket, response: Response) {
                val token = pendingPairToken
                if (token != null) {
                    webSocket.send(
                        Wire.pairRequest(token, prefs.deviceName, prefs.publicKeyBase64()),
                    )
                    return
                }
                webSocket.send(
                    Wire.hello(
                        deviceId = prefs.deviceId ?: "",
                        name = prefs.deviceName,
                        platform = "android",
                        appVersion = "0.3.0",
                        since = maxSeq,
                    ),
                )
                val saved = master ?: prefs.master()
                if (saved != null) {
                    master = saved
                    channel = SecureChannel(saved, hostSide = false)
                }
            }

            override fun onMessage(webSocket: WebSocket, text: String) {
                scope.launch {
                    frameLock.withLock {
                        try {
                            handleRaw(text)
                        } catch (error: Exception) {
                            _error.value = error.message
                        }
                    }
                }
            }

            override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
                _status.value = ClientStatus.Idle
                _error.value = "连不上电脑：" + (t.message ?: "网络错误")
                scheduleReconnect()
            }

            override fun onClosed(webSocket: WebSocket, code: Int, reason: String) {
                _status.value = ClientStatus.Idle
                scheduleReconnect()
            }
        })
    }

    private fun scheduleReconnect() {
        if (closing || !prefs.paired) return
        reconnectJob?.cancel()
        val wait = minOf(15000L, 2000L + retry * 2000L)
        retry += 1
        reconnectJob = scope.launch {
            delay(wait)
            if (!closing && _status.value != ClientStatus.Connected) connect()
        }
    }

    fun disconnect() {
        closing = true
        reconnectJob?.cancel()
        socket?.close(1000, "bye")
        socket = null
        channel = null
        _status.value = ClientStatus.Idle
    }

    // ---------------- 帧处理 ----------------

    private fun handleRaw(text: String) {
        val element = Wire.json.parseToJsonElement(text) as? JsonObject ?: return
        if (SecureChannel.isEncrypted(element)) {
            val current = channel ?: return
            val clear = try {
                current.open(element)
            } catch (error: ProtocolException) {
                // 计数器对不上（比如主机重启过），直接断开重连，重新握手
                _error.value = error.message
                socket?.close(1001, "resync")
                throw error
            }
            handleFrame(Wire.parse(clear))
            return
        }
        handleFrame(Wire.parse(text))
    }

    private fun handleFrame(frame: Frame) {
        when (frame.type) {
            "pair.ok" -> {
                val serverKey = frame.str("serverPublicKey") ?: return
                val deviceId = frame.str("deviceId") ?: return
                val derived = Crypto.deriveSessionSecret(
                    prefs.privateKey(),
                    Base64.decode(serverKey),
                )
                master = derived
                channel = SecureChannel(derived, hostSide = false)
                prefs.saveMaster(derived)
                prefs.deviceId = deviceId
                prefs.hostPublicKey = serverKey
                pendingPairToken = null
                _status.value = ClientStatus.Connected
                _error.value = null
            }

            "welcome" -> {
                _status.value = ClientStatus.Connected
                _error.value = null
                retry = 0
                frame.str("serverName")?.let { _hostName.value = it }
                val cursor = frame.long("cursor") ?: 0L
                if (cursor > maxSeq) send(Wire.syncRequest(maxSeq))
                requestDeco()
                // 断线重连后空间那一屏不会自动再问一次，会让「正在加载动态…」一直挂着
                sendSpace("list")
            }

            "deco" -> {
                android.util.Log.i("WhaleDeco", "收到 deco op=" + frame.str("op"))
                when (frame.str("op")) {
                    "state" -> {
                        // 主机的 deco 帧和 space 同构：payload 里才是 { self, peer }
                        val body = frame.body["payload"] as? JsonObject ?: frame.body
                        val base = "http://" + prefs.host + ":" + prefs.mediaPort
                        val byUser = mutableMapOf<String, com.whalechat.whalechat.ui.deco.Decoration?>()
                        (body["byUser"] as? JsonObject)?.forEach { (key, value) ->
                            byUser[key] = DecoParser.parse(value as? JsonObject, base)
                        }
                        val avatars = mutableMapOf<String, String>()
                        val rawAvatars = body["avatars"] as? JsonObject
                        if (rawAvatars != null) {
                            for ((ownerKey, ownerValue) in rawAvatars) {
                                val primitive: JsonPrimitive? = ownerValue as? JsonPrimitive
                                val mediaId: String? = primitive?.contentOrNull
                                if (mediaId != null && mediaId.isNotEmpty()) avatars[ownerKey] = mediaId
                            }
                        }
                        _deco.value = DecoState(
                            self = DecoParser.parse(body["self"] as? JsonObject, base),
                            peer = DecoParser.parse(body["peer"] as? JsonObject, base),
                            byUser = byUser,
                            avatars = avatars,
                        )
                        android.util.Log.i(
                            "WhaleDeco",
                            "state self=" + (_deco.value?.self?.bubble?.id ?: "-") + " peer=" + (_deco.value?.peer?.bubble?.id ?: "-"),
                        )
                    }
                    "catalog" -> _decoCatalog.value = frame.body["payload"] as? JsonObject ?: frame.body
                    else -> Unit
                }
            }

            "msg" -> {
                // 主机把消息字段直接放在 body 里
                applyIncoming(ChatMessage.fromJson(frame.body))
            }

            "ack" -> {
                val id = frame.str("messageId") ?: return
                val status = frame.str("status") ?: "delivered"
                store.updateStatus(id, status)
                _messages.value = _messages.value.map { if (it.id == id) it.copy(status = status) else it }
            }

            "space" -> {
                android.util.Log.d("WhaleSpace", "recv space: " + frame.toString().take(160))
                _space.value = frame
            }

            "conversations" -> {
                val list = frame.array("conversations")?.map { ConversationInfo.fromJson(it) } ?: return
                _conversations.value = list
                store.clearConversations()
                list.forEach { store.saveConversation(it) }
            }

            "typing" -> {
                _hostTyping.value = frame.bool("typing") ?: false
            }

            "sync.res" -> {
                val list = frame.array("messages") ?: return
                list.forEach { applyIncoming(ChatMessage.fromJson(it)) }
                if (frame.bool("hasMore") == true) send(Wire.syncRequest(maxSeq))
            }

            "delete" -> {
                val id = frame.str("messageId") ?: return
                store.delete(id)
                _messages.value = _messages.value.filterNot { it.id == id }
            }

            "deletions" -> {
                // 主机重连后补发的「删过的 id」：断线期间在电脑上删掉的消息，
                // 本地还留着的话这里一次清掉，不然两边永远对不上
                val ids = (frame.body["ids"] as? JsonArray)
                    ?.mapNotNull { (it as? JsonPrimitive)?.contentOrNull }
                    ?: emptyList()
                if (ids.isNotEmpty()) {
                    ids.forEach { store.delete(it) }
                    val drop = ids.toSet()
                    _messages.value = _messages.value.filterNot { it.id in drop }
                }
            }

            "call" -> onCall?.invoke(frame)

            "ping" -> send(Wire.pong())

            "error" -> {
                _error.value = frame.str("message") ?: "出错了"
                if (frame.str("code") == "unpaired") _status.value = ClientStatus.Error
            }
        }
    }

    private fun applyIncoming(message: ChatMessage) {
        store.upsert(message)
        maxSeq = maxOf(maxSeq, message.seq)
        val current = _messages.value
        val index = current.indexOfFirst { it.id == message.id }
        if (index < 0 && message.sender != "mobile") {
            if (message.type != "system") onIncoming?.invoke(message)
        }
        val next = if (index >= 0) {
            current.toMutableList().also { it[index] = message }
        } else {
            (current + message).toMutableList()
        }
        next.sortWith(compareBy({ if (it.seq == 0L) Long.MAX_VALUE else it.seq }, { it.ts }))
        _messages.value = next.toList()
    }

    private fun send(text: String) {
        sendOrFalse(text)
    }

    /** 发帧，返回是否真的发出去了（断线时返回 false）。 */
    private fun sendOrFalse(text: String): Boolean {
        val ws = socket ?: return false
        return try {
            val current = channel
            if (current == null) ws.send(text) else ws.send(current.seal(text).toString())
            true
        } catch (error: Exception) {
            false
        }
    }

    // ---------------- 发送 ----------------

    fun sendText(text: String) {
        val value = text.trim()
        if (value.isEmpty()) return
        persistOutgoing(ChatMessage.text(activeChatId, value))
    }

    fun sendSticker(stickerId: String) {
        val message = ChatMessage(
            id = "m_" + System.currentTimeMillis().toString(36),
            chatId = activeChatId,
            sender = "mobile",
            ts = System.currentTimeMillis(),
            seq = 0L,
            type = "sticker",
            payload = kotlinx.serialization.json.buildJsonObject {
                put("stickerId", kotlinx.serialization.json.JsonPrimitive(stickerId))
            },
            status = "sending",
        )
        persistOutgoing(message)
    }

    private fun persistOutgoing(message: ChatMessage) {
        val ok = sendOrFalse(Wire.message(message).toString())
        val stored = if (ok) message else message.copy(status = "failed")
        store.upsert(stored)
        _messages.value = _messages.value + stored
        if (ok) watchAck(message.id)
    }

    /** 10 秒还没收到回执就当失败，让用户能点重发。 */
    private fun watchAck(messageId: String) {
        scope.launch {
            delay(10_000)
            val current = _messages.value.firstOrNull { it.id == messageId } ?: return@launch
            if (current.status == "sending") update(messageId, current.copy(status = "failed"))
        }
    }

    /** 失败的消息重发一次。 */
    fun retry(message: ChatMessage) {
        val sending = message.copy(status = "sending")
        update(message.id, sending)
        if (!sendOrFalse(Wire.message(sending).toString())) {
            update(message.id, sending.copy(status = "failed"))
        }
    }

    private fun update(id: String, next: ChatMessage) {
        store.upsert(next)
        _messages.value = _messages.value.map { if (it.id == id) next else it }
    }

    fun search(query: String): List<ChatMessage> {
        if (query.isBlank()) return emptyList()
        return store.search(query.trim())
    }

    fun sendImage(bytes: ByteArray, name: String, mime: String) {
        scope.launch {
            try {
                val id = upload(bytes, name, mime)
                persistOutgoing(
                    ChatMessage.media(activeChatId, "image", id, name, bytes.size.toLong(), mime),
                )
            } catch (error: Exception) {
                _error.value = "发送图片失败：" + (error.message ?: "")
            }
        }
    }

    fun sendFile(bytes: ByteArray, name: String, mime: String) {
        scope.launch {
            try {
                val id = upload(bytes, name, mime)
                persistOutgoing(ChatMessage.media(activeChatId, "file", id, name, bytes.size.toLong(), mime))
            } catch (error: Exception) {
                _error.value = "发送文件失败：" + (error.message ?: "")
            }
        }
    }

    fun sendVideo(bytes: ByteArray, name: String, mime: String, durationMs: Long) {
        scope.launch {
            try {
                val id = upload(bytes, name, mime)
                persistOutgoing(
                    ChatMessage.media(activeChatId, "video", id, name, bytes.size.toLong(), mime, durationMs = durationMs),
                )
            } catch (error: Exception) {
                _error.value = "发送视频失败：" + (error.message ?: "")
            }
        }
    }

    /** 媒体发送失败时回调（由界面弹 Toast），默认把错误写进 error 状态。 */
    var onSendError: ((String) -> Unit)? = null

    fun sendVoice(bytes: ByteArray, durationMs: Long, mime: String = "audio/mp4") {
        scope.launch {
            try {
                val id = upload(bytes, "voice.m4a", mime)
                persistOutgoing(
                    ChatMessage.media(activeChatId, "voice", id, "voice.m4a", bytes.size.toLong(), mime, durationMs = durationMs),
                )
            } catch (error: Exception) {
                val reason = "发语音失败：" + (error.message ?: "未知错误")
                _error.value = reason
                onSendError?.invoke(reason)
            }
        }
    }

    // ---------------- 媒体 ----------------

    fun authHeader(): String? {
        val current = master ?: prefs.master() ?: return null
        return "Bearer " + Base64.encode(current)
    }

    fun mediaUrl(mediaId: String): String = "http://" + prefs.host + ":" + prefs.mediaPort + "/media/" + mediaId

    suspend fun upload(bytes: ByteArray, name: String, mime: String): String = withContext(Dispatchers.IO) {
        val token = authHeader() ?: throw IllegalStateException("还没有和电脑配对")
        val url = "http://" + prefs.host + ":" + prefs.mediaPort +
            "/upload?name=" + URLEncoder.encode(name, "UTF-8") +
            "&mime=" + URLEncoder.encode(mime, "UTF-8")
        val request = Request.Builder()
            .url(url)
            .header("Authorization", token)
            .post(bytes.toRequestBody(mime.toMediaTypeOrNull()))
            .build()
        http.newCall(request).execute().use { response ->
            if (!response.isSuccessful) throw IllegalStateException("上传失败 " + response.code)
            val body = response.body?.string() ?: throw IllegalStateException("上传没有返回")
            val json = Wire.json.parseToJsonElement(body).jsonObject
            json["id"].toString().trim('"')
        }
    }

    /** 下载到缓存目录，返回本地文件。 */
    suspend fun download(mediaId: String, name: String): File = withContext(Dispatchers.IO) {
        val target = File(context.cacheDir, mediaId + "_" + name.replace('/', '_'))
        if (target.exists() && target.length() > 0) return@withContext target
        val token = authHeader() ?: throw IllegalStateException("还没有和电脑配对")
        val request = Request.Builder().url(mediaUrl(mediaId)).header("Authorization", token).build()
        http.newCall(request).execute().use { response ->
            if (!response.isSuccessful) throw IllegalStateException("下载失败 " + response.code)
            target.outputStream().use { output -> response.body?.byteStream()?.copyTo(output) }
        }
        target
    }

    fun markRead() {
        val mine = _messages.value.filter { it.sender != "mobile" && it.status != "read" }
        if (mine.isEmpty()) return
        mine.forEach { message ->
            store.updateStatus(message.id, "read")
            send(Wire.ack(message.id, "read"))
        }
        _messages.value = _messages.value.map {
            if (it.sender != "mobile") it.copy(status = "read") else it
        }
    }

    /** 通话信令：offer / answer / ice / bye。 */
    fun sendCall(callId: String, signal: String, media: String, sdp: String? = null, candidate: String? = null) {
        val body = kotlinx.serialization.json.buildJsonObject {
            put("callId", kotlinx.serialization.json.JsonPrimitive(callId))
            put("signal", kotlinx.serialization.json.JsonPrimitive(signal))
            put("media", kotlinx.serialization.json.JsonPrimitive(media))
            if (sdp != null) put("sdp", kotlinx.serialization.json.JsonPrimitive(sdp))
            if (candidate != null) put("candidate", kotlinx.serialization.json.JsonPrimitive(candidate))
        }
        send(Wire.frame("call", body).toString())
    }

    fun sendTyping(typing: Boolean) {
        if (!connected) return
        send(Wire.typing(activeChatId, typing))
    }

    fun deleteMessage(id: String) {
        store.delete(id)
        _messages.value = _messages.value.filterNot { it.id == id }
    }

    /** 多选删除：先告诉主机，再清本机；主机不回推的话下次同步还会把它拉回来 */
    fun deleteMessages(ids: Collection<String>) {
        if (ids.isEmpty()) return
        val drop = ids.toSet()
        val chatId = activeChatId
        if (connected) drop.forEach { send(Wire.delete(it, chatId)) }
        drop.forEach { store.delete(it) }
        _messages.value = _messages.value.filterNot { it.id in drop }
    }

    fun clearError() {
        _error.value = null
    }

    fun dispose() {
        disconnect()
    }
}