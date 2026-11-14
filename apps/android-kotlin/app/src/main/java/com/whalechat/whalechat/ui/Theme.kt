package com.whalechat.whalechat.ui

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.sp

val WhaleBg = Color(0xFF060A14)
val WhalePanel = Color(0xFF0C1424)
val WhaleSurface = Color(0xFF121C2F)
val WhaleSurface2 = Color(0xFF18243C)
val WhaleLine = Color(0xFF1F2D49)
val WhaleText = Color(0xFFE9EEFB)
val WhaleMuted = Color(0xFF8095B8)
val WhaleAccent = Color(0xFF3D7DFF)
val WhaleTeal = Color(0xFF24D3C4)
val WhaleDanger = Color(0xFFFF5F70)

private val scheme = darkColorScheme(
    primary = WhaleAccent,
    onPrimary = Color.White,
    secondary = WhaleTeal,
    background = WhaleBg,
    onBackground = WhaleText,
    surface = WhaleSurface,
    onSurface = WhaleText,
    surfaceVariant = WhaleSurface2,
    onSurfaceVariant = WhaleMuted,
    error = WhaleDanger,
)

private val typography = Typography(
    bodyLarge = TextStyle(fontSize = 15.sp, lineHeight = 22.sp),
    bodyMedium = TextStyle(fontSize = 14.sp, lineHeight = 21.sp),
    labelSmall = TextStyle(fontSize = 11.sp, fontWeight = FontWeight.Medium),
)

@Composable
fun WhaleTheme(content: @Composable () -> Unit) {
    MaterialTheme(colorScheme = scheme, typography = typography, content = content)
}
