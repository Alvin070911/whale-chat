package com.whalechat.whalechat.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.whalechat.whalechat.R
import com.whalechat.whalechat.net.CallController
import com.whalechat.whalechat.net.CallUi

/** 通话浮层：视频预览 + 静音 + 红底挂断。 */
@Composable
internal fun CallOverlay(controller: CallController, call: CallUi) {
    var muted by remember { mutableStateOf(false) }
    Box(Modifier.fillMaxSize().background(Color(0xFF0B0B0F))) {
        if (call.video) {
            androidx.compose.ui.viewinterop.AndroidView(
                factory = { ctx ->
                    org.webrtc.SurfaceViewRenderer(ctx).also { controller.attachRenderer(it, false) }
                },
                modifier = Modifier.fillMaxSize(),
            )
            androidx.compose.ui.viewinterop.AndroidView(
                factory = { ctx ->
                    org.webrtc.SurfaceViewRenderer(ctx).also { controller.attachRenderer(it, true) }
                },
                modifier = Modifier
                    .size(120.dp)
                    .align(Alignment.BottomEnd)
                    .padding(16.dp),
            )
        }
        Column(
            modifier = Modifier
                .align(Alignment.TopCenter)
                .padding(top = 90.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            Text(if (call.video) "视频通话" else "语音通话", color = Color.White, fontSize = 19.sp)
            Spacer(Modifier.height(6.dp))
            Text(
                when {
                    call.connected -> "已接通"
                    call.incoming -> "来电…"
                    else -> "正在呼叫…"
                },
                color = Color.White.copy(alpha = 0.7f),
                fontSize = 12.sp,
            )
        }
        Row(
            modifier = Modifier
                .align(Alignment.BottomCenter)
                .padding(bottom = 56.dp),
            horizontalArrangement = Arrangement.spacedBy(18.dp),
        ) {
            if (call.incoming) {
                CallButton(
                    label = "接听",
                    background = Color(0xFF37D67A),
                    icon = R.drawable.ic_phone,
                    onClick = { controller.accept() },
                )
                CallButton(
                    label = "挂断",
                    background = Color(0xFFFF3B4E),
                    icon = R.drawable.ic_phone_off,
                    onClick = { controller.decline() },
                )
            } else {
                CallButton(
                    label = if (muted) "取消静音" else "静音",
                    background = Color(0xFF2A2D36),
                    icon = if (muted) R.drawable.ic_mic_off else R.drawable.ic_mic,
                    onClick = { muted = controller.toggleMute() },
                )
                // 红底圆形，点一下就挂断
                CallButton(
                    label = "挂断",
                    background = Color(0xFFFF3B4E),
                    icon = R.drawable.ic_phone_off,
                    onClick = { controller.hangup() },
                )
            }
        }
    }
}

@Composable
internal fun CallButton(
    label: String,
    background: Color,
    icon: Int,
    onClick: () -> Unit,
) {
    Column(horizontalAlignment = Alignment.CenterHorizontally) {
        Box(
            modifier = Modifier
                .size(60.dp)
                .clip(CircleShape)
                .background(background)
                .clickable { onClick() },
            contentAlignment = Alignment.Center,
        ) {
            Icon(
                painter = painterResource(icon),
                contentDescription = label,
                tint = Color.White,
                modifier = Modifier.size(26.dp),
            )
        }
        Spacer(Modifier.height(8.dp))
        Text(label, color = Color.White.copy(alpha = 0.85f), fontSize = 12.sp)
    }
}
