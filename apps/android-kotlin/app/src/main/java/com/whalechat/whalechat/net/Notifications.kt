package com.whalechat.whalechat.net

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import com.whalechat.whalechat.R
import com.whalechat.whalechat.ui.MainActivity

/** 新消息通知。API 33 以上要用户授权，没授权就安静地不发。 */
object Notifications {
    private const val CHANNEL_ID = "whalechat-messages"

    /** 免打扰时段（HH:mm），留空表示不启用。 */
    var quietFrom: String = ""
    var quietTo: String = ""

    private fun minutes(value: String): Int? {
        val parts = value.trim().split(":")
        if (parts.size != 2) return null
        val hour = parts[0].toIntOrNull() ?: return null
        val minute = parts[1].toIntOrNull() ?: return null
        if (hour !in 0..23 || minute !in 0..59) return null
        return hour * 60 + minute
    }

    private fun inQuietHours(): Boolean {
        val from = minutes(quietFrom) ?: return false
        val to = minutes(quietTo) ?: return false
        val now = java.util.Calendar.getInstance()
        val current = now.get(java.util.Calendar.HOUR_OF_DAY) * 60 + now.get(java.util.Calendar.MINUTE)
        return if (from <= to) current in from..to else current >= from || current <= to
    }

    /** 鲸聊不出任何声音：新消息只亮屏、弹通知，不响不震。 */
    fun ensureChannel(context: Context) {
        val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        val existing = manager.getNotificationChannel(CHANNEL_ID)
        val alreadySilent = existing != null &&
            existing.importance <= NotificationManager.IMPORTANCE_LOW &&
            existing.sound == null &&
            !existing.shouldVibrate()
        if (alreadySilent) return
        // 渠道的声音设置建好就改不了，只能删了重建
        if (existing != null) manager.deleteNotificationChannel(CHANNEL_ID)
        val channel = NotificationChannel(
            CHANNEL_ID,
            "新消息",
            NotificationManager.IMPORTANCE_LOW,
        ).apply {
            description = "手机收到鲸聊消息时提醒（静音、不震动）"
            setSound(null, null)
            enableVibration(false)
            enableLights(false)
        }
        manager.createNotificationChannel(channel)
    }

    fun show(context: Context, chatId: String, title: String, text: String) {
        if (inQuietHours()) return
        if (Build.VERSION.SDK_INT >= 33 &&
            context.checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        ) {
            return
        }
        ensureChannel(context)
        val intent = Intent(context, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
            putExtra("chatId", chatId)
        }
        val pending = PendingIntent.getActivity(
            context,
            chatId.hashCode(),
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        val notification: Notification = Notification.Builder(context, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_notify)
            .setContentTitle(title)
            .setContentText(text)
            .setStyle(Notification.BigTextStyle().bigText(text))
            .setContentIntent(pending)
            .setAutoCancel(true)
            .build()
        val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        manager.notify(chatId.hashCode(), notification)
    }
}
