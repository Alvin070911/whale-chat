package com.whalechat.whalechat.ui

import android.content.Context
import android.os.Build
import android.provider.Settings
import android.animation.ValueAnimator
import androidx.compose.animation.core.CubicBezierEasing

/**
 * Motion Token —— 规范 3.3.2 的 Kotlin 侧唯一实现处。
 * 时长/缓动只能从这里取，页面里不要写裸数字。
 */
object Motion {
    const val FAST = 160
    const val ENTER = 280
    const val FLY = 340
    const val BG = 14_000L
    const val DECO_FLOAT = 3000L
    const val DECO_FADE = 120

    /** 构造有分配开销，只建一次。 */
    val EASE_STANDARD = CubicBezierEasing(0.2f, 0f, 0f, 1f)
    val EASE_ENTER = CubicBezierEasing(0.22f, 1f, 0.36f, 1f)
    val EASE_SPRING_SOFT = CubicBezierEasing(0.34f, 1.56f, 0.64f, 1f)

    const val SLIDE_DP = 8f
    const val FLY_SCALE = 0.94f
    const val PRESS_SCALE = 0.96f

    /** 用户手动覆盖：空 = 跟随系统。 */
    @Volatile
    var override: Boolean? = null

    private var cachedScale = -1f
    private var cachedEnabled = true

    /**
     * 3.5.1：两个来源都读，任一为「关」即视为减弱。
     * areAnimatorsEnabled 覆盖「移除动画」，ANIMATOR_DURATION_SCALE 覆盖速度倍率。
     */
    fun isReduced(context: Context): Boolean {
        override?.let { return it }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            if (!ValueAnimator.areAnimatorsEnabled()) return true
        }
        val scale = try {
            Settings.Global.getFloat(context.contentResolver, Settings.Global.ANIMATOR_DURATION_SCALE, 1f)
        } catch (error: Exception) {
            1f
        }
        return scale == 0f
    }
}
