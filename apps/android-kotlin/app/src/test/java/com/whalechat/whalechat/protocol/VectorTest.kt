package com.whalechat.whalechat.protocol

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class VectorTest {
    private fun bytes(value: String): ByteArray = Base64.decode(value)

    @Test
    fun publicKeyMatchesDart() {
        val hostPrivate = bytes("AQIDBAUGBwgJCgsMDQ4PEBESExQVFhcYGRobHB0eHyA=")
        val phonePrivate = bytes("//79/Pv6+fj39vX08/Lx8O/u7ezr6uno5+bl5OPi4eA=")
        assertEquals("B6N8vBQgk8i3VdwbEOhstCY3StFqqFPtC9/AsrhtHHw=", Base64.encode(Crypto.publicKey(hostPrivate)))
        assertEquals("Pry2khSTRNxU5YFgz5C+2e6h3RToHI6R3lV699ev2RU=", Base64.encode(Crypto.publicKey(phonePrivate)))
    }

    @Test
    fun sessionSecretMatchesDart() {
        val hostPrivate = bytes("AQIDBAUGBwgJCgsMDQ4PEBESExQVFhcYGRobHB0eHyA=")
        val phonePublic = bytes("Pry2khSTRNxU5YFgz5C+2e6h3RToHI6R3lV699ev2RU=")
        assertEquals(
            "/djwlBWHMcZBE59N+yq9aLCE5oOkpnggULNSQVmctU6hbCFy8MCJnxyJCrLHJuCjnfMvwkYPwT7Fv5fzx5p27A==",
            Base64.encode(Crypto.deriveSessionSecret(hostPrivate, phonePublic)),
        )
    }

    @Test
    fun sealedFrameIsByteIdentical() {
        val master = bytes("/djwlBWHMcZBE59N+yq9aLCE5oOkpnggULNSQVmctU6hbCFy8MCJnxyJCrLHJuCjnfMvwkYPwT7Fv5fzx5p27A==")
        val channel = SecureChannel(master, hostSide = true)
        val sealed = channel.seal("{\"v\":1,\"type\":\"ping\",\"body\":{}}")
        assertEquals("0", sealed["c"].toString())
        assertEquals("\"qGpZ/pmTSuaM6DF4NsE/kmdWTfddDrJ7XQUJzpz9PQ==\"", sealed["e"].toString())
        assertEquals("\"OJaEYZOhB1Qk0TLijyYvJQ==\"", sealed["m"].toString())
    }

    @Test
    fun canOpenDartSealedFrame() {
        val master = bytes("/djwlBWHMcZBE59N+yq9aLCE5oOkpnggULNSQVmctU6hbCFy8MCJnxyJCrLHJuCjnfMvwkYPwT7Fv5fzx5p27A==")
        val envelope = Wire.json.parseToJsonElement(
            "{\"c\":0,\"e\":\"qGpZ/pmTSuaM6DF4NsE/kmdWTfddDrJ7XQUJzpz9PQ==\",\"m\":\"OJaEYZOhB1Qk0TLijyYvJQ==\"}",
        ) as kotlinx.serialization.json.JsonObject
        val channel = SecureChannel(master, hostSide = false)
        assertEquals("{\"v\":1,\"type\":\"ping\",\"body\":{}}", channel.open(envelope))
    }

    @Test
    fun replayIsRejected() {
        val master = bytes("/djwlBWHMcZBE59N+yq9aLCE5oOkpnggULNSQVmctU6hbCFy8MCJnxyJCrLHJuCjnfMvwkYPwT7Fv5fzx5p27A==")
        val envelope = Wire.json.parseToJsonElement(
            "{\"c\":0,\"e\":\"qGpZ/pmTSuaM6DF4NsE/kmdWTfddDrJ7XQUJzpz9PQ==\",\"m\":\"OJaEYZOhB1Qk0TLijyYvJQ==\"}",
        ) as kotlinx.serialization.json.JsonObject
        val channel = SecureChannel(master, hostSide = false)
        channel.open(envelope)
        var failed = false
        try {
            channel.open(envelope)
        } catch (error: ProtocolException) {
            failed = true
        }
        assertTrue(failed)
    }

    @Test
    fun messageRoundTrip() {
        val raw = """
            {"id":"m-vector","chatId":"ai:default","sender":"mobile","ts":1763000000000,"seq":42,
             "replyTo":"m-1","status":"delivered","reasoning":"先想想","type":"text",
             "payload":{"text":"今天的鱼有点咸"}}
        """.trimIndent()
        val message = ChatMessage.fromJson(Wire.json.parseToJsonElement(raw) as kotlinx.serialization.json.JsonObject)
        assertEquals("今天的鱼有点咸", message.text())
        assertEquals(42L, message.seq)
        assertEquals("先想想", message.reasoning)
        assertEquals(message.id, ChatMessage.fromJson(message.toJson()).id)
    }
}
