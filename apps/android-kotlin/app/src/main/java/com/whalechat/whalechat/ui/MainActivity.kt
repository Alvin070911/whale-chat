package com.whalechat.whalechat.ui

import android.content.Context
import android.content.Intent
import android.media.MediaPlayer
import android.net.Uri
import android.os.Bundle
import android.provider.OpenableColumns
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.AlertDialog
import androidx.compose.ui.graphics.toArgb
import com.whalechat.whalechat.net.VoiceRecorder
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.FileProvider
import coil.compose.AsyncImage
import coil.request.ImageRequest
import com.journeyapps.barcodescanner.ScanContract
import com.journeyapps.barcodescanner.ScanOptions
import com.whalechat.whalechat.net.CallUi
import com.whalechat.whalechat.net.ClientStatus
import androidx.compose.material3.Icon
import androidx.compose.ui.res.painterResource
import com.whalechat.whalechat.R
import com.whalechat.whalechat.net.Notifications
import com.whalechat.whalechat.net.WhaleClient
import com.whalechat.whalechat.protocol.ChatMessage
import com.whalechat.whalechat.protocol.ConversationInfo
import com.whalechat.whalechat.protocol.PairingPayload
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.File
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

class MainActivity : ComponentActivity() {
    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        Whale.pendingPair.value = intent.dataString
    }

    override fun onResume() {
        super.onResume()
        Whale.inForeground = true
    }

    override fun onPause() {
        super.onPause()
        Whale.inForeground = false
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        Whale.init(applicationContext)
        Notifications.ensureChannel(applicationContext)
        Notifications.quietFrom = Whale.prefs.quietFrom
        Notifications.quietTo = Whale.prefs.quietTo
        if (android.os.Build.VERSION.SDK_INT >= 33 &&
            checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS) != android.content.pm.PackageManager.PERMISSION_GRANTED
        ) {
            requestPermissions(arrayOf(android.Manifest.permission.POST_NOTIFICATIONS), 1001)
        }
        if (checkSelfPermission(android.Manifest.permission.RECORD_AUDIO) != android.content.pm.PackageManager.PERMISSION_GRANTED ||
            checkSelfPermission(android.Manifest.permission.CAMERA) != android.content.pm.PackageManager.PERMISSION_GRANTED
        ) {
            requestPermissions(
                arrayOf(android.Manifest.permission.RECORD_AUDIO, android.Manifest.permission.CAMERA),
                1002,
            )
        }
        Whale.client.onIncoming = { message ->
            if (!Whale.inForeground) {
                val title = Whale.client.conversations.value
                    .firstOrNull { it.id == message.chatId }?.title ?: "鲸聊"
                val body = when (message.type) {
                    "text" -> message.text()
                    "image" -> "[图片]"
                    "video" -> "[视频]"
                    "voice" -> "[语音]"
                    "file" -> "[文件] " + message.fileName()
                    "sticker" -> "[表情]"
                    else -> "新消息"
                }
                Notifications.show(applicationContext, message.chatId, title, body)
            }
        }
        Whale.pendingPair.value = intent?.dataString
        setContent {
            WhaleTheme(dark = Whale.darkState.value, accent = Whale.accentState.value) {
                Surface(color = WhaleColors.current.bg, modifier = Modifier.fillMaxSize()) {
                    WhaleRoot(Whale.client)
                }
            }
        }
    }
}

@Composable
fun WhaleRoot(client: WhaleClient) {
    var paired by remember { mutableStateOf(client.paired) }
    val status by client.status.collectAsState()
    val pending by Whale.pendingPair.collectAsState()

    LaunchedEffect(status) {
        if (status == ClientStatus.Connected) paired = true
    }

    LaunchedEffect(pending) {
        val uri = pending ?: return@LaunchedEffect
        Whale.pendingPair.value = null
        runCatching { client.pair(PairingPayload.parse(uri)) }
    }

    Box(Modifier.fillMaxSize()) {
        if (!paired) {
            ConnectScreen(
                client = client,
                onConnected = { paired = true },
            )
        } else {
            HomeScreen(client = client, onUnpaired = { paired = false })
        }
        val call = Whale.calls.ui.value
        if (call != null) {
            CallOverlay(Whale.calls, call)
        }
    }
}

@Composable
private fun CallOverlay(controller: com.whalechat.whalechat.net.CallController, call: CallUi) {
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
private fun CallButton(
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

// ---------------- 连接 / 配对 ----------------

@Composable
private fun ConnectScreen(client: WhaleClient, onConnected: () -> Unit) {
    val status by client.status.collectAsState()
    val error by client.error.collectAsState()
    var manual by remember { mutableStateOf("") }
    var host by remember { mutableStateOf(client.prefs.host) }
    val context = LocalContext.current

    val scanner = rememberLauncherForActivityResult(ScanContract()) { result ->
        val contents = result.contents
        if (contents.isNullOrEmpty()) return@rememberLauncherForActivityResult
        try {
            client.pair(PairingPayload.parse(contents))
        } catch (exception: Exception) {
            Toast.makeText(context, exception.message ?: "二维码不对", Toast.LENGTH_LONG).show()
        }
    }

    LaunchedEffect(status) {
        if (status == ClientStatus.Connected) onConnected()
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .statusBarsPadding()
            .padding(horizontal = 26.dp),
        verticalArrangement = Arrangement.Center,
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Box(
            modifier = Modifier
                .size(64.dp)
                .clip(RoundedCornerShape(20.dp))
                .background(Brush.linearGradient(listOf(WhaleColors.current.accent, WhaleColors.current.teal))),
            contentAlignment = Alignment.Center,
        ) {
            Text("🐋", fontSize = 30.sp)
        }
        Spacer(Modifier.height(14.dp))
        Text("鲸聊", fontSize = 26.sp, fontWeight = FontWeight.Bold, color = WhaleColors.current.text)
        Text(
            "局域网 · 加密直连",
            fontSize = 12.sp,
            color = WhaleColors.current.muted,
            modifier = Modifier.padding(top = 4.dp),
        )

        Spacer(Modifier.height(34.dp))

        BigButton(text = "扫码配对", primary = true) {
            val options = ScanOptions().apply {
                setDesiredBarcodeFormats(ScanOptions.QR_CODE)
                setPrompt("对准电脑上的配对二维码")
                setBeepEnabled(false)
                setOrientationLocked(false)
            }
            scanner.launch(options)
        }

        Spacer(Modifier.height(18.dp))
        Text("或者手动连同一 Wi-Fi 下的电脑", fontSize = 12.sp, color = WhaleColors.current.muted)
        Spacer(Modifier.height(8.dp))

        Row(verticalAlignment = Alignment.CenterVertically) {
            OutlinedTextField(
                value = host,
                onValueChange = { host = it },
                singleLine = true,
                label = { Text("电脑 IP", fontSize = 11.sp) },
                modifier = Modifier.weight(1f),
            )
        }
        Spacer(Modifier.height(8.dp))
        OutlinedTextField(
            value = manual,
            onValueChange = { manual = it },
            singleLine = true,
            label = { Text("配对码 whale://pair?...", fontSize = 11.sp) },
            modifier = Modifier.fillMaxWidth(),
        )
        Spacer(Modifier.height(12.dp))

        BigButton(text = if (status == ClientStatus.Pairing) "配对中…" else "连接") {
            if (host.isNotBlank()) client.prefs.host = host.trim()
            if (manual.isNotBlank()) {
                try {
                    client.pair(PairingPayload.parse(manual))
                } catch (exception: Exception) {
                    Toast.makeText(context, exception.message ?: "配对码不对", Toast.LENGTH_LONG).show()
                }
            } else if (client.prefs.paired) {
                client.connect()
            } else {
                Toast.makeText(context, "先扫码，或者粘贴完整配对码", Toast.LENGTH_LONG).show()
            }
        }

        if (!error.isNullOrEmpty()) {
            Spacer(Modifier.height(16.dp))
            Text(error ?: "", color = WhaleColors.current.danger, fontSize = 12.sp)
        }
    }
}

@Composable
private fun BigButton(text: String, primary: Boolean = false, onClick: () -> Unit) {
    Surface(
        shape = RoundedCornerShape(14.dp),
        color = if (primary) WhaleColors.current.accent else WhaleColors.current.surface2,
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(14.dp))
            .clickable { onClick() },
    ) {
        Box(Modifier.padding(vertical = 14.dp), contentAlignment = Alignment.Center) {
            Text(text, color = if (primary) Color.White else WhaleColors.current.text, fontWeight = FontWeight.SemiBold)
        }
    }
}

// ---------------- 聊天 ----------------

@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun ChatScreen(
    client: WhaleClient,
    onUnpaired: () -> Unit,
    initialChatId: String? = null,
    onBack: (() -> Unit)? = null,
) {
    val conversations by client.conversations.collectAsState()
    val allMessages by client.messages.collectAsState()
    val status by client.status.collectAsState()
    val typing by client.hostTyping.collectAsState()
    val error by client.error.collectAsState()

    var chatId by remember { mutableStateOf(initialChatId ?: client.activeChatId) }
    var menuOpen by remember { mutableStateOf(false) }
    var input by remember { mutableStateOf("") }
    var searchOpen by remember { mutableStateOf(false) }
    var searchQuery by remember { mutableStateOf("") }
    var showTheme by remember { mutableStateOf(false) }
    var recording by remember { mutableStateOf(false) }
    val recorderContext = LocalContext.current
    val recorder = remember { VoiceRecorder(recorderContext) }
    DisposableEffect(Unit) { onDispose { recorder.cancel() } }

    val messages = remember(allMessages, chatId) { allMessages.filter { it.chatId == chatId } }
    val searchResults = remember(searchQuery, allMessages) {
        if (searchQuery.isBlank()) emptyList() else client.search(searchQuery)
    }
    val shown = if (searchOpen && searchQuery.isNotBlank()) searchResults else messages
    val listState = rememberLazyListState()
    val scope = rememberCoroutineScope()
    val context = LocalContext.current

    LaunchedEffect(chatId) { client.selectChat(chatId) }
    LaunchedEffect(messages.size) {
        if (messages.isNotEmpty()) listState.animateScrollToItem(messages.size - 1)
    }
    LaunchedEffect(chatId, messages.size) { client.markRead() }

    val imagePicker = rememberLauncherForActivityResult(ActivityResultContracts.GetContent()) { uri ->
        if (uri != null) sendPicked(context, client, uri, "image")
    }
    val videoPicker = rememberLauncherForActivityResult(ActivityResultContracts.GetContent()) { uri ->
        if (uri != null) sendPicked(context, client, uri, "video")
    }
    val filePicker = rememberLauncherForActivityResult(ActivityResultContracts.GetContent()) { uri ->
        if (uri != null) sendPicked(context, client, uri, "file")
    }

    Box(Modifier.fillMaxSize()) {
    Column(
        modifier = Modifier
            .fillMaxSize()
            .statusBarsPadding()
            .navigationBarsPadding()
            .imePadding()
            .background(WhaleColors.current.bg),
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 12.dp, vertical = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            if (onBack != null) {
                TextButton(onClick = onBack) {
                    Icon(
                        painter = painterResource(R.drawable.ic_chevron_left),
                        contentDescription = "返回",
                        tint = WhaleColors.current.text,
                        modifier = Modifier.size(22.dp),
                    )
                }
            }
            Column(Modifier.weight(1f)) {
                Text(
                    conversationTitle(conversations, chatId),
                    fontSize = 17.sp,
                    fontWeight = FontWeight.SemiBold,
                    color = WhaleColors.current.text,
                )
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Box(
                        Modifier
                            .size(6.dp)
                            .clip(CircleShape)
                            .background(if (status == ClientStatus.Connected) Color(0xFF37D67A) else WhaleColors.current.muted),
                    )
                    Spacer(Modifier.width(6.dp))
                    Text(
                        when (status) {
                            ClientStatus.Connected -> "已连接 · " + client.prefs.host
                            ClientStatus.Connecting -> "连接中…"
                            ClientStatus.Pairing -> "配对中…"
                            ClientStatus.Error -> "出错了"
                            else -> "未连接"
                        },
                        fontSize = 11.sp,
                        color = WhaleColors.current.muted,
                    )
                }
            }
            TextButton(onClick = {
                searchOpen = !searchOpen
                if (!searchOpen) searchQuery = ""
            }) {
                Icon(
                    painter = painterResource(R.drawable.ic_search),
                    contentDescription = "搜索",
                    tint = WhaleColors.current.muted,
                    modifier = Modifier.size(18.dp),
                )
            }
            Box {
                TextButton(onClick = { menuOpen = true }) {
                    Icon(
                        painter = painterResource(R.drawable.ic_menu),
                        contentDescription = "更多",
                        tint = WhaleColors.current.muted,
                        modifier = Modifier.size(18.dp),
                    )
                }
                DropdownMenu(expanded = menuOpen, onDismissRequest = { menuOpen = false }) {
                    DropdownMenuItem(text = { Text("重新连接") }, onClick = {
                        menuOpen = false
                        client.connect()
                    })
                    DropdownMenuItem(text = { Text("语音通话") }, onClick = {
                        menuOpen = false
                        Whale.calls.startOutgoing(false)
                    })
                    DropdownMenuItem(text = { Text("视频通话") }, onClick = {
                        menuOpen = false
                        Whale.calls.startOutgoing(true)
                    })
                    DropdownMenuItem(text = { Text("外观") }, onClick = {
                        menuOpen = false
                        showTheme = true
                    })
                    DropdownMenuItem(text = { Text("解除配对") }, onClick = {
                        menuOpen = false
                        client.unpair()
                        onUnpaired()
                    })
                }
            }
        }

        // 会话切换
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 12.dp, vertical = 2.dp),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            conversations.forEach { conversation ->
                val selected = conversation.id == chatId
                Surface(
                    shape = RoundedCornerShape(10.dp),
                    color = if (selected) WhaleColors.current.surface2 else Color.Transparent,
                    modifier = Modifier
                        .clip(RoundedCornerShape(10.dp))
                        .clickable { chatId = conversation.id },
                ) {
                    Text(
                        text = (if (conversation.kind == "ai") "🐋 " else "💬 ") + conversation.title,
                        fontSize = 12.sp,
                        color = if (selected) WhaleColors.current.text else WhaleColors.current.muted,
                        modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp),
                    )
                }
            }
        }

        if (searchOpen) {
            OutlinedTextField(
                value = searchQuery,
                onValueChange = { searchQuery = it },
                singleLine = true,
                placeholder = { Text("搜索聊天记录", fontSize = 12.sp) },
                shape = RoundedCornerShape(12.dp),
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 12.dp, vertical = 4.dp),
            )
        }

        if (!error.isNullOrEmpty()) {
            Text(
                error ?: "",
                color = WhaleColors.current.danger,
                fontSize = 11.sp,
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 16.dp, vertical = 4.dp)
                    .clickable { client.clearError() },
            )
        }

        LazyColumn(
            state = listState,
            modifier = Modifier
                .weight(1f)
                .fillMaxWidth()
                .padding(horizontal = 12.dp),
            verticalArrangement = Arrangement.spacedBy(6.dp),
            contentPadding = androidx.compose.foundation.layout.PaddingValues(vertical = 10.dp),
        ) {
            val groupChat = conversations.firstOrNull { it.id == chatId }?.kind == "group"
            items(shown, key = { it.id }) { message ->
                MessageRow(context, client, message, groupChat)
            }
            if (typing) {
                item {
                    Text(
                        "对方正在输入…",
                        fontSize = 11.sp,
                        color = WhaleColors.current.muted,
                        modifier = Modifier.padding(start = 8.dp, top = 4.dp),
                    )
                }
            }
        }

        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 10.dp, vertical = 8.dp),
            verticalAlignment = Alignment.Bottom,
        ) {
            var attachOpen by remember { mutableStateOf(false) }
            Box {
                TextButton(onClick = { attachOpen = true }) {
                    Icon(
                        painter = painterResource(R.drawable.ic_plus),
                        contentDescription = "附件",
                        tint = WhaleColors.current.muted,
                        modifier = Modifier.size(20.dp),
                    )
                }
                DropdownMenu(expanded = attachOpen, onDismissRequest = { attachOpen = false }) {
                    DropdownMenuItem(text = { Text("图片") }, onClick = {
                        attachOpen = false
                        imagePicker.launch("image/*")
                    })
                    DropdownMenuItem(text = { Text("视频") }, onClick = {
                        attachOpen = false
                        videoPicker.launch("video/*")
                    })
                    DropdownMenuItem(text = { Text("文件") }, onClick = {
                        attachOpen = false
                        filePicker.launch("*/*")
                    })
                }
            }
            OutlinedTextField(
                value = input,
                onValueChange = { input = it },
                modifier = Modifier.weight(1f),
                maxLines = 4,
                placeholder = { Text(if (chatId == "chat") "发消息…" else "和她说点什么…", fontSize = 13.sp) },
                shape = RoundedCornerShape(18.dp),
            )
            Spacer(Modifier.width(6.dp))
            Surface(
                shape = CircleShape,
                color = if (recording) WhaleColors.current.danger else WhaleColors.current.surface2,
                modifier = Modifier
                    .size(42.dp)
                    .clip(CircleShape)
                    .clickable {
                        if (recording) {
                            val result = recorder.stop()
                            recording = false
                            if (result != null) client.sendVoice(result.first, result.second, "audio/mp4")
                        } else {
                            if (recorder.start()) {
                                recording = true
                            } else {
                                Toast.makeText(context, "没拿到麦克风权限", Toast.LENGTH_SHORT).show()
                            }
                        }
                    },
            ) {
                Box(contentAlignment = Alignment.Center) {
                    Icon(
                    painter = painterResource(if (recording) R.drawable.ic_pause else R.drawable.ic_mic),
                    contentDescription = if (recording) "停止录音" else "录音",
                    tint = if (recording) Color.White else WhaleColors.current.muted,
                    modifier = Modifier.size(20.dp),
                )
                }
            }
            Spacer(Modifier.width(6.dp))
            Surface(
                shape = CircleShape,
                color = if (input.isBlank()) WhaleColors.current.surface2 else WhaleColors.current.accent,
                modifier = Modifier
                    .size(42.dp)
                    .clip(CircleShape)
                    .clickable(enabled = input.isNotBlank()) {
                        client.sendText(input)
                        input = ""
                        scope.launch { }
                    },
            ) {
                Box(contentAlignment = Alignment.Center) {
                    Icon(
                    painter = painterResource(R.drawable.ic_send),
                    contentDescription = "发送",
                    tint = if (input.isBlank()) WhaleColors.current.muted else Color.White,
                    modifier = Modifier.size(19.dp),
                )
                }
            }
        }

        if (showTheme) {
            ThemeDialog(onClose = { showTheme = false })
        }

    }
    }

}

@Composable
private fun ThemeDialog(onClose: () -> Unit) {
    val accents = listOf(
        "B 站粉" to Color(0xFFFB7299),
        "B 站蓝" to Color(0xFF00A1D6),
        "青" to Color(0xFF24D3C4),
        "紫" to Color(0xFF8B5CF6),
        "橙" to Color(0xFFFF8A3D),
    )
    AlertDialog(
        onDismissRequest = onClose,
        confirmButton = {
            TextButton(onClick = { onClose() }) { Text("好") }
        },
        title = { Text("外观") },
        text = {
            Column {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text("深色", fontSize = 13.sp)
                    Spacer(Modifier.width(12.dp))
                    androidx.compose.material3.Switch(
                        checked = Whale.darkState.value,
                        onCheckedChange = {
                            Whale.darkState.value = it
                            Whale.prefs.theme = if (it) "dark" else "light"
                        },
                    )
                }
                Spacer(Modifier.height(10.dp))
                Text("免打扰（留空不启用）", fontSize = 13.sp)
                Spacer(Modifier.height(6.dp))
                Row(verticalAlignment = Alignment.CenterVertically) {
                    var from by remember { mutableStateOf(Whale.prefs.quietFrom) }
                    var to by remember { mutableStateOf(Whale.prefs.quietTo) }
                    OutlinedTextField(
                        value = from,
                        onValueChange = {
                            from = it
                            Whale.prefs.quietFrom = it.trim()
                            Notifications.quietFrom = it.trim()
                        },
                        singleLine = true,
                        placeholder = { Text("23:00", fontSize = 12.sp) },
                        modifier = Modifier.width(110.dp),
                    )
                    Text(" — ", fontSize = 12.sp, color = WhaleColors.current.muted)
                    OutlinedTextField(
                        value = to,
                        onValueChange = {
                            to = it
                            Whale.prefs.quietTo = it.trim()
                            Notifications.quietTo = it.trim()
                        },
                        singleLine = true,
                        placeholder = { Text("08:00", fontSize = 12.sp) },
                        modifier = Modifier.width(110.dp),
                    )
                }
                Spacer(Modifier.height(10.dp))
                Text("强调色", fontSize = 13.sp)
                Spacer(Modifier.height(8.dp))
                Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    accents.forEach { (name, color) ->
                        Column(horizontalAlignment = Alignment.CenterHorizontally) {
                            Box(
                                Modifier
                                    .size(28.dp)
                                    .clip(CircleShape)
                                    .background(color)
                                    .clickable {
                                        Whale.accentState.value = color
                                        Whale.prefs.accentColor = color.toArgb()
                                    },
                            )
                            Text(name, fontSize = 9.sp, color = WhaleColors.current.muted)
                        }
                    }
                }
            }
        },
    )
}

private fun conversationTitle(conversations: List<ConversationInfo>, chatId: String): String =
    conversations.firstOrNull { it.id == chatId }?.title ?: "聊天"

private fun sendPicked(context: Context, client: WhaleClient, uri: Uri, kind: String) {
    val resolver = context.contentResolver
    val name = queryName(context, uri) ?: "file"
    val mime = resolver.getType(uri) ?: "application/octet-stream"
    try {
        val bytes = resolver.openInputStream(uri)?.use { it.readBytes() } ?: return
        when (kind) {
            "image" -> client.sendImage(bytes, name, mime)
            "video" -> client.sendVideo(bytes, name, mime, 0L)
            else -> client.sendFile(bytes, name, mime)
        }
    } catch (error: Exception) {
        Toast.makeText(context, "读取失败：" + (error.message ?: ""), Toast.LENGTH_LONG).show()
    }
}

private fun queryName(context: Context, uri: Uri): String? {
    context.contentResolver.query(uri, null, null, null, null)?.use { cursor ->
        if (cursor.moveToFirst()) {
            val index = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
            if (index >= 0 && !cursor.isNull(index)) return cursor.getString(index)
        }
    }
    return uri.lastPathSegment
}

@Composable
private fun MessageRow(context: Context, client: WhaleClient, message: ChatMessage, group: Boolean = false) {
    val mine = message.sender == "mobile"
    if (message.type == "system") {
        Box(Modifier.fillMaxWidth(), contentAlignment = Alignment.Center) {
            Text(
                message.text(),
                fontSize = 11.sp,
                color = WhaleColors.current.muted,
                modifier = Modifier
                    .clip(RoundedCornerShape(10.dp))
                    .background(WhaleColors.current.panel)
                    .padding(horizontal = 10.dp, vertical = 4.dp),
            )
        }
        return
    }

    Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = if (mine) Arrangement.End else Arrangement.Start,
    ) {
        Column(
            horizontalAlignment = if (mine) Alignment.End else Alignment.Start,
            modifier = Modifier.widthIn(max = 300.dp),
        ) {
            if (group && !mine) {
                Text(
                    when (message.sender) {
                        "dsh" -> "大肥鱼"
                        "mobile" -> "手机"
                        else -> "电脑"
                    },
                    fontSize = 11.sp,
                    color = WhaleColors.current.muted,
                    modifier = Modifier.padding(start = 4.dp, bottom = 2.dp),
                )
            }
            if (!message.reasoning.isNullOrEmpty() && !mine) {
                ReasoningBox(message.reasoning ?: "")
                Spacer(Modifier.height(4.dp))
            }
            Surface(
                color = when {
                    mine -> WhaleColors.current.mine
                    message.sender == "dsh" -> WhaleColors.current.ai
                    else -> WhaleColors.current.other
                },
                shape = RoundedCornerShape(Whale.bubbleState.value.dp),
            ) {
                Box(Modifier.padding(horizontal = 12.dp, vertical = 8.dp)) {
                    when (message.type) {
                        "image" -> ImageBubble(context, client, message)
                        "voice" -> VoiceBubble(context, client, message, mine)
                        "video", "file" -> FileBubble(context, client, message, mine)
                        "sticker" -> Text("🐳", fontSize = 28.sp)
                        else -> Text(
                            message.text(),
                            color = if (mine) Color.White else WhaleColors.current.text,
                            fontSize = 14.sp,
                            lineHeight = 21.sp,
                        )
                    }
                }
            }
            Row(
                verticalAlignment = Alignment.CenterVertically,
                modifier = Modifier.padding(top = 2.dp, start = 4.dp, end = 4.dp),
            ) {
                Text(timeText(message.ts), fontSize = 9.sp, color = WhaleColors.current.muted)
                if (mine) {
                    Spacer(Modifier.width(4.dp))
                    Text(
                        statusGlyph(message.status),
                        fontSize = 9.sp,
                        color = if (message.status == "failed") WhaleColors.current.danger else WhaleColors.current.muted,
                    )
                }
                if (mine && message.status == "failed") {
                    Spacer(Modifier.width(6.dp))
                    Text(
                        "重发",
                        fontSize = 9.sp,
                        color = WhaleColors.current.teal,
                        modifier = Modifier.clickable { client.retry(message) },
                    )
                }
            }
        }
    }
}

@Composable
private fun ReasoningBox(text: String) {
    var open by remember { mutableStateOf(false) }
    Surface(
        color = WhaleColors.current.panel,
        shape = RoundedCornerShape(12.dp),
        modifier = Modifier.fillMaxWidth(),
    ) {
        Column(Modifier.padding(10.dp)) {
            Row(
                modifier = Modifier.clickable { open = !open },
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text("🧠 思考过程", fontSize = 11.sp, color = WhaleColors.current.muted)
                Spacer(Modifier.weight(1f))
                Text(if (open) "▾" else "▸", fontSize = 11.sp, color = WhaleColors.current.muted)
            }
            if (open) {
                Spacer(Modifier.height(6.dp))
                Text(text, fontSize = 11.sp, color = WhaleColors.current.muted, lineHeight = 17.sp)
            }
        }
    }
}

@Composable
private fun ImageBubble(context: Context, client: WhaleClient, message: ChatMessage) {
    val mediaId = message.mediaId() ?: return
    AsyncImage(
        model = ImageRequest.Builder(context)
            .data(client.mediaUrl(mediaId))
            .addHeader("Authorization", client.authHeader() ?: "")
            .crossfade(true)
            .build(),
        contentDescription = null,
        contentScale = ContentScale.Crop,
        onError = { error ->
            android.util.Log.w("WhaleImage", "加载失败 " + message.id + " -> " + (error.result.throwable?.toString() ?: "?"))
        },
        modifier = Modifier
            .widthIn(min = 140.dp, max = 250.dp)
            .heightIn(min = 110.dp)
            .clip(RoundedCornerShape(12.dp))
            .background(WhaleColors.current.surface2),
    )
}

@Composable
private fun FileBubble(context: Context, client: WhaleClient, message: ChatMessage, mine: Boolean) {
    val titleColor = if (mine) Color.White else WhaleColors.current.text
    val subColor = if (mine) Color.White.copy(alpha = 0.85f) else WhaleColors.current.muted
    val scope = rememberCoroutineScope()
    Row(
        modifier = Modifier
            .widthIn(min = 180.dp)
            .clickable {
                scope.launch {
                    try {
                        val file = client.download(message.mediaId() ?: "", message.fileName())
                        openFile(context, file, message.mimeType())
                    } catch (error: Exception) {
                        Toast.makeText(context, "打不开：" + (error.message ?: ""), Toast.LENGTH_LONG).show()
                    }
                }
            },
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(if (message.type == "video") "🎬" else "📄", fontSize = 22.sp)
        Spacer(Modifier.width(10.dp))
        Column {
            Text(
                message.fileName(),
                color = titleColor,
                fontSize = 13.sp,
                maxLines = 1,
            )
            Text(
                humanSize(message.size()) + (if (message.type == "video") " · 视频" else ""),
                color = subColor,
                fontSize = 10.sp,
            )
        }
    }
}

@Composable
private fun VoiceBubble(context: Context, client: WhaleClient, message: ChatMessage, mine: Boolean) {
    val voiceColor = if (mine) Color.White else WhaleColors.current.text
    val scope = rememberCoroutineScope()
    var player by remember { mutableStateOf<MediaPlayer?>(null) }
    var playing by remember { mutableStateOf(false) }
    DisposableEffect(Unit) {
        onDispose {
            player?.release()
            player = null
        }
    }
    Row(
        modifier = Modifier
            .widthIn(min = 120.dp)
            .clickable {
                if (playing) {
                    player?.pause()
                    playing = false
                    return@clickable
                }
                scope.launch {
                    try {
                        val file = client.download(message.mediaId() ?: "", "voice.m4a")
                        val created = MediaPlayer().apply {
                            setDataSource(file.absolutePath)
                            prepare()
                            setOnCompletionListener { playing = false }
                        }
                        player?.release()
                        player = created
                        created.start()
                        playing = true
                    } catch (error: Exception) {
                        Toast.makeText(context, "播放失败", Toast.LENGTH_SHORT).show()
                    }
                }
            },
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(
            painter = painterResource(if (playing) R.drawable.ic_pause else R.drawable.ic_play),
            contentDescription = if (playing) "暂停" else "播放",
            tint = voiceColor,
            modifier = Modifier.size(15.dp),
        )
        Spacer(Modifier.width(8.dp))
        Text(
            (message.durationMs() / 1000).toString() + "\"",
            color = voiceColor,
            fontSize = 13.sp,
        )
    }
}

private fun openFile(context: Context, file: File, mime: String) {
    val uri = FileProvider.getUriForFile(context, context.packageName + ".fileprovider", file)
    val intent = Intent(Intent.ACTION_VIEW).apply {
        setDataAndType(uri, mime)
        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
    }
    try {
        context.startActivity(intent)
    } catch (error: Exception) {
        Toast.makeText(context, "没有能打开这个文件的应用", Toast.LENGTH_LONG).show()
    }
}

private fun statusGlyph(status: String): String = when (status) {
    "sending" -> "···"
    "sent" -> "✓"
    "delivered", "read" -> "✓✓"
    "failed" -> "发送失败"
    else -> ""
}

private fun timeText(ts: Long): String {
    if (ts <= 0) return ""
    return SimpleDateFormat("HH:mm", Locale.getDefault()).format(Date(ts))
}

private fun humanSize(size: Long): String {
    if (size <= 0) return ""
    val units = listOf("B", "KB", "MB", "GB")
    var value = size.toDouble()
    var index = 0
    while (value >= 1024 && index < units.size - 1) {
        value /= 1024
        index += 1
    }
    return if (index == 0) value.toInt().toString() + " " + units[index]
    else String.format(Locale.US, "%.1f %s", value, units[index])
}