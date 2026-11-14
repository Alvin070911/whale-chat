package com.whalechat.whalechat.ui

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Typography
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.sp

// B 站配色：主色粉 #FB7299，辅色蓝 #00A1D6，背景走官方那种浅灰白
val WhaleBg = Color(0xFFF6F7F8)
val WhalePanel = Color(0xFFFFFFFF)
val WhaleSurface = Color(0xFFFFFFFF)
val WhaleSurface2 = Color(0xFFF1F2F3)
val WhaleLine = Color(0xFFE5E7EA)
val WhaleText = Color(0xFF18191C)
val WhaleMuted = Color(0xFF9499A0)
val WhaleAccent = Color(0xFFFB7299)
val WhaleTeal = Color(0xFF00A1D6)
val WhaleDanger = Color(0xFFF25D8E)

/** 我的气泡（粉底白字） */
val BubbleMine = Color(0xFFFB7299)

/** 大肥鱼的气泡（B 站蓝淡淡的底） */
val BubbleAi = Color(0xFFEAF7FD)

/** 其它对端气泡（白底） */
val BubbleOther = Color(0xFFFFFFFF)

private val scheme = lightColorScheme(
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
