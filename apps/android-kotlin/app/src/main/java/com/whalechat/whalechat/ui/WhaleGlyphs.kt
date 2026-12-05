package com.whalechat.whalechat.ui

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp

/**
 * 手绘界面图标，和桌面端 Icons.tsx 同一套形状：24×24 网格、圆头圆角线条。
 * 不使用 emoji，也不依赖 material-icons 包。
 */

private fun Modifier.glyph(size: Dp) = this.size(size)

@Composable
private fun Glyph(size: Dp, color: Color, draw: DrawScope.(Float) -> Unit) {
    Canvas(Modifier.glyph(size)) {
        val k = this.size.minDimension / 24f
        draw(k)
    }
}

private fun DrawScope.strokePath(path: Path, color: Color, k: Float, width: Float = 1.9f) {
    drawPath(
        path,
        color,
        style = Stroke(width = width * k, cap = StrokeCap.Round, join = StrokeJoin.Round),
    )
}

@Composable
fun WhaleIcon(size: Dp = 24.dp, color: Color = Color.Unspecified) = Glyph(size, color) { k ->
    val body = Path().apply {
        moveTo(4.6f * k, 13.6f * k)
        cubicTo(4.6f * k, 10.2f * k, 7.6f * k, 8.1f * k, 11f * k, 8.1f * k)
        cubicTo(14.6f * k, 8.1f * k, 17.5f * k, 10.5f * k, 17.5f * k, 13.6f * k)
        cubicTo(17.5f * k, 16.3f * k, 14.6f * k, 18.2f * k, 11f * k, 18.2f * k)
        cubicTo(7.6f * k, 18.2f * k, 4.6f * k, 16.5f * k, 4.6f * k, 13.6f * k)
        close()
    }
    strokePath(body, color, k, 1.7f)
    val tail = Path().apply {
        moveTo(17.6f * k, 11.3f * k)
        lineTo(21f * k, 9.1f * k)
        lineTo(21f * k, 15.5f * k)
        lineTo(17.6f * k, 13.3f * k)
        close()
    }
    drawPath(tail, color)
    drawCircle(color, radius = 0.9f * k, center = Offset(8.3f * k, 12.5f * k))
    val spout = Path().apply {
        moveTo(9.6f * k, 7.3f * k)
        cubicTo(9.6f * k, 5.8f * k, 10.4f * k, 5f * k, 11.3f * k, 4.3f * k)
    }
    strokePath(spout, color, k, 1.7f)
}

@Composable
fun ChatIcon(size: Dp = 20.dp, color: Color = Color.Unspecified) = Glyph(size, color) { k ->
    val bubble = Path().apply {
        moveTo(7f * k, 5f * k)
        lineTo(17f * k, 5f * k)
        cubicTo(18.1f * k, 5f * k, 19f * k, 5.9f * k, 19f * k, 7f * k)
        lineTo(19f * k, 15f * k)
        cubicTo(19f * k, 16.1f * k, 18.1f * k, 17f * k, 17f * k, 17f * k)
        lineTo(9.5f * k, 17f * k)
        lineTo(5f * k, 20.8f * k)
        lineTo(5f * k, 7f * k)
        cubicTo(5f * k, 5.9f * k, 5.9f * k, 5f * k, 7f * k, 5f * k)
        close()
    }
    strokePath(bubble, color, k, 1.7f)
    strokePath(
        Path().apply { moveTo(8.6f * k, 9.8f * k); lineTo(15.4f * k, 9.8f * k) },
        color, k, 1.5f,
    )
    strokePath(
        Path().apply { moveTo(8.6f * k, 13f * k); lineTo(12.6f * k, 13f * k) },
        color, k, 1.5f,
    )
}

@Composable
fun SmileIcon(size: Dp = 20.dp, color: Color = Color.Unspecified) = Glyph(size, color) { k ->
    drawCircle(color, radius = 8.3f * k, center = Offset(12f * k, 12f * k), style = Stroke(width = 1.9f * k))
    drawCircle(color, radius = 0.75f * k, center = Offset(9.4f * k, 9.9f * k))
    drawCircle(color, radius = 0.75f * k, center = Offset(14.6f * k, 9.9f * k))
    val mouth = Path().apply {
        moveTo(8.9f * k, 14.1f * k)
        cubicTo(9.7f * k, 15.4f * k, 10.8f * k, 16f * k, 12f * k, 16f * k)
        cubicTo(13.2f * k, 16f * k, 14.3f * k, 15.4f * k, 15.1f * k, 14.1f * k)
    }
    strokePath(mouth, color, k, 1.7f)
}

@Composable
fun PencilIcon(size: Dp = 18.dp, color: Color = Color.Unspecified) = Glyph(size, color) { k ->
    val pencil = Path().apply {
        moveTo(4f * k, 20f * k)
        lineTo(5.1f * k, 15.7f * k)
        lineTo(16f * k, 4.8f * k)
        lineTo(19.2f * k, 8f * k)
        lineTo(8.3f * k, 18.9f * k)
        close()
    }
    strokePath(pencil, color, k, 1.7f)
    strokePath(Path().apply { moveTo(14.6f * k, 6.2f * k); lineTo(17.8f * k, 9.4f * k) }, color, k, 1.5f)
}

@Composable
fun CloseIcon(size: Dp = 16.dp, color: Color = Color.Unspecified) = Glyph(size, color) { k ->
    strokePath(Path().apply { moveTo(6f * k, 6f * k); lineTo(18f * k, 18f * k) }, color, k, 1.9f)
    strokePath(Path().apply { moveTo(18f * k, 6f * k); lineTo(6f * k, 18f * k) }, color, k, 1.9f)
}

@Composable
fun ChevronLeftIcon(size: Dp = 18.dp, color: Color = Color.Unspecified) = Glyph(size, color) { k ->
    strokePath(Path().apply { moveTo(14.5f * k, 5.5f * k); lineTo(7.5f * k, 12f * k); lineTo(14.5f * k, 18.5f * k) }, color, k, 2f)
}

@Composable
fun SparkIcon(size: Dp = 14.dp, color: Color = Color.Unspecified) = Glyph(size, color) { k ->
    val big = Path().apply {
        moveTo(11f * k, 4.2f * k)
        lineTo(12.5f * k, 8.5f * k)
        lineTo(16.8f * k, 10f * k)
        lineTo(12.5f * k, 11.5f * k)
        lineTo(11f * k, 15.8f * k)
        lineTo(9.5f * k, 11.5f * k)
        lineTo(5.2f * k, 10f * k)
        lineTo(9.5f * k, 8.5f * k)
        close()
    }
    strokePath(big, color, k, 1.6f)
    val small = Path().apply {
        moveTo(18f * k, 15.4f * k)
        lineTo(18.8f * k, 17.6f * k)
        lineTo(21f * k, 18.4f * k)
        lineTo(18.8f * k, 19.2f * k)
        lineTo(18f * k, 21.4f * k)
        lineTo(17.2f * k, 19.2f * k)
        lineTo(15f * k, 18.4f * k)
        lineTo(17.2f * k, 17.6f * k)
        close()
    }
    strokePath(small, color, k, 1.4f)
}

@Composable
fun VideoIcon(size: Dp = 20.dp, color: Color = Color.Unspecified) = Glyph(size, color) { k ->
    drawRoundRect(
        color = color,
        topLeft = Offset(3f * k, 7f * k),
        size = Size(13.5f * k, 10f * k),
        cornerRadius = CornerRadius(2f * k),
        style = Stroke(width = 1.7f * k),
    )
    val lens = Path().apply {
        moveTo(16.5f * k, 10.6f * k)
        lineTo(21f * k, 8.2f * k)
        lineTo(21f * k, 15.8f * k)
        lineTo(16.5f * k, 13.4f * k)
        close()
    }
    drawPath(lens, color)
}

@Composable
fun FileIcon(size: Dp = 20.dp, color: Color = Color.Unspecified) = Glyph(size, color) { k ->
    val sheet = Path().apply {
        moveTo(14f * k, 3f * k)
        lineTo(6.5f * k, 3f * k)
        cubicTo(5.7f * k, 3f * k, 5f * k, 3.7f * k, 5f * k, 4.5f * k)
        lineTo(5f * k, 19.5f * k)
        cubicTo(5f * k, 20.3f * k, 5.7f * k, 21f * k, 6.5f * k, 21f * k)
        lineTo(17.5f * k, 21f * k)
        cubicTo(18.3f * k, 21f * k, 19f * k, 20.3f * k, 19f * k, 19.5f * k)
        lineTo(19f * k, 8f * k)
        close()
    }
    strokePath(sheet, color, k, 1.7f)
    strokePath(Path().apply { moveTo(14f * k, 3f * k); lineTo(14f * k, 8f * k); lineTo(19f * k, 8f * k) }, color, k, 1.5f)
    strokePath(Path().apply { moveTo(8.5f * k, 13f * k); lineTo(15.5f * k, 13f * k) }, color, k, 1.5f)
    strokePath(Path().apply { moveTo(8.5f * k, 16.5f * k); lineTo(12.5f * k, 16.5f * k) }, color, k, 1.5f)
}

@Composable
fun AlbumIcon(size: Dp = 20.dp, color: Color = Color.Unspecified) = Glyph(size, color) { k ->
    drawRoundRect(
        color = color,
        topLeft = Offset(3.5f * k, 5f * k),
        size = Size(17f * k, 14f * k),
        cornerRadius = CornerRadius(2.5f * k),
        style = Stroke(width = 1.7f * k),
    )
    drawCircle(color, radius = 1.4f * k, center = Offset(8.5f * k, 10f * k))
    strokePath(
        Path().apply { moveTo(20.5f * k, 17f * k); lineTo(14.5f * k, 11f * k); lineTo(4.5f * k, 19f * k) },
        color, k, 1.7f,
    )
}

@Composable
fun CameraIcon(size: Dp = 20.dp, color: Color = Color.Unspecified) = Glyph(size, color) { k ->
    val body = Path().apply {
        moveTo(3.5f * k, 8.6f * k)
        cubicTo(3.5f * k, 7.5f * k, 4.4f * k, 6.6f * k, 5.5f * k, 6.6f * k)
        lineTo(7.5f * k, 6.6f * k)
        lineTo(8.7f * k, 4.6f * k)
        lineTo(15.3f * k, 4.6f * k)
        lineTo(16.5f * k, 6.6f * k)
        lineTo(18.5f * k, 6.6f * k)
        cubicTo(19.6f * k, 6.6f * k, 20.5f * k, 7.5f * k, 20.5f * k, 8.6f * k)
        lineTo(20.5f * k, 17f * k)
        cubicTo(20.5f * k, 18.1f * k, 19.6f * k, 19f * k, 18.5f * k, 19f * k)
        lineTo(5.5f * k, 19f * k)
        cubicTo(4.4f * k, 19f * k, 3.5f * k, 18.1f * k, 3.5f * k, 17f * k)
        close()
    }
    strokePath(body, color, k, 1.7f)
    drawCircle(color, radius = 3.2f * k, center = Offset(12f * k, 12.6f * k), style = Stroke(width = 1.7f * k))
}

@Composable
fun WhaleHeart(size: Dp = 14.dp, color: Color = Color.Unspecified, filled: Boolean = false) = Glyph(size, color) { k ->
    val path = Path().apply {
        moveTo(12f * k, 20.4f * k)
        cubicTo(9.4f * k, 18.4f * k, 4.4f * k, 15f * k, 4.4f * k, 10.7f * k)
        cubicTo(4.4f * k, 8.2f * k, 6.3f * k, 6.5f * k, 8.6f * k, 6.5f * k)
        cubicTo(10.2f * k, 6.5f * k, 11.4f * k, 7.4f * k, 12f * k, 8.4f * k)
        cubicTo(12.6f * k, 7.4f * k, 13.8f * k, 6.5f * k, 15.4f * k, 6.5f * k)
        cubicTo(17.7f * k, 6.5f * k, 19.6f * k, 8.2f * k, 19.6f * k, 10.7f * k)
        cubicTo(19.6f * k, 15f * k, 14.6f * k, 18.4f * k, 12f * k, 20.4f * k)
        close()
    }
    if (filled) drawPath(path, color) else strokePath(path, color, k, 1.8f)
}

@Composable
fun WhaleCheck(size: Dp = 12.dp, color: Color = Color.Unspecified) = Glyph(size, color) { k ->
    strokePath(Path().apply { moveTo(5f * k, 12.6f * k); lineTo(9.4f * k, 17f * k); lineTo(19f * k, 7.4f * k) }, color, k, 2.2f)
}

@Composable
fun WhaleDoubleCheck(size: Dp = 14.dp, color: Color = Color.Unspecified) = Glyph(size, color) { k ->
    strokePath(Path().apply { moveTo(1.6f * k, 12.8f * k); lineTo(5.6f * k, 16.8f * k); lineTo(14.2f * k, 8.6f * k) }, color, k, 2.2f)
    strokePath(Path().apply { moveTo(9.2f * k, 12.8f * k); lineTo(13.2f * k, 16.8f * k); lineTo(21.8f * k, 8.6f * k) }, color, k, 2.2f)
}

/** 时间线里的状态：已经发出去 / 对方收到 / 对方读了。 */
@Composable
fun MessageStatusGlyph(status: String, color: Color) {
    when (status) {
        "sent" -> WhaleCheck(size = 10.dp, color = color)
        "delivered", "read" -> WhaleDoubleCheck(size = 13.dp, color = color)
        else -> Unit
    }
}
