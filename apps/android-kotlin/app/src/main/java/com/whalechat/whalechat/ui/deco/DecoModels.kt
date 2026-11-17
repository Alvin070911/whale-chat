package com.whalechat.whalechat.ui.deco

import androidx.compose.ui.unit.dp
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.floatOrNull
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.longOrNull

/**
 * 装扮协议（《聊天窗口视觉与动效规范 v2.2》第 4 章）。
 * 解析一律容错：缺字段就用默认值，坏一段只丢一段（3.6 降级总则）。
 */

data class DecoMedia(
    val type: String,
    val url: String,
    val firstFrameUrl: String?,
    val fallbackUrl: String?,
    val decodedBytes: Long,
) {
    /**
     * 实际要加载的地址。
     * 减弱动效时只显示首帧（3.5.1）；没有首帧就退回静态图或原图。
     */
    fun displayUrl(reduced: Boolean): String =
        if (reduced) firstFrameUrl ?: fallbackUrl ?: url else url
}

data class FrameLayer(val role: String, val media: DecoMedia)

data class FloatMotion(val amplitudeDp: Float, val durationMs: Long)

data class AvatarFrameDoc(
    val id: String,
    val outerRatio: Float,
    val innerSafeRatio: Float,
    val maskShape: String,
    val layers: List<FrameLayer>,
    val floating: FloatMotion?,
) {
    val behind: FrameLayer? get() = layers.firstOrNull { it.role == "behind" }
    val front: FrameLayer? get() = layers.firstOrNull { it.role == "front" }
}

data class BubbleSideDoc(
    val bgUrlAndroid: String,
    val bgUrlWeb: String,
    val bgUrlDarkWeb: String?,
    val slice: Int,
    val borderWidthDp: Float,
    val padTop: Float,
    val padRight: Float,
    val padBottom: Float,
    val padLeft: Float,
    val textLight: String?,
    val textDark: String?,
)

/** 动图气泡的流光叠层（扩展字段）。 */
data class BubbleAnimatedDoc(
    val type: String,
    val url: String,
    val firstFrameUrl: String?,
    val opacity: Float,
)

data class BubbleSkinSide(
    val fill: String,
    val border: String,
)

data class BubbleSkinDoc(
    val incoming: BubbleSkinSide,
    val outgoing: BubbleSkinSide,
    val ornamentLeft: String? = null,
    val ornamentRight: String? = null,
)

data class BubbleThemeDoc(
    val id: String,
    val skin: BubbleSkinDoc? = null,
    val animated: BubbleAnimatedDoc? = null,
    val incoming: BubbleSideDoc,
    val outgoing: BubbleSideDoc,
    val textLight: String,
    val textDark: String,
    val maxWidthRatio: Float,
)

data class PendantDoc(
    val id: String,
    val anchor: String,
    val offsetX: Float,
    val offsetY: Float,
    val sizeDp: Float,
    val media: DecoMedia,
    val motionType: String?,
    val amplitudeDp: Float,
    val durationMs: Long,
)

data class ChatBackgroundDoc(val id: String, val colors: List<String>, val durationMs: Long)

data class Decoration(
    val enabled: Boolean,
    /** 这份装扮是哪台设备/人的（pc / deviceId / dsh） */
    val userId: String = "",
    val frame: AvatarFrameDoc?,
    val bubble: BubbleThemeDoc?,
    val pendants: List<PendantDoc>,
    val background: ChatBackgroundDoc?,
)

/** 一份完整的装扮状态：自己 / 对端。 */
data class DecoState(
    val self: Decoration?,
    val peer: Decoration?,
    /** 每个会说话的实体各自的装扮：键是 pc / deviceId / mobile / dsh */
    val byUser: Map<String, Decoration?> = emptyMap(),
    /** 自定义头像：owner（pc / dsh / deviceId） → 媒体 id */
    val avatars: Map<String, String> = emptyMap(),
) {
    fun of(mine: Boolean): Decoration? = if (mine) self else peer

    /**
     * 按「谁发的」取装扮。多设备/群聊里只有这条路径是对的，
     * 找不到就退回自己/对端，再找不到就不装扮（规范 3.6）。
     */
    fun forSender(senderId: String?, sender: String, myDeviceId: String?): Decoration? {
        val key = senderId?.takeIf { it.isNotEmpty() } ?: sender
        byUser[key]?.let { return it }
        // 老消息没 senderId：sender 是 mobile 就当是自己
        if (key == "mobile") return self
        if (key == "pc") return peer
        if (key == "dsh") return byUser["dsh"]
        if (myDeviceId != null && key == myDeviceId) return self
        return peer
    }
}

/** 手机自己的选择（发给主机的 deco/set）。 */
data class DecoSelection(
    val enable: Boolean = true,
    val frame: String? = null,
    val bubble: String? = null,
    val pendants: List<String> = emptyList(),
    val background: String? = null,
)

/** 一个会话该用谁的头像：AI → 大肥鱼，单聊 → 对端设备，群 → 没有（用群图标）。 */
fun conversationAvatarOwner(kind: String, peerUserId: String?): String? = when (kind) {
    "ai" -> "dsh"
    "chat" -> peerUserId?.takeIf { it.isNotEmpty() }
    else -> null
}

/** 头像该按什么形状剪裁（规范 4.3 的 mask_shape），没有框就沿用 App 的圆角方块。 */
fun avatarMaskShape(shape: String?): androidx.compose.ui.graphics.Shape = when (shape) {
    "circle" -> androidx.compose.foundation.shape.CircleShape
    "square" -> androidx.compose.foundation.shape.RoundedCornerShape(2.dp)
    else -> androidx.compose.foundation.shape.RoundedCornerShape(10.dp)
}

/** 头像核心尺寸：缩进框的视觉内圈（outer_ratio × inner_safe_ratio），不露到框外。 */
fun avatarCoreSize(frame: AvatarFrameDoc?, sizeDp: Float): Float {
    if (frame == null) return sizeDp
    // 框外径 = size × outerRatio，内圈 = 再乘 innerSafeRatio；头像要正好铺满内圈
    val hole = frame.outerRatio * frame.innerSafeRatio
    return sizeDp * hole.coerceIn(0.5f, 3f)
}

object DecoParser {
    private fun JsonObject?.str(key: String): String? =
        (this?.get(key) as? JsonPrimitive)?.contentOrNull?.takeIf { it.isNotEmpty() }

    private fun JsonObject?.num(key: String, fallback: Float): Float =
        (this?.get(key) as? JsonPrimitive)?.floatOrNull ?: fallback

    private fun JsonObject?.int(key: String, fallback: Int): Int =
        (this?.get(key) as? JsonPrimitive)?.intOrNull ?: fallback

    private fun JsonObject?.bool(key: String, fallback: Boolean): Boolean =
        (this?.get(key) as? JsonPrimitive)?.booleanOrNull ?: fallback

    private fun JsonObject?.obj(key: String): JsonObject? = this?.get(key) as? JsonObject

    private fun clamp(value: Float, min: Float, max: Float): Float = value.coerceIn(min, max)

    /** 第 12 章：只认随包的 bundled:// 和 https 外链。 */
    private fun allowed(url: String): Boolean {
        if (url.startsWith("bundled://deco/")) {
            return url.removePrefix("bundled://deco/").matches(Regex("[A-Za-z0-9_.-]+"))
        }
        return url.startsWith("https://")
    }

    /** bundled://deco/x.png 是随包发的相对路径，这里换成主机地址。 */
    private fun abs(url: String, base: String): String {
        // 用户上传的装饰资源
    if (url.startsWith("bundled://media/")) return base + "/media/" + url.substringAfter("bundled://media/")
    if (url.startsWith("bundled://deco/")) return base + "/deco/" + url.substringAfter("bundled://deco/")
        return url
    }

    private fun media(raw: JsonObject?, base: String): DecoMedia? {
        val url = raw.str("url") ?: return null
        if (!allowed(url)) return null
        val declared = raw.str("type") ?: "static"
        val type = if (declared in setOf("static", "animated_webp", "lottie", "apng")) declared else "static"
        return DecoMedia(
            type = type,
            url = abs(url, base),
            firstFrameUrl = raw.str("first_frame_url")?.takeIf { allowed(it) }?.let { abs(it, base) },
            fallbackUrl = raw.str("fallback_static_url")?.takeIf { allowed(it) }?.let { abs(it, base) },
            decodedBytes = (raw?.get("decoded_bytes_estimate") as? JsonPrimitive)?.longOrNull ?: 0L,
        )
    }

    private fun side(raw: JsonObject?, base: String): BubbleSideDoc? {
        val web = raw.str("bg_url_web") ?: return null
        if (!allowed(web)) return null
        val border = clamp(raw.num("border_width_dp", 14f), 4f, 20f)
        val padding = raw.obj("padding")
        fun pad(key: String) = maxOf(border, clamp(padding.num(key, border), 0f, 48f))
        val color = raw.obj("text_color")
        return BubbleSideDoc(
            bgUrlAndroid = abs(raw.str("bg_url_android") ?: web, base),
            bgUrlWeb = abs(web, base),
            bgUrlDarkWeb = raw.str("bg_url_dark_web")?.let { abs(it, base) },
            // slice 是源图像素，= border_width_dp * 3（5.2），这里做一次合理性夹取
            slice = clamp(raw.num("slice", border * 3f), 9f, 120f).toInt(),
            borderWidthDp = border,
            padTop = pad("top"),
            padRight = pad("right"),
            padBottom = pad("bottom"),
            padLeft = pad("left"),
            textLight = color.str("light"),
            textDark = color.str("dark"),
        )
    }

    private fun frame(raw: JsonObject?, base: String): AvatarFrameDoc? {
        if (raw == null) return null
        val layers = mutableListOf<FrameLayer>()
        val list = raw["layers"] as? JsonArray ?: JsonArray(emptyList())
        for (item in list.take(2)) {
            val layer = item as? JsonObject ?: continue
            val m = media(layer.obj("media"), base) ?: continue
            layers.add(FrameLayer(layer.str("role") ?: "front", m))
        }
        if (layers.isEmpty()) return null
        val floating = raw.obj("floating")
        return AvatarFrameDoc(
            id = raw.str("id") ?: "frame",
            outerRatio = clamp(raw.num("outer_ratio", 1.4f), 1f, 2f),
            innerSafeRatio = clamp(raw.num("inner_safe_ratio", 0.85f), 0.5f, 1f),
            maskShape = raw.str("mask_shape") ?: "circle",
            layers = layers,
            floating = if (floating != null) {
                FloatMotion(
                    amplitudeDp = clamp(floating.num("amplitude_dp", 3f), 0f, 8f),
                    durationMs = clamp(floating.num("duration_ms", 3000f), 1200f, 6000f).toLong(),
                )
            } else null,
        )
    }

    private fun bubble(raw: JsonObject?, base: String): BubbleThemeDoc? {
        if (raw == null) return null
        val incoming = side(raw.obj("incoming"), base) ?: return null
        val outgoing = side(raw.obj("outgoing"), base) ?: return null
        val colors = raw.obj("text_color")
        val rawSkin = raw.obj("skin")
        val skin = if (rawSkin == null || rawSkin.isEmpty()) null else run {
            val str = { v: JsonElement? -> (v as? JsonPrimitive)?.contentOrNull }
            val pick = { v: JsonObject? -> BubbleSkinSide(
                fill = str(v?.get("fill")) ?: "#888888",
                border = str(v?.get("border")) ?: "#666666",
            ) }
            val urls = rawSkin["ornament_urls"] as? JsonObject
            val l = (urls?.get("left") as? JsonPrimitive)?.contentOrNull?.takeIf { allowed(it) }
            val r = (urls?.get("right") as? JsonPrimitive)?.contentOrNull?.takeIf { allowed(it) }
            BubbleSkinDoc(
                incoming = pick(rawSkin["incoming"] as? JsonObject),
                outgoing = pick(rawSkin["outgoing"] as? JsonObject),
                ornamentLeft = l?.let { abs(it, base) },
                ornamentRight = r?.let { abs(it, base) },
            )
        }
        val rawAnimated = raw.obj("animated")
        val animUrl = rawAnimated.str("url")?.takeIf { allowed(it) }
        val animated = if (animUrl == null) null else BubbleAnimatedDoc(
            type = if (rawAnimated.str("type") == "animated_webp") "animated_webp" else "apng",
            url = abs(animUrl, base),
            firstFrameUrl = rawAnimated.str("first_frame_url")?.takeIf { allowed(it) }?.let { abs(it, base) },
            opacity = clamp(rawAnimated.num("opacity", 0.55f), 0f, 1f),
        )
        return BubbleThemeDoc(
            id = raw.str("id") ?: "bubble",
            skin = skin,
            animated = animated,
            incoming = incoming,
            outgoing = outgoing,
            textLight = colors.str("light") ?: "#1B2430",
            textDark = colors.str("dark") ?: "#E8EEF9",
            maxWidthRatio = clamp(raw.num("bubble_max_width_ratio", 0.62f), 0.4f, 0.9f),
        )
    }

    fun parse(raw: JsonObject?, base: String = ""): Decoration? {
        if (raw == null) return null
        val enabled = raw.bool("enable_decoration", true)
        val userId = raw.str("user_id") ?: ""
        if (!enabled) {
            return Decoration(false, userId, null, null, emptyList(), null)
        }
        val pendants = mutableListOf<PendantDoc>()
        val list = raw["pendants"] as? JsonArray ?: JsonArray(emptyList())
        for (item in list.take(3)) {
            val obj = item as? JsonObject ?: continue
            val m = media(obj.obj("media"), base) ?: continue
            val offset = obj.obj("offset")
            val motion = obj.obj("motion")
            val anchor = obj.str("anchor")
                ?.takeIf { it in ANCHORS } ?: "bubble_top_right"
            pendants.add(
                PendantDoc(
                    id = obj.str("id") ?: "pendant",
                    anchor = anchor,
                    offsetX = clamp(offset.num("x", 0f), -64f, 64f),
                    offsetY = clamp(offset.num("y", 0f), -64f, 64f),
                    sizeDp = clamp(obj.num("size_dp", 24f), 12f, 64f),
                    media = m,
                    motionType = motion.str("type"),
                    amplitudeDp = clamp(motion.num("amplitude_dp", 5f), 0f, 12f),
                    durationMs = clamp(motion.num("duration_ms", 3000f), 1200f, 6000f).toLong(),
                ),
            )
        }
        val bg = raw.obj("chat_background")
        val colors = (bg?.get("colors") as? JsonArray)?.mapNotNull { (it as? JsonPrimitive)?.contentOrNull } ?: emptyList()
        return Decoration(
            enabled = true,
            userId = userId,
            frame = frame(raw.obj("avatar_frame"), base),
            bubble = bubble(raw.obj("bubble_theme"), base),
            pendants = pendants,
            background = if (colors.isEmpty()) null else ChatBackgroundDoc(
                id = bg.str("id") ?: "bg",
                colors = colors.take(4),
                durationMs = clamp(bg.num("duration_ms", 14000f), 8000f, 40000f).toLong(),
            ),
        )
    }

    private val ANCHORS = setOf(
        "bubble_top_left", "bubble_top_right", "bubble_bottom_left", "bubble_bottom_right",
        "avatar_top_center", "avatar_bottom_center", "avatar_left_center", "avatar_right_center",
    )
}