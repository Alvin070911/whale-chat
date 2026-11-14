package com.whalechat.whalechat.ui

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.sp

/** 一套配色。浅色是 B 站那套白底粉字，深色是同一套颜色的暗版。 */
data class WhalePalette(
    val bg: Color,
    val panel: Color,
    val surface: Color,
    val surface2: Color,
    val text: Color,
    val muted: Color,
    val accent: Color,
    val teal: Color,
    val danger: Color,
    val mine: Color,
    val ai: Color,
    val other: Color,
)

val BiliPink = Color(0xFFFB7299)
val BiliBlue = Color(0xFF00A1D6)

fun lightPalette(accent: Color = BiliPink) = WhalePalette(
    bg = Color(0xFFF6F7F8),
    panel = Color(0xFFFFFFFF),
    surface = Color(0xFFFFFFFF),
    surface2 = Color(0xFFF1F2F3),
    text = Color(0xFF18191C),
    muted = Color(0xFF9499A0),
    accent = accent,
    teal = BiliBlue,
    danger = Color(0xFFF25D8E),
    mine = accent,
    ai = Color(0xFFEAF7FD),
    other = Color(0xFFFFFFFF),
)

fun darkPalette(accent: Color = BiliPink) = WhalePalette(
    bg = Color(0xFF101114),
    panel = Color(0xFF17181D),
    surface = Color(0xFF1D1F25),
    surface2 = Color(0xFF262931),
    text = Color(0xFFF2F3F5),
    muted = Color(0xFF8C93A0),
    accent = accent,
    teal = BiliBlue,
    danger = Color(0xFFFF5F70),
    mine = accent,
    ai = Color(0xFF14242E),
    other = Color(0xFF1D1F25),
)

val LocalWhale = staticCompositionLocalOf { lightPalette() }

/** 取当前配色：Whale.colors.xxx */
object WhaleColors {
    val current: WhalePalette
        @Composable get() = LocalWhale.current
}

private val typography = Typography(
    bodyLarge = TextStyle(fontSize = 15.sp, lineHeight = 22.sp),
    bodyMedium = TextStyle(fontSize = 14.sp, lineHeight = 21.sp),
    labelSmall = TextStyle(fontSize = 11.sp, fontWeight = FontWeight.Medium),
)

@Composable
fun WhaleTheme(dark: Boolean = false, accent: Color = BiliPink, content: @Composable () -> Unit) {
    val palette = if (dark) darkPalette(accent) else lightPalette(accent)
    val scheme = if (dark) {
        darkColorScheme(
            primary = palette.accent,
            onPrimary = Color.White,
            secondary = palette.teal,
            background = palette.bg,
            onBackground = palette.text,
            surface = palette.surface,
            onSurface = palette.text,
            surfaceVariant = palette.surface2,
            onSurfaceVariant = palette.muted,
            error = palette.danger,
        )
    } else {
        lightColorScheme(
            primary = palette.accent,
            onPrimary = Color.White,
            secondary = palette.teal,
            background = palette.bg,
            onBackground = palette.text,
            surface = palette.surface,
            onSurface = palette.text,
            surfaceVariant = palette.surface2,
            onSurfaceVariant = palette.muted,
            error = palette.danger,
        )
    }
    CompositionLocalProvider(LocalWhale provides palette) {
        MaterialTheme(colorScheme = scheme, typography = typography, content = content)
    }
}
