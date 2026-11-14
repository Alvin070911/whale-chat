package com.whalechat.whalechat.protocol

import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonPrimitive

class ProtocolException(message: String) : Exception(message)

/**
 * 配对之后的帧加密：AES-256-GCM + 方向密钥 + 严格递增计数器防重放。
 * 主机的 64 字节会话密钥前半段发、后半段收；手机相反。
 */
class SecureChannel(masterKey: ByteArray, hostSide: Boolean) {
    private val txKey: ByteArray
    private val rxKey: ByteArray
    private var txCounter = 0L
    private var rxCounter = -1L

    init {
        if (masterKey.size != 64) throw ProtocolException("会话密钥应为 64 字节")
        txKey = if (hostSide) masterKey.copyOfRange(0, 32) else masterKey.copyOfRange(32, 64)
        rxKey = if (hostSide) masterKey.copyOfRange(32, 64) else masterKey.copyOfRange(0, 32)
    }

    fun seal(clear: String): JsonObject {
        val counter = txCounter
        txCounter += 1
        val (body, tag) = Crypto.gcmEncrypt(txKey, Crypto.nonce(counter), clear.toByteArray(Charsets.UTF_8))
        return buildJsonObject {
            put("c", JsonPrimitive(counter))
            put("e", JsonPrimitive(Base64.encode(body)))
            put("m", JsonPrimitive(Base64.encode(tag)))
        }
    }

    fun open(envelope: JsonObject): String {
        val counter = envelope["c"]?.jsonPrimitive?.int ?: throw ProtocolException("加密帧缺少计数器")
        val body = envelope["e"]?.jsonPrimitive?.content ?: throw ProtocolException("加密帧格式不对")
        val tag = envelope["m"]?.jsonPrimitive?.content ?: throw ProtocolException("加密帧格式不对")
        if (counter <= rxCounter) throw ProtocolException("重放或乱序的帧（c=" + counter + "）")
        val clear = try {
            Crypto.gcmDecrypt(rxKey, Crypto.nonce(counter.toLong()), Base64.decode(body), Base64.decode(tag))
        } catch (error: Exception) {
            throw ProtocolException("解密失败：密钥不匹配或数据被改")
        }
        rxCounter = counter.toLong()
        return String(clear, Charsets.UTF_8)
    }

    companion object {
        fun isEncrypted(json: JsonObject): Boolean = json.containsKey("e") && json.containsKey("c")
    }
}

object Base64 {
    fun encode(bytes: ByteArray): String = java.util.Base64.getEncoder().encodeToString(bytes)
    fun decode(value: String): ByteArray = java.util.Base64.getDecoder().decode(value)
}

fun randomToken(bytes: Int): String =
    java.util.Base64.getUrlEncoder().withoutPadding().encodeToString(Crypto.randomBytes(bytes))
