package com.whalechat.whalechat.ui

import android.content.Context
import com.whalechat.whalechat.data.AppPrefs
import com.whalechat.whalechat.data.MessageStore
import com.whalechat.whalechat.net.WhaleClient
import kotlinx.coroutines.flow.MutableStateFlow

/** 进程内单例：偏好、数据库、连接。 */
object Whale {
    lateinit var prefs: AppPrefs
        private set
    lateinit var store: MessageStore
        private set
    lateinit var client: WhaleClient
        private set

    lateinit var calls: com.whalechat.whalechat.net.CallController
        private set

    /** 从链接（whale://pair?...）进来的待配对信息。 */
    val pendingPair = MutableStateFlow<String?>(null)

    /** 主题：深色开关 + 强调色。用 Compose 状态，改了立刻重绘。 */
    val darkState = androidx.compose.runtime.mutableStateOf(false)
    /** 装扮：气泡圆角 / 头像光环 */
    val bubbleState = androidx.compose.runtime.mutableStateOf(14)
    val ringState = androidx.compose.runtime.mutableStateOf(false)
    val accentState = androidx.compose.runtime.mutableStateOf(BiliPink)

    /** 界面是否在前台（决定要不要发通知）。 */
    @Volatile
    var inForeground: Boolean = false

    @Synchronized
    fun init(context: Context) {
        if (::client.isInitialized) return
        prefs = AppPrefs(context)
        store = MessageStore(context)
        client = WhaleClient(context, prefs, store)
        client.init()
        calls = com.whalechat.whalechat.net.CallController(context, client)
        client.onCall = { frame -> calls.onSignal(frame) }
        client.onSendError = { reason ->
            android.os.Handler(android.os.Looper.getMainLooper()).post {
                android.widget.Toast.makeText(context, reason, android.widget.Toast.LENGTH_LONG).show()
            }
        }
        darkState.value = prefs.theme == "dark"
        accentState.value = androidx.compose.ui.graphics.Color(prefs.accentColor)
        bubbleState.value = prefs.bubbleRadius ?: 14
        ringState.value = prefs.avatarRing
    }
}
