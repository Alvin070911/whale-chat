package com.whalechat.whalechat.ui

import androidx.compose.foundation.layout.size
import androidx.compose.material3.Icon
import androidx.compose.material3.LocalContentColor
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.whalechat.whalechat.R

/**
 * 界面图标：几何唯一来源是 res/drawable/ic_*.xml（由 tools/build_icons.py 生成，
 * 和桌面 Icons.tsx 同一套 24×24 路径）。这里只做尺寸 / 着色封装，不再手写 Canvas 路径。
 */

@Composable
private fun Glyph(res: Int, size: Dp, color: Color) {
    Icon(
        painter = painterResource(res),
        contentDescription = null,
        modifier = Modifier.size(size),
        tint = if (color == Color.Unspecified) LocalContentColor.current else color,
    )
}

@Composable
fun WhaleIcon(size: Dp = 24.dp, color: Color = Color.Unspecified) = Glyph(R.drawable.ic_whale, size, color)

@Composable
fun ChatIcon(size: Dp = 20.dp, color: Color = Color.Unspecified) = Glyph(R.drawable.ic_chat, size, color)

@Composable
fun SmileIcon(size: Dp = 20.dp, color: Color = Color.Unspecified) = Glyph(R.drawable.ic_smile, size, color)

@Composable
fun PencilIcon(size: Dp = 18.dp, color: Color = Color.Unspecified) = Glyph(R.drawable.ic_pencil, size, color)

@Composable
fun CloseIcon(size: Dp = 16.dp, color: Color = Color.Unspecified) = Glyph(R.drawable.ic_close, size, color)

@Composable
fun ChevronLeftIcon(size: Dp = 18.dp, color: Color = Color.Unspecified) =
    Glyph(R.drawable.ic_chevron_left, size, color)

@Composable
fun SparkIcon(size: Dp = 14.dp, color: Color = Color.Unspecified) = Glyph(R.drawable.ic_spark, size, color)

@Composable
fun VideoIcon(size: Dp = 20.dp, color: Color = Color.Unspecified) = Glyph(R.drawable.ic_video, size, color)

@Composable
fun FileIcon(size: Dp = 20.dp, color: Color = Color.Unspecified) = Glyph(R.drawable.ic_file, size, color)

@Composable
fun AlbumIcon(size: Dp = 20.dp, color: Color = Color.Unspecified) = Glyph(R.drawable.ic_album, size, color)

@Composable
fun CameraIcon(size: Dp = 20.dp, color: Color = Color.Unspecified) = Glyph(R.drawable.ic_camera, size, color)

@Composable
fun AtIcon(size: Dp = 20.dp, color: Color = Color.Unspecified) = Glyph(R.drawable.ic_at, size, color)

@Composable
fun WhaleHeart(size: Dp = 14.dp, color: Color = Color.Unspecified, filled: Boolean = false) =
    Glyph(if (filled) R.drawable.ic_heart_filled else R.drawable.ic_heart, size, color)

@Composable
fun WhaleCheck(size: Dp = 12.dp, color: Color = Color.Unspecified) = Glyph(R.drawable.ic_check, size, color)

@Composable
fun WhaleDoubleCheck(size: Dp = 14.dp, color: Color = Color.Unspecified) =
    Glyph(R.drawable.ic_double_check, size, color)

/** 时间线里的状态：已经发出去 / 对方收到 / 对方读了。 */
@Composable
fun MessageStatusGlyph(status: String, color: Color) {
    when (status) {
        "sent" -> WhaleCheck(size = 10.dp, color = color)
        "delivered", "read" -> WhaleDoubleCheck(size = 13.dp, color = color)
        else -> Unit
    }
}
