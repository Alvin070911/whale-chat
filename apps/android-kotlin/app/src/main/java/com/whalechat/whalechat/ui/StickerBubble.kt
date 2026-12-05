package com.whalechat.whalechat.ui

import android.content.Context
import android.graphics.BitmapFactory
import android.graphics.drawable.AnimatedImageDrawable
import android.graphics.drawable.Drawable
import android.os.Build
import androidx.compose.ui.viewinterop.AndroidView
import android.widget.ImageView
import java.nio.ByteBuffer
import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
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
fun StickerBubble(client: WhaleClient, message: ChatMessage, context: android.content.Context) {
    val mediaId = message.mediaId() ?: return
    val drawable by produceState<Drawable?>(initialValue = null, mediaId) {
        value = withContextIO { loadStickerDrawable(context, client, mediaId) }
    }
    val image = drawable
    if (image != null) {
        AndroidView(
            factory = { context ->
                ImageView(context).apply {
                    scaleType = ImageView.ScaleType.FIT_CENTER
                    setImageDrawable(image)
                    (image as? AnimatedImageDrawable)?.start()
                }
            },
            update = { view ->
                view.setImageDrawable(image)
                (image as? AnimatedImageDrawable)?.start()
            },
            modifier = Modifier.size(Whale.prefs.stickerSize.dp),
        )
    } else {
        WhaleIcon(size = 40.dp, color = WhaleColors.current.text)
    }
}

private suspend fun withContextIO(block: () -> Drawable?): Drawable? =
    kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.IO) { block() }

private fun loadStickerDrawable(context: android.content.Context, client: WhaleClient, mediaId: String): Drawable? {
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
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            // 动图（GIF / 动画 WebP）要用 ImageDecoder 才能动起来
            val source = android.graphics.ImageDecoder.createSource(ByteBuffer.wrap(payload))
            android.graphics.ImageDecoder.decodeDrawable(source)
        } else {
            android.graphics.drawable.BitmapDrawable(
                context.resources,
                BitmapFactory.decodeByteArray(payload, 0, payload.size),
            )
        }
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

/** 表情包缩略图：给选择面板用，复用同一套 .wstk 解码。 */
@Composable
fun StickerThumb(
    client: WhaleClient,
    mediaId: String,
    context: android.content.Context,
    modifier: Modifier = Modifier,
) {
    val drawable by produceState<Drawable?>(initialValue = null, mediaId) {
        value = withContextIO { loadStickerDrawable(context, client, mediaId) }
    }
    val image = drawable
    if (image != null) {
        AndroidView(
            factory = { ctx ->
                ImageView(ctx).apply {
                    scaleType = ImageView.ScaleType.FIT_CENTER
                    setImageDrawable(image)
                    (image as? AnimatedImageDrawable)?.start()
                }
            },
            update = { view ->
                view.setImageDrawable(image)
                (image as? AnimatedImageDrawable)?.start()
            },
            modifier = modifier,
        )
    }
}
