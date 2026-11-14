package com.whalechat.whalechat.net

import android.content.Context
import android.media.MediaRecorder
import android.os.Build
import java.io.File

/** 录一段语音，输出 m4a（AAC），安卓和电脑都能直接播。 */
class VoiceRecorder(private val context: Context) {
    private var recorder: MediaRecorder? = null
    private var target: File? = null
    private var startedAt = 0L

    fun start(): Boolean {
        stopQuietly()
        val file = File(context.cacheDir, "voice_" + System.currentTimeMillis() + ".m4a")
        val created = if (Build.VERSION.SDK_INT >= 31) MediaRecorder(context) else @Suppress("DEPRECATION") MediaRecorder()
        return try {
            created.setAudioSource(MediaRecorder.AudioSource.MIC)
            created.setOutputFormat(MediaRecorder.OutputFormat.MPEG_4)
            created.setAudioEncoder(MediaRecorder.AudioEncoder.AAC)
            created.setAudioEncodingBitRate(64000)
            created.setAudioSamplingRate(44100)
            created.setOutputFile(file.absolutePath)
            created.prepare()
            created.start()
            recorder = created
            target = file
            startedAt = System.currentTimeMillis()
            true
        } catch (error: Exception) {
            try {
                created.release()
            } catch (_: Exception) {
            }
            false
        }
    }

    /** 停止并返回（字节, 时长毫秒），没录到东西返回 null。 */
    fun stop(): Pair<ByteArray, Long>? {
        val current = recorder ?: return null
        val file = target
        val duration = System.currentTimeMillis() - startedAt
        return try {
            current.stop()
            current.release()
            recorder = null
            val bytes = file?.takeIf { it.exists() }?.readBytes()
            file?.delete()
            if (bytes == null || bytes.isEmpty() || duration < 400) null else bytes to duration
        } catch (error: Exception) {
            try {
                current.release()
            } catch (_: Exception) {
            }
            recorder = null
            file?.delete()
            null
        }
    }

    fun cancel() {
        stopQuietly()
    }

    private fun stopQuietly() {
        try {
            recorder?.stop()
        } catch (_: Exception) {
        }
        try {
            recorder?.release()
        } catch (_: Exception) {
        }
        recorder = null
        target?.delete()
        target = null
    }
}
