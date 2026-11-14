package com.whalechat.whalechat.ui

import android.content.Context
import com.whalechat.whalechat.data.AppPrefs
import com.whalechat.whalechat.data.MessageStore
import com.whalechat.whalechat.net.WhaleClient

/** 进程内单例：偏好、数据库、连接。 */
object Whale {
    lateinit var prefs: AppPrefs
        private set
    lateinit var store: MessageStore
        private set
    lateinit var client: WhaleClient
        private set

    @Synchronized
    fun init(context: Context) {
        if (::client.isInitialized) return
        prefs = AppPrefs(context)
        store = MessageStore(context)
        client = WhaleClient(context, prefs, store)
        client.init()
    }
}
