package com.whalechat.whalechat.ui

import android.content.Context
import android.graphics.BitmapFactory
import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.whalechat.whalechat.protocol.ChatMessage
import com.whalechat.whalechat.net.WhaleClient
import java.net.HttpURLConnection
import java.net.URL

/**
 * 表情包渲染。
 *
 * 表情包存成 .wstk 容器（WSTK | version | kind | mimeLen | mime | length | payload），
 * 安卓的图片库不认识这个格式，所以要自己拆一层，把里面的原始图片解出来。
 * 不是容器（老数据）就直接当图片解。
 */
@Composable
fun StickerBubble(client: WhaleClient, message: ChatMessage) {
    val mediaId = message.mediaId() ?: return
    val bitmap by produceState<ImageBitmap?>(initialValue = null, mediaId) {
        value = withContextIO { loadSticker(client, mediaId)?.asImageBitmap() }
    }
    val image = bitmap
    if (image != null) {
        Image(bitmap = image, contentDescription = "表情包", modifier = Modifier.size(64.dp))
    } else {
        androidx.compose.material3.Text("🐳", fontSize = 28.sp)
    }
}

private suspend fun withContextIO(block: () -> ImageBitmap?): ImageBitmap? =
    kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.IO) { block() }

private fun loadSticker(client: WhaleClient, mediaId: String): android.graphics.Bitmap? {
    return runCatching {
        val url = URL(client.mediaUrl(mediaId))
        val connection = (url.openConnection() as HttpURLConnection).apply {
            setRequestProperty("Authorization", client.authHeader() ?: "")
            connectTimeout = 4000
            readTimeout = 8000
        }
        val raw = connection.inputStream.use { it.readBytes() }
        connection.disconnect()
        val payload = unwrapWstk(raw) ?: raw
        BitmapFactory.decodeByteArray(payload, 0, payload.size)
    }.getOrNull()
}

/** 拆 .wstk 容器；不是容器返回 null。 */
private fun unwrapWstk(raw: ByteArray): ByteArray? {
    if (raw.size < 11) return null
    if (String(raw, 0, 4, Charsets.US_ASCII) != "WSTK") return null
    var at = 5                       // magic(4) + version(1)
    at += 1                          // kind
    val mimeLen = raw[at].toInt() and 0xFF
    at += 1 + mimeLen
    if (at + 4 > raw.size) return null
    val length = ((raw[at].toInt() and 0xFF) shl 24) or
        ((raw[at + 1].toInt() and 0xFF) shl 16) or
        ((raw[at + 2].toInt() and 0xFF) shl 8) or
        (raw[at + 3].toInt() and 0xFF)
    at += 4
    if (at + length > raw.size) return null
    return raw.copyOfRange(at, at + length)
}
