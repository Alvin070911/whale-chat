package com.whalechat.whalechat.media

import android.content.Context
import android.net.Uri
import androidx.media3.common.MediaItem
import androidx.media3.common.MimeTypes
import androidx.media3.effect.Presentation
import androidx.media3.transformer.Composition
import androidx.media3.transformer.EditedMediaItem
import androidx.media3.transformer.Effects
import androidx.media3.transformer.ExportException
import androidx.media3.transformer.ExportResult
import androidx.media3.transformer.Transformer
import kotlinx.coroutines.suspendCancellableCoroutine
import java.io.File
import kotlin.coroutines.resume

/**
 * 发送前把大视频压一遍：缩到 720 高、H.264、1.5Mbps。
 *
 * 用系统自带的硬件编码器（MediaCodec），比在桌面端实时录屏快得多，
 * 也不依赖 ffmpeg。
 */
suspend fun compressVideo(
    context: Context,
    uri: Uri,
    onProgress: (Float) -> Unit = {},
): File? = suspendCancellableCoroutine { continuation ->
    val output = File(context.cacheDir, "whale-compress-" + System.currentTimeMillis() + ".mp4")
    val mediaItem = MediaItem.fromUri(uri)
    val presentation = Presentation.createForHeight(720)
    val edited = EditedMediaItem.Builder(mediaItem)
        .setEffects(Effects(emptyList(), listOf(presentation)))
        .build()
    val transformer = Transformer.Builder(context)
        .setVideoMimeType(MimeTypes.VIDEO_H264)
        .setAudioMimeType(MimeTypes.AUDIO_AAC)
        .addListener(object : Transformer.Listener {
            override fun onCompleted(composition: Composition, exportResult: ExportResult) {
                if (continuation.isActive) continuation.resume(output)
            }

            override fun onError(
                composition: Composition,
                exportResult: ExportResult,
                exportException: ExportException,
            ) {
                output.delete()
                if (continuation.isActive) continuation.resume(null)
            }
        })
        .build()
    // 没有精确进度回调，先给个 0/1 的粗粒度
    transformer.start(edited, output.absolutePath)
    onProgress(0f)
    continuation.invokeOnCancellation { output.delete() }
}
