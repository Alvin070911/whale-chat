package com.whalechat.whalechat.data

import android.content.Context
import com.whalechat.whalechat.protocol.Base64
import com.whalechat.whalechat.protocol.Crypto

/** 本机设置：服务器地址、设备身份、配对状态。 */
class AppPrefs(context: Context) {
    private val prefs = context.getSharedPreferences("whalechat", Context.MODE_PRIVATE)

    var host: String
        get() = prefs.getString("host", "") ?: ""
        set(value) = prefs.edit().putString("host", value).apply()

    var port: Int
        get() = prefs.getInt("port", 47800)
        set(value) = prefs.edit().putInt("port", value).apply()

    var deviceName: String
        get() = prefs.getString("deviceName", android.os.Build.MODEL) ?: "手机"
        set(value) = prefs.edit().putString("deviceName", value).apply()

    var deviceId: String?
        get() = prefs.getString("deviceId", null)
        set(value) = prefs.edit().putString("deviceId", value).apply()

    var hostPublicKey: String?
        get() = prefs.getString("hostPublicKey", null)
        set(value) = prefs.edit().putString("hostPublicKey", value).apply()

    /** 任意键值：给公告已读这类小状态用。 */
    fun getString(key: String, fallback: String): String = prefs.getString(key, fallback) ?: fallback

    fun putString(key: String, value: String) {
        prefs.edit().putString(key, value).apply()
    }

    /** 64 字节会话密钥（base64），配对后保存，重连时直接用。 */
    var masterKey: String?
        get() = prefs.getString("masterKey", null)
        set(value) = prefs.edit().putString("masterKey", value).apply()

    /** 置顶的会话 id（逗号分隔）。 */
    var pinnedIds: Set<String>
        get() = (prefs.getString("pinnedIds", "") ?: "").split(",").filter { it.isNotBlank() }.toSet()
        set(value) = prefs.edit().putString("pinnedIds", value.joinToString(",")).apply()

    /** 昵称 / 签名 / 鲸聊号（"我的"页用）。 */
    var nickname: String
        get() = prefs.getString("nickname", "") ?: ""
        set(value) = prefs.edit().putString("nickname", value).apply()

    var signature: String
        get() = prefs.getString("signature", "") ?: ""
        set(value) = prefs.edit().putString("signature", value).apply()

    /** 鲸聊号：没有就按设备 id 生成一个稳定的短号。 */
    val whaleId: String
        get() {
            val stored = prefs.getString("whaleId", "") ?: ""
            if (stored.isNotEmpty()) return stored
            val seed = (deviceId + "whale").hashCode().toLong() and 0x7FFFFFFF
            val value = (seed % 9000000 + 1000000).toString()
            prefs.edit().putString("whaleId", value).apply()
            return value
        }

    /** 气泡圆角（dp）。 */
    var bubbleRadius: Int?
        get() = prefs.getInt("bubbleRadius", 0).takeIf { it > 0 }
        set(value) = prefs.edit().putInt("bubbleRadius", value ?: 0).apply()

    /** 头像光环。 */
    var syncWithPc: Boolean
        get() = prefs.getBoolean("sync_with_pc", false)
        set(value) = prefs.edit().putBoolean("sync_with_pc", value).apply()

    /** 文字大小：0.9 小 / 1.0 标准 / 1.15 大 */
    var fontScale: Float
        get() = prefs.getFloat("font_scale", 1f)
        set(value) = prefs.edit().putFloat("font_scale", value).apply()

    /** 图片最大宽度（dp） */
    var imageMaxWidth: Int
        get() = prefs.getInt("image_max_width", 260)
        set(value) = prefs.edit().putInt("image_max_width", value).apply()

    /** 表情包大小（dp） */
    var stickerSize: Int
        get() = prefs.getInt("sticker_size", 96)
        set(value) = prefs.edit().putInt("sticker_size", value).apply()

    var avatarRing: Boolean
        get() = prefs.getBoolean("avatarRing", false)
        set(value) = prefs.edit().putBoolean("avatarRing", value).apply()

    var theme: String
        get() = prefs.getString("theme", "light") ?: "light"
        set(value) = prefs.edit().putString("theme", value).apply()

    /** 动效强度：auto 跟随系统 / full 全开 / reduced 减弱。 */
    var motionMode: String
        get() = prefs.getString("motionMode", "auto") ?: "auto"
        set(value) = prefs.edit().putString("motionMode", value).apply()

    // ---- 装扮（规范第 4 章）：本机选择，连上主机后同步过去 ----

    var decoFrame: String
        get() = prefs.getString("decoFrame", "") ?: ""
        set(value) = prefs.edit().putString("decoFrame", value).apply()

    var decoBubble: String
        get() = prefs.getString("decoBubble", "") ?: ""
        set(value) = prefs.edit().putString("decoBubble", value).apply()

    var decoBackground: String
        get() = prefs.getString("decoBackground", "") ?: ""
        set(value) = prefs.edit().putString("decoBackground", value).apply()

    var decoPendants: List<String>
        get() = (prefs.getString("decoPendants", "") ?: "").split(",").filter { it.isNotBlank() }
        set(value) = prefs.edit().putString("decoPendants", value.joinToString(",")).apply()

    var decoEnable: Boolean
        get() = prefs.getBoolean("decoEnable", true)
        set(value) = prefs.edit().putBoolean("decoEnable", value).apply()

    /** 用户动过装扮没有：动过才在重连时把本机选择推回主机。 */
    var decoTouched: Boolean
        get() = prefs.getBoolean("decoTouched", false)
        set(value) = prefs.edit().putBoolean("decoTouched", value).apply()

    /** 强调色，ARGB 整数。默认 B 站粉。 */
    var accentColor: Int
        get() = prefs.getInt("accent", 0xFFFB7299.toInt())
        set(value) = prefs.edit().putInt("accent", value).apply()

    /** 免打扰时段，HH:mm，空表示不启用。 */
    var quietFrom: String
        get() = prefs.getString("quietFrom", "") ?: ""
        set(value) = prefs.edit().putString("quietFrom", value).apply()

    var quietTo: String
        get() = prefs.getString("quietTo", "") ?: ""
        set(value) = prefs.edit().putString("quietTo", value).apply()

    var paired: Boolean
        get() = !deviceId.isNullOrEmpty() && !hostPublicKey.isNullOrEmpty() && host.isNotEmpty()
        set(value) {
            if (!value) {
                prefs.edit()
                    .remove("deviceId")
                    .remove("hostPublicKey")
                    .remove("masterKey")
                    .apply()
            }
        }

    val mediaPort: Int get() = port + 1

    /** 本机长期私钥，第一次用就生成。 */
    fun privateKey(): ByteArray {
        val stored = prefs.getString("identity", null)
        if (stored != null) {
            return try {
                Base64.decode(stored)
            } catch (error: Exception) {
                Crypto.generatePrivateKey()
            }
        }
        val created = Crypto.generatePrivateKey()
        prefs.edit().putString("identity", Base64.encode(created)).apply()
        return created
    }

    fun publicKey(): ByteArray = Crypto.publicKey(privateKey())

    fun publicKeyBase64(): String = Base64.encode(publicKey())

    fun saveMaster(master: ByteArray) {
        masterKey = Base64.encode(master)
    }

    fun master(): ByteArray? = masterKey?.let {
        try {
            Base64.decode(it)
        } catch (error: Exception) {
            null
        }
    }

    fun clearPairing() {
        paired = false
    }
}