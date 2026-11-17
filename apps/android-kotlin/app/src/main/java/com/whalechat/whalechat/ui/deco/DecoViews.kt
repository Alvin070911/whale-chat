package com.whalechat.whalechat.ui.deco

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.drawable.AnimatedImageDrawable
import android.graphics.drawable.BitmapDrawable
import android.graphics.drawable.Drawable
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Image
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.nativeCanvas
import androidx.compose.ui.graphics.painter.Painter
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.dp
import coil.Coil
import coil.compose.rememberAsyncImagePainter
import coil.request.ImageRequest
import coil.request.SuccessResult
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/** 把 Drawable 适配成 Compose Painter（省掉 accompanist-drawablepainter 依赖）。 */
class DrawablePainter(
    private val drawable: Drawable,
    private val animate: Boolean = true,
) : Painter() {
    private var started = false

    override val intrinsicSize: Size
        get() = Size(drawable.intrinsicWidth.toFloat().coerceAtLeast(1f), drawable.intrinsicHeight.toFloat().coerceAtLeast(1f))

    override fun DrawScope.onDraw() {
        val w = size.width.toInt()
        val h = size.height.toInt()
        if (w <= 0 || h <= 0) return
        drawable.setBounds(0, 0, w, h)
        if (drawable is AnimatedImageDrawable) {
            if (animate) {
                if (!started) {
                    runCatching { drawable.start() }
                    started = true
                }
            } else if (drawable.isRunning) {
                runCatching { drawable.stop() }
            }
        }
        drawable.draw(drawContext.canvas.nativeCanvas)
    }
}

/**
 * 九宫格：单 PNG 客户端切九块（规范 6.3.3 备选方案 B）。
 * 比构造 NinePatchDrawable 稳：不依赖 PNG 里的 npTc chunk，也不怕解码器丢掉占位信息。
 */
class NineSlicePainter(
    private val bitmap: ImageBitmap,
    /** 源图切割位置（= border_width_dp * 3，单位是源图像素） */
    private val slicePx: Int,
    /** 目标端角区尺寸，px */
    private val borderPx: Float,
) : Painter() {
    override val intrinsicSize: Size
        get() = Size(bitmap.width.toFloat(), bitmap.height.toFloat())

    override fun DrawScope.onDraw() {
        val w = size.width
        val h = size.height
        if (w <= 0f || h <= 0f) return
        val left = borderPx.coerceAtMost(w / 2f)
        val top = borderPx.coerceAtMost(h / 2f)
        val sw = bitmap.width
        val sh = bitmap.height
        val sLeft = slicePx.coerceIn(1, sw - 1)
        val sTop = slicePx.coerceIn(1, sh - 1)
        val dx = floatArrayOf(0f, left, w - left, w)
        val dy = floatArrayOf(0f, top, h - top, h)
        val sx = floatArrayOf(0f, sLeft.toFloat(), (sw - sLeft).toFloat(), sw.toFloat())
        val sy = floatArrayOf(0f, sTop.toFloat(), (sh - sTop).toFloat(), sh.toFloat())
        for (row in 0 until 3) {
            for (col in 0 until 3) {
                val dw = dx[col + 1] - dx[col]
                val dh = dy[row + 1] - dy[row]
                val rw = sx[col + 1] - sx[col]
                val rh = sy[row + 1] - sy[row]
                if (dw <= 0f || dh <= 0f || rw <= 0f || rh <= 0f) continue
                drawImage(
                    image = bitmap,
                    srcOffset = IntOffset(sx[col].toInt(), sy[row].toInt()),
                    srcSize = IntSize(rw.toInt().coerceAtLeast(1), rh.toInt().coerceAtLeast(1)),
                    dstOffset = IntOffset(dx[col].toInt(), dy[row].toInt()),
                    dstSize = IntSize(dw.toInt().coerceAtLeast(1), dh.toInt().coerceAtLeast(1)),
                )
            }
        }
    }
}

/** 加载装扮位图（Coil 缓存 + 失败静默，绝不影响消息渲染）。 */
suspend fun loadDecoBitmap(context: android.content.Context, url: String): ImageBitmap? {
    return withContext(Dispatchers.IO) {
        runCatching {
            val request = ImageRequest.Builder(context).data(url).allowHardware(false).build()
            val result = Coil.imageLoader(context).execute(request)
            val drawable = (result as? SuccessResult)?.drawable ?: return@runCatching null
            when (drawable) {
                is BitmapDrawable -> drawable.bitmap?.asImageBitmap()
                else -> {
                    val w = drawable.intrinsicWidth.coerceAtLeast(1)
                    val h = drawable.intrinsicHeight.coerceAtLeast(1)
                    val bmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
                    drawable.setBounds(0, 0, w, h)
                    drawable.draw(Canvas(bmp))
                    bmp.asImageBitmap()
                }
            }
        }.getOrNull()
    }
}

/** 一条装扮图片：统一走 Drawable，动图会被自动播放（减弱动效时只显示静态帧）。 */
@Composable
fun DecoImage(url: String, modifier: Modifier = Modifier, reduced: Boolean = false) {
    val context = LocalContext.current
    val drawable by produceState<Drawable?>(null, url) {
        value = withContext(Dispatchers.IO) {
            runCatching {
                val result = Coil.imageLoader(context).execute(
                    ImageRequest.Builder(context).data(url).allowHardware(false).build(),
                )
                (result as? SuccessResult)?.drawable
            }.getOrNull()
        }
    }
    val painter = drawable?.let { remember(it, reduced) { DrawablePainter(it, animate = !reduced) } }
    if (painter != null) {
        Image(painter = painter, contentDescription = null, modifier = modifier, contentScale = ContentScale.Fit)
    }
}

/** 自定义头像：带 Authorization 头去主机取图（47801 的媒体是要鉴权的）。 */
@Composable
fun AvatarPhoto(
    url: String,
    token: String?,
    size: androidx.compose.ui.unit.Dp,
    modifier: Modifier = Modifier,
    shape: androidx.compose.ui.graphics.Shape = RoundedCornerShape(size / 3),
) {
    val context = LocalContext.current
    val painter = rememberAsyncImagePainter(
        model = ImageRequest.Builder(context)
            .data(url)
            .addHeader("Authorization", token ?: "")
            .allowHardware(false)
            // 按目标尺寸解码，几 MB 的原图也不会有解码压力
            .size(256)
            .build(),
    )
    Image(
        painter = painter,
        contentDescription = null,
        contentScale = ContentScale.Crop,
        modifier = modifier
            .size(size)
            .clip(shape),
    )
}

/**
 * 头像框：三层结构（规范 3.2.1）。
 * 框按 avatarSize * outer_ratio 画，头像本身尺寸不变。
 */
@Composable
fun FramedAvatar(
    frame: AvatarFrameDoc?,
    size: Dp,
    reduced: Boolean,
    modifier: Modifier = Modifier,
    content: @Composable BoxScope.() -> Unit,
) {
    if (frame == null) {
        Box(modifier.size(size), content = content)
        return
    }
    val outer = size * frame.outerRatio
    // 整块按框的外径占位，头像内核居中——跟桌面保持一致，不然大框会浮在气泡上方
    Box(modifier.size(outer)) {
        frame.behind?.let { layer ->
            DecoImage(layer.media.displayUrl(reduced), Modifier.size(outer).align(Alignment.Center), reduced)
        }
        Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center, content = content)
        frame.front?.let { layer ->
            DecoImage(layer.media.displayUrl(reduced), Modifier.size(outer).align(Alignment.Center), reduced)
        }
    }
}

/** 挂件：挂在气泡四角或头像四边中点，画在内容之上，不拦触摸。 */
@Composable
fun PendantOverlay(
    pendants: List<PendantDoc>,
    scope: String,
    reduced: Boolean,
    modifier: Modifier = Modifier,
) {
    val list = pendants.filter { it.anchor.startsWith(scope + "_") }
    if (list.isEmpty()) return
    Box(modifier) {
        for (item in list) {
            val (align, dx, dy) = anchorOf(item)
            DecoImage(
                url = item.media.displayUrl(reduced),
                modifier = Modifier
                    .align(align)
                    .offset(dx.dp, dy.dp)
                    .size(item.sizeDp.dp),
                reduced = reduced,
            )
        }
    }
}

private fun anchorOf(item: PendantDoc): Triple<Alignment, Float, Float> {
    val half = item.sizeDp / 2f
    val ox = item.offsetX
    val oy = item.offsetY
    return when (item.anchor) {
        "bubble_top_left" -> Triple(Alignment.TopStart, ox - half, oy - half)
        "bubble_bottom_left" -> Triple(Alignment.BottomStart, ox - half, oy + half)
        "bubble_bottom_right" -> Triple(Alignment.BottomEnd, -(ox + half), oy + half)
        "avatar_top_center" -> Triple(Alignment.TopCenter, 0f, oy - half)
        "avatar_bottom_center" -> Triple(Alignment.BottomCenter, 0f, oy + half)
        "avatar_left_center" -> Triple(Alignment.CenterStart, ox - half, 0f)
        "avatar_right_center" -> Triple(Alignment.CenterEnd, -(ox + half), 0f)
        else -> Triple(Alignment.TopEnd, -(ox + half), oy - half)
    }
}

/** 聊天背景动态装饰（7.8）：几团模糊径向渐变，只动偏移量。 */
@Composable
fun ChatBackdrop(background: ChatBackgroundDoc?, reduced: Boolean, modifier: Modifier = Modifier) {
    if (background == null || background.colors.isEmpty()) return
    val colors = remember(background.id) { background.colors.map { parseColor(it) } }
    val transition = rememberInfiniteTransition(label = "chat-bg")
    val shift by transition.animateFloat(
        initialValue = 0f,
        targetValue = 1f,
        animationSpec = infiniteRepeatable(
            animation = tween(durationMillis = background.durationMs.toInt().coerceIn(8000, 40000), easing = LinearEasing),
            repeatMode = RepeatMode.Reverse,
        ),
        label = "shift",
    )
    val phase = if (reduced) 0.5f else shift
    Box(modifier.background(Color.Transparent)) {
        Box(
            Modifier
                .fillMaxSize()
                .drawBehind {
                    val r = size.minDimension * 0.6f
                    for (index in colors.indices) {
                        val color = colors[index]
                        val cx = size.width * (0.15f + 0.32f * index) + (phase - 0.5f) * size.width * 0.16f
                        val cy = size.height * (0.2f + 0.24f * index) + (0.5f - phase) * size.height * 0.14f
                        drawCircle(
                            brush = Brush.radialGradient(
                                colors = listOf(color.copy(alpha = 0.30f), Color.Transparent),
                                center = Offset(cx, cy),
                                radius = r,
                            ),
                            radius = r,
                            center = Offset(cx, cy),
                        )
                    }
                },
        )
    }
}

fun parseColor(hex: String): Color {
    val clean = hex.trim().removePrefix("#")
    val value = clean.toLongOrNull(16) ?: return Color.Transparent
    return when (clean.length) {
        6 -> Color(0xFF000000L or value)
        8 -> Color(value)
        else -> Color.Transparent
    }
}
