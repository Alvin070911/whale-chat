package com.whalechat.whalechat.ui

import android.Manifest
import android.app.Activity
import android.content.Context
import android.content.ContextWrapper
import android.content.pm.PackageManager
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.camera.core.CameraSelector
import androidx.camera.core.ImageAnalysis
import androidx.camera.core.ImageProxy
import androidx.camera.core.Preview as CameraPreview
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.camera.view.PreviewView
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Shadow
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalLifecycleOwner
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.content.ContextCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import com.google.zxing.BarcodeFormat
import com.google.zxing.BinaryBitmap
import com.google.zxing.DecodeHintType
import com.google.zxing.MultiFormatReader
import com.google.zxing.NotFoundException
import com.google.zxing.PlanarYUVLuminanceSource
import com.google.zxing.common.HybridBinarizer
import java.util.concurrent.Executors

/**
 * 扫码配对页：照着设计稿来的——左上大标题、说明文字、大圆角取景框（中间一句提示）、左下返回。
 * 相机用 CameraX，帧交给 ZXing 解码，解出 whale://pair?... 就回给调用方。
 */
@Composable
fun ScanScreen(onClose: () -> Unit, onResult: (String) -> Unit) {
    val context = LocalContext.current
    val lifecycleOwner = LocalLifecycleOwner.current
    var granted by remember {
        mutableStateOf(
            ContextCompat.checkSelfPermission(context, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED,
        )
    }
    val permission = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted = it }
    LaunchedEffect(Unit) {
        if (!granted) permission.launch(Manifest.permission.CAMERA)
    }

    // 扫码页是深色的：状态栏跟着变深、图标转白，退出再恢复
    val view = LocalView.current
    DisposableEffect(Unit) {
        val window = context.findActivity()?.window
        val controller = window?.let { WindowCompat.getInsetsController(it, view) }
        val previousColor = window?.statusBarColor
        val previousNav = window?.navigationBarColor
        window?.statusBarColor = 0xFF0F1012.toInt()
        window?.navigationBarColor = 0xFF0F1012.toInt()
        controller?.isAppearanceLightStatusBars = false
        controller?.isAppearanceLightNavigationBars = false
        onDispose {
            if (previousColor != null) window.statusBarColor = previousColor
            if (previousNav != null) window.navigationBarColor = previousNav
            controller?.isAppearanceLightStatusBars = true
            controller?.isAppearanceLightNavigationBars = true
        }
    }

    val providerFuture = remember { ProcessCameraProvider.getInstance(context) }
    val analyzer = remember { Executors.newSingleThreadExecutor() }
    var previewView by remember { mutableStateOf<PreviewView?>(null) }
    var done by remember { mutableStateOf(false) }

    DisposableEffect(Unit) {
        onDispose {
            runCatching { providerFuture.get().unbindAll() }
            analyzer.shutdown()
        }
    }

    LaunchedEffect(granted, previewView) {
        val view = previewView ?: return@LaunchedEffect
        if (!granted) return@LaunchedEffect
        val provider = runCatching { providerFuture.get() }.getOrNull() ?: return@LaunchedEffect
        val preview = CameraPreview.Builder().build().also { it.surfaceProvider = view.surfaceProvider }
        val analysis = ImageAnalysis.Builder()
            .setBackpressureStrategy(ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST)
            .build()
        analysis.setAnalyzer(analyzer) { proxy ->
            try {
                if (!done) {
                    val text = decodeQr(proxy)
                    if (!text.isNullOrEmpty()) {
                        done = true
                        previewView?.post { onResult(text) }
                    }
                }
            } finally {
                proxy.close()
            }
        }
        provider.unbindAll()
        runCatching {
            provider.bindToLifecycle(lifecycleOwner, CameraSelector.DEFAULT_BACK_CAMERA, preview, analysis)
        }
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(Color(0xFF0F1012))
            .statusBarsPadding()
            .padding(horizontal = 20.dp),
    ) {
        Spacer(Modifier.height(26.dp))
        Text(
            "扫码配对",
            fontSize = 30.sp,
            fontWeight = FontWeight.Light,
            letterSpacing = 2.sp,
            color = Color(0xFFF2F3F5),
        )
        Spacer(Modifier.height(12.dp))
        Text(
            "把电脑端设置页的配对二维码对准相机；二维码 10 分钟内有效、一次性使用。",
            fontSize = 13.sp,
            lineHeight = 21.sp,
            color = Color(0xFF9AA0AA),
        )
        Spacer(Modifier.height(20.dp))

        Box(
            modifier = Modifier
                .fillMaxWidth()
                .aspectRatio(0.83f)
                .clip(RoundedCornerShape(20.dp))
                .background(Color(0xFF05060A)),
        ) {
            if (granted) {
                AndroidView(
                    factory = { ctx ->
                        PreviewView(ctx).apply {
                            scaleType = PreviewView.ScaleType.FILL_CENTER
                            implementationMode = PreviewView.ImplementationMode.COMPATIBLE
                            previewView = this
                        }
                    },
                    modifier = Modifier.fillMaxSize(),
                )
            } else {
                Text(
                    "需要相机权限才能扫码",
                    fontSize = 13.sp,
                    color = Color(0xFF9AA0AA),
                    modifier = Modifier.align(Alignment.Center),
                )
            }
            Text(
                "将二维码放入画面中央",
                fontSize = 12.sp,
                color = Color.White.copy(alpha = 0.92f),
                textAlign = TextAlign.Center,
                style = TextStyle(
                    shadow = Shadow(color = Color.Black.copy(alpha = 0.65f), offset = Offset(0f, 1f), blurRadius = 6f),
                ),
                modifier = Modifier
                    .align(Alignment.Center)
                    .padding(top = 150.dp),
            )
        }

        Spacer(Modifier.height(22.dp))
        Text(
            "返回",
            fontSize = 16.sp,
            color = Color(0xFFD7DBE2),
            modifier = Modifier
                .clip(RoundedCornerShape(10.dp))
                .clickable { onClose() }
                .padding(vertical = 8.dp, horizontal = 2.dp),
        )
    }
}

/** 从 Compose 的 context 里找出 Activity。 */
private fun Context.findActivity(): Activity? {
    var current: Context? = this
    while (current is ContextWrapper) {
        if (current is Activity) return current
        current = current.baseContext
    }
    return null
}

/** YUV 帧 → ZXing 二维码文本；解不出来返回 null。 */
private fun decodeQr(proxy: ImageProxy): String? {
    val image = proxy.image ?: return null
    val plane = image.planes.firstOrNull() ?: return null
    val buffer = plane.buffer
    val data = ByteArray(buffer.remaining())
    buffer.get(data)
    val width = image.width
    val height = image.height
    val stride = plane.rowStride
    if (stride < width || data.size < stride * height) return null
    val source = PlanarYUVLuminanceSource(data, stride, height, 0, 0, width, height, false)
    val bitmap = BinaryBitmap(HybridBinarizer(source))
    val reader = MultiFormatReader().apply {
        setHints(mapOf(DecodeHintType.POSSIBLE_FORMATS to listOf(BarcodeFormat.QR_CODE)))
    }
    return try {
        reader.decode(bitmap).text
    } catch (_: NotFoundException) {
        null
    } catch (_: Exception) {
        null
    }
}
