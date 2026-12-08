package com.whalechat.whalechat.ui

import androidx.compose.foundation.BorderStroke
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
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.offset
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
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutVertically
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsFocusedAsState
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.LocalContentColor
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.produceState
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.lerp
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.boundsInWindow
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.unit.IntOffset
import android.os.SystemClock
import kotlinx.coroutines.android.awaitFrame
import kotlinx.coroutines.delay
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.material3.pulltorefresh.PullToRefreshDefaults
import androidx.compose.material3.pulltorefresh.rememberPullToRefreshState
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlin.math.roundToInt
import androidx.core.content.FileProvider
import coil.compose.AsyncImage
import coil.request.ImageRequest
import com.journeyapps.barcodescanner.ScanContract
import com.journeyapps.barcodescanner.ScanOptions
import com.whalechat.whalechat.net.ClientStatus
import androidx.compose.material3.Icon
import androidx.compose.ui.res.painterResource
import com.whalechat.whalechat.R
import com.whalechat.whalechat.net.Notifications
import com.whalechat.whalechat.net.WhaleClient
import com.whalechat.whalechat.protocol.ChatMessage
import com.whalechat.whalechat.protocol.ConversationInfo
import com.whalechat.whalechat.protocol.PairingPayload
import com.whalechat.whalechat.ui.deco.ChatBackdrop
import com.whalechat.whalechat.ui.deco.DecoState
import com.whalechat.whalechat.ui.deco.Decoration
import com.whalechat.whalechat.ui.deco.FramedAvatar
import com.whalechat.whalechat.ui.deco.NineSlicePainter
import com.whalechat.whalechat.ui.deco.PendantOverlay
import com.whalechat.whalechat.ui.deco.loadDecoBitmap
import com.whalechat.whalechat.ui.deco.parseColor
import kotlinx.serialization.json.contentOrNull
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.first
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
        // 截图辅助深链：whale://shot/<page>
        intent?.data?.let { uri ->
            if (uri.scheme == "whale" && uri.host == "shot") {
                Whale.shotPage.value = uri.pathSegments.firstOrNull()
            }
        }
        // 3.5.1：用户手动覆盖优先，否则跟随系统（areAnimatorsEnabled + 动画倍率）
        Motion.override = when (Whale.prefs.motionMode) {
            "reduced" -> true
            "full" -> false
            else -> null
        }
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

    var scanOpen by remember { mutableStateOf(false) }
    fun acceptCode(contents: String) {
        try {
            client.pair(PairingPayload.parse(contents))
        } catch (exception: Exception) {
            Toast.makeText(context, exception.message ?: "二维码不对", Toast.LENGTH_LONG).show()
        }
    }

    LaunchedEffect(status) {
        if (status == ClientStatus.Connected) onConnected()
    }

    Box(Modifier.fillMaxSize()) {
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
            WhaleIcon(size = 34.dp, color = Color.White)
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
            scanOpen = true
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

        if (scanOpen) {
            ScanScreen(
                onClose = { scanOpen = false },
                onResult = { contents ->
                    scanOpen = false
                    acceptCode(contents)
                },
            )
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

/** 飞入途中画面的幽灵副本。 */
private data class FlightGhost(
    val messageId: String,
    val text: String,
    /** 起飞点（发送按钮中心，窗口坐标） */
    val from: Offset,
    /** 整个消息列表的窗口矩形：用来算幽灵最后落在哪 */
    val area: Rect,
    /** 目标行在窗口里的垂直中心 */
    val centerY: Float,
)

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
  var infoOpen by remember { mutableStateOf(false) }
            var newChatOpen by remember { mutableStateOf(false) }
            var newChatName by remember { mutableStateOf("") }
            var newChatGroup by remember { mutableStateOf(true) }
    var input by remember { mutableStateOf("") }
    var searchOpen by remember { mutableStateOf(false) }
    var searchQuery by remember { mutableStateOf("") }
    var showTheme by remember { mutableStateOf(false) }
    var recording by remember { mutableStateOf(false) }
    var emojiOpen by remember { mutableStateOf(false) }
    // 长按进多选：选一批一次删掉
    var selecting by remember { mutableStateOf(false) }
    var selectedIds by remember { mutableStateOf(setOf<String>()) }
    var confirmDelete by remember { mutableStateOf(false) }
    // 编辑消息
    var editTarget by remember { mutableStateOf<ChatMessage?>(null) }
    var editDraft by remember { mutableStateOf("") }
    // 刚删掉的一批：10 秒内可以撤销
    var undoIds by remember { mutableStateOf(setOf<String>()) }
    LaunchedEffect(undoIds) {
        if (undoIds.isNotEmpty()) {
            delay(10_000)
            undoIds = emptySet()
        }
    }
    // 下拉刷新：拉一下跟电脑端对一次历史
    var refreshing by remember { mutableStateOf(false) }
    val refreshContext = LocalContext.current
    LaunchedEffect(refreshing) {
        if (refreshing) {
            delay(900)
            refreshing = false
            // 给个明确回执：下拉之后到底有没有去主机拿数据
            Toast.makeText(refreshContext, "已和电脑同步", Toast.LENGTH_SHORT).show()
        }
    }

    // 7.2 发送飞入：记下发按钮位置，等这条消息落到列表里再把它「飞」过去
    var sendButtonCenter by remember { mutableStateOf<Offset?>(null) }
    var listRect by remember { mutableStateOf<Rect?>(null) }
    var flightGhost by remember { mutableStateOf<FlightGhost?>(null) }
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
    val decoState by client.deco.collectAsState()
    val reduced = remember { Motion.isReduced(context) }
    // 第一次进入这个会话时整屏都算「已见」，只有之后新到的才播入场
    val seenIds = remember(chatId) { mutableSetOf<String>().apply { addAll(shown.map { it.id }) } }

    LaunchedEffect(chatId) { client.selectChat(chatId) }
    // 切换会话时直接落到最底，不做滚动动画
    LaunchedEffect(chatId) {
        if (shown.isNotEmpty()) {
            listState.scrollToItem(shown.size - 1)
        }
    }
    // 新消息到也直接落底（scrollToItem 无动画，不弹）
    LaunchedEffect(messages.size, chatId) {
        if (messages.isNotEmpty()) listState.scrollToItem(messages.size - 1)
    }
    LaunchedEffect(chatId, messages.size) { client.markRead() }

    var pickForSticker by remember { mutableStateOf(false) }
  var stickerPending by remember { mutableStateOf<Pair<ByteArray, String>?>(null) }
  var stickerName by remember { mutableStateOf("") }
  val imagePicker = rememberLauncherForActivityResult(ActivityResultContracts.GetContent()) { uri ->
        if (uri != null && pickForSticker) {
            pickForSticker = false
            scope.launch {
                val data = withContext(Dispatchers.IO) {
                    runCatching {
                        val bytes = context.contentResolver.openInputStream(uri)?.use { it.readBytes() }
                        val mime = context.contentResolver.getType(uri) ?: "image/png"
                        if (bytes == null) null else bytes to mime
                    }.getOrNull()
                }
                if (data != null) { stickerPending = data; stickerName = "" }
            }
        } else if (uri != null) sendPicked(context, client, uri, "image")
    }
    val videoPicker = rememberLauncherForActivityResult(ActivityResultContracts.GetContent()) { uri ->
        if (uri != null) sendPicked(context, client, uri, "video")
    }
    val filePicker = rememberLauncherForActivityResult(ActivityResultContracts.GetContent()) { uri ->
        if (uri != null) sendPicked(context, client, uri, "file")
    }

    Box(Modifier.fillMaxSize()) {
    ChatBackdrop(
        background = decoState?.self?.background,
        reduced = reduced,
        modifier = Modifier.matchParentSize(),
    )
    Column(
        modifier = Modifier
            .fillMaxSize()
            .statusBarsPadding()
            .navigationBarsPadding()
            .imePadding()
            .background(WhaleColors.current.bg.copy(alpha = 0.86f)),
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
                TextButton(onClick = { infoOpen = true }) {
                    Icon(
                        painter = painterResource(R.drawable.ic_menu),
                        contentDescription = "聊天信息",
                        tint = WhaleColors.current.muted,
                        modifier = Modifier.size(18.dp),
                    )
                }
                if (newChatOpen) {
                androidx.compose.ui.window.Dialog(onDismissRequest = { newChatOpen = false }) {
                    Surface(shape = RoundedCornerShape(16.dp), color = WhaleColors.current.bg) {
                        Column(Modifier.padding(16.dp).fillMaxWidth()) {
                            Text("新建会话", fontSize = 15.sp)
                            Spacer(Modifier.height(10.dp))
                            OutlinedTextField(
                                value = newChatName,
                                onValueChange = { newChatName = it },
                                singleLine = true,
                                label = { Text("名字") },
                                modifier = Modifier.fillMaxWidth(),
                            )
                            Spacer(Modifier.height(10.dp))
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                TextButton(onClick = { newChatGroup = true }) {
                                    Text((if (newChatGroup) "● " else "○ ") + "群聊")
                                }
                                TextButton(onClick = { newChatGroup = false }) {
                                    Text((if (!newChatGroup) "● " else "○ ") + "AI 会话")
                                }
                            }
                            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End) {
                                TextButton(onClick = { newChatOpen = false }) { Text("取消") }
                                TextButton(onClick = {
                                    val name = newChatName.trim().ifEmpty { if (newChatGroup) "群聊" else "AI 会话" }
                                    client.createConversation(name, if (newChatGroup) "group" else "ai")
                                    newChatOpen = false
                                }) { Text("创建") }
                            }
                        }
                    }
                }
            }
            DropdownMenu(expanded = menuOpen, onDismissRequest = { menuOpen = false }) {
            DropdownMenuItem(text = { Text("重新连接") }, onClick = {
                        menuOpen = false
                        client.connect()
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

        if (infoOpen) {
            val current = conversations.firstOrNull { it.id == chatId }
            val isGroup = current?.kind == "group"
            Surface(Modifier.fillMaxSize(), color = WhaleColors.current.bg) {
                Column(Modifier.fillMaxSize()) {
                    Row(
                        Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 12.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Box(
                            modifier = Modifier
                                .clickable { infoOpen = false }
                                .padding(end = 12.dp),
                        ) {
                            ChevronLeftIcon(size = 20.dp, color = WhaleColors.current.text)
                        }
                        Text(if (isGroup) "群聊信息" else "聊天信息", fontSize = 16.sp, color = WhaleColors.current.text)
                    }
                    Column(Modifier.padding(horizontal = 16.dp)) {
                        Spacer(Modifier.height(4.dp))
                        Text(current?.title ?: "会话", fontSize = 14.sp, color = WhaleColors.current.text)
                        if (isGroup) {
                            Spacer(Modifier.height(6.dp))
                            Text("成员 " + (current?.members?.size ?: 0) + " 人", fontSize = 12.sp, color = WhaleColors.current.muted)
                            Spacer(Modifier.height(6.dp))
                            current?.members?.forEach { member ->
                                val label = when (member) {
                                    "pc" -> "电脑（群主）"
                                    "dsh" -> "大肥鱼（AI）"
                                    else -> "手机（" + member.takeLast(4) + "）"
                                }
                                Text("· " + label, fontSize = 12.sp, color = WhaleColors.current.text)
                                Spacer(Modifier.height(2.dp))
                            }
                            val announce = current?.announce ?: ""
                            if (announce.isNotEmpty()) {
                                Spacer(Modifier.height(8.dp))
                                Text("群公告", fontSize = 11.sp, color = WhaleColors.current.muted)
                                Text(announce, fontSize = 12.sp, color = WhaleColors.current.text)
                            }
                        }
                    }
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

        val announceText = conversations.firstOrNull { it.id == chatId }?.announce ?: ""
        val announceSeenKey = "announce_seen_" + chatId
        var announceSeen by remember(chatId, announceText) {
            mutableStateOf(Whale.prefs.getString(announceSeenKey, ""))
        }
        if (announceText.isNotEmpty() && announceSeen != announceText) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 12.dp, vertical = 4.dp)
                    .background(WhaleColors.current.surface2, RoundedCornerShape(10.dp))
                    .padding(horizontal = 10.dp, vertical = 8.dp),
                verticalAlignment = Alignment.Top,
            ) {
                Text(
                    "公告",
                    fontSize = 10.sp,
                    color = Color.White,
                    modifier = Modifier
                        .background(WhaleColors.current.accent, RoundedCornerShape(5.dp))
                        .padding(horizontal = 5.dp, vertical = 1.dp),
                )
                Spacer(Modifier.width(8.dp))
                Text(
                    announceText,
                    fontSize = 12.sp,
                    color = WhaleColors.current.text,
                    maxLines = 3,
                    modifier = Modifier.weight(1f),
                )
                Text(
                    "知道了",
                    fontSize = 11.sp,
                    color = WhaleColors.current.accent,
                    modifier = Modifier
                        .clickable {
                            Whale.prefs.putString(announceSeenKey, announceText)
                            announceSeen = announceText
                        }
                        .padding(start = 8.dp),
                )
            }
        }

        // 删除后的撤销条
        if (!selecting && undoIds.isNotEmpty()) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 12.dp, vertical = 4.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(
                    "已删除 " + undoIds.size + " 条消息",
                    fontSize = 12.sp,
                    color = WhaleColors.current.muted,
                    modifier = Modifier.weight(1f),
                )
                Text(
                    "撤销",
                    fontSize = 12.sp,
                    color = WhaleColors.current.accent,
                    modifier = Modifier
                        .clickable {
                            val ids = undoIds.toList()
                            undoIds = emptySet()
                            client.sendSpace("message.undo", kotlinx.serialization.json.buildJsonObject {
                                put(
                                    "ids",
                                    kotlinx.serialization.json.JsonArray(
                                        ids.map { kotlinx.serialization.json.JsonPrimitive(it) },
                                    ),
                                )
                            })
                        }
                        .padding(horizontal = 8.dp, vertical = 4.dp),
                )
                Text(
                    "关闭",
                    fontSize = 12.sp,
                    color = WhaleColors.current.muted,
                    modifier = Modifier
                        .clickable { undoIds = emptySet() }
                        .padding(start = 8.dp, top = 4.dp, bottom = 4.dp),
                )
            }
        }

        // 多选操作条
        if (selecting) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 12.dp, vertical = 4.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(
                    "已选 " + selectedIds.size + " 条",
                    fontSize = 12.sp,
                    color = WhaleColors.current.muted,
                    modifier = Modifier.weight(1f),
                )
                val single = if (selectedIds.size == 1) messages.firstOrNull { it.id in selectedIds } else null
                if (single != null && single.sender == "mobile" && single.type == "text") {
                    Text(
                        "编辑",
                        fontSize = 12.sp,
                        color = WhaleColors.current.accent,
                        modifier = Modifier
                            .clickable {
                                editTarget = single
                                editDraft = single.text()
                            }
                            .padding(horizontal = 8.dp, vertical = 4.dp),
                    )
                }
                Text(
                    "全选",
                    fontSize = 12.sp,
                    color = WhaleColors.current.accent,
                    modifier = Modifier
                        .clickable { selectedIds = messages.map { it.id }.toSet() }
                        .padding(horizontal = 8.dp, vertical = 4.dp),
                )
                Text(
                    "删除",
                    fontSize = 12.sp,
                    color = if (selectedIds.isEmpty()) WhaleColors.current.muted else WhaleColors.current.danger,
                    modifier = Modifier
                        .clickable(enabled = selectedIds.isNotEmpty()) { confirmDelete = true }
                        .padding(horizontal = 8.dp, vertical = 4.dp),
                )
                Text(
                    "取消",
                    fontSize = 12.sp,
                    color = WhaleColors.current.muted,
                    modifier = Modifier
                        .clickable { selecting = false; selectedIds = emptySet() }
                        .padding(start = 8.dp, top = 4.dp, bottom = 4.dp),
                )
            }
        }

        editTarget?.let { target ->
            val editFocus = remember { FocusRequester() }
            androidx.compose.runtime.LaunchedEffect(target.id) {
                runCatching { editFocus.requestFocus() }
            }
            AlertDialog(
                onDismissRequest = { editTarget = null },
                title = { Text("编辑消息", fontSize = 16.sp) },
                text = {
                    OutlinedTextField(
                        value = editDraft,
                        onValueChange = { editDraft = it },
                        singleLine = false,
                        modifier = Modifier.fillMaxWidth().focusRequester(editFocus),
                    )
                },
                confirmButton = {
                    TextButton(onClick = {
                        val body = editDraft.trim()
                        if (body.isNotEmpty()) {
                            client.sendSpace("message.edit", kotlinx.serialization.json.buildJsonObject {
                                put("id", kotlinx.serialization.json.JsonPrimitive(target.id))
                                put("text", kotlinx.serialization.json.JsonPrimitive(body))
                            })
                        }
                        editTarget = null
                        selecting = false
                        selectedIds = emptySet()
                    }) { Text("保存") }
                },
                dismissButton = {
                    TextButton(onClick = { editTarget = null }) { Text("取消") }
                },
            )
        }

        if (confirmDelete) {
            AlertDialog(
                onDismissRequest = { confirmDelete = false },
                title = { Text("删除消息", fontSize = 16.sp) },
                text = { Text("删除选中的 " + selectedIds.size + " 条消息？电脑端和手机端都会删掉。", fontSize = 13.sp) },
                confirmButton = {
                    TextButton(onClick = {
                        val ids = selectedIds
                        client.deleteMessages(ids)
                        undoIds = ids.toSet()
                        selectedIds = emptySet()
                        selecting = false
                        confirmDelete = false
                    }) { Text("删除", color = WhaleColors.current.danger) }
                },
                dismissButton = {
                    TextButton(onClick = { confirmDelete = false }) { Text("取消") }
                },
            )
        }

        // 断线提示：别让人以为消息就是全部了
        if (status != ClientStatus.Connected) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 12.dp, vertical = 2.dp)
                    .background(WhaleColors.current.surface2.copy(alpha = 0.7f), RoundedCornerShape(10.dp))
                    .padding(horizontal = 10.dp, vertical = 6.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(
                    when (status) {
                        ClientStatus.Connecting -> "正在连接电脑…"
                        ClientStatus.Pairing -> "正在配对…"
                        ClientStatus.Error -> "连不上电脑，检查是不是同一个 WiFi"
                        else -> "还没连上电脑"
                    },
                    fontSize = 11.sp,
                    color = WhaleColors.current.muted,
                    modifier = Modifier.weight(1f),
                )
                Text(
                    "重连",
                    fontSize = 11.sp,
                    color = WhaleColors.current.accent,
                    modifier = Modifier
                        .clickable {
                            if (status == ClientStatus.Connected || status == ClientStatus.Connecting) client.pullRefresh()
                            else client.connect()
                        }
                        .padding(start = 8.dp),
                )
            }
        }

        val pullState = rememberPullToRefreshState()
        PullToRefreshBox(
            isRefreshing = refreshing,
            onRefresh = {
                client.pullRefresh()
                refreshing = true
            },
            state = pullState,
            indicator = {
                PullToRefreshDefaults.Indicator(
                    state = pullState,
                    isRefreshing = refreshing,
                    modifier = Modifier.align(Alignment.TopCenter),
                    containerColor = WhaleColors.current.surface2,
                    color = WhaleColors.current.accent,
                )
            },
            modifier = Modifier
                .weight(1f)
                .fillMaxWidth(),
        ) {
        LazyColumn(
            state = listState,
            modifier = Modifier
                .fillMaxSize()
                .padding(horizontal = 12.dp)
                .onGloballyPositioned { listRect = it.boundsInWindow() },
            verticalArrangement = Arrangement.spacedBy(6.dp),
            contentPadding = androidx.compose.foundation.layout.PaddingValues(vertical = 10.dp),
        ) {
            val groupChat = conversations.firstOrNull { it.id == chatId }?.kind == "group"
            items(shown, key = { it.id }) { message ->
                // 新消息插进来时别的条目平滑让位，而不是一跳
                val animated = Modifier.animateItem()
                val isNew = remember(message.id) { !seenIds.contains(message.id) }
                SideEffect { seenIds.add(message.id) }
                Box(animated) {
                    MessageRow(
                        context = context,
                        client = client,
                        message = message,
                        selecting = selecting,
                        selected = selectedIds.contains(message.id),
                        onStartSelect = {
                            selecting = true
                            selectedIds = setOf(message.id)
                        },
                        onToggleSelect = {
                            selectedIds = if (selectedIds.contains(message.id)) selectedIds - message.id else selectedIds + message.id
                        },
                        group = groupChat,
                        doc = decoState?.forSender(message.senderId, message.sender, client.prefs.deviceId),
                        photoUrl = avatarUrlFor(decoState, message, client),
                        reduced = reduced,
                        animateEnter = isNew,
                        hidden = flightGhost?.messageId == message.id,
                    )
                }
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
        }

        // 4. 表情面板：滑入 + 淡入，不是直接蹦出来
        AnimatedVisibility(
            visible = emojiOpen,
            enter = slideInVertically(initialOffsetY = { it / 2 }, animationSpec = tween(Motion.ENTER, easing = Motion.EASE_ENTER)) + fadeIn(tween(Motion.ENTER)),
            exit = slideOutVertically(targetOffsetY = { it / 2 }, animationSpec = tween(Motion.FAST)) + fadeOut(tween(Motion.FAST)),
        ) {
            var emojiTab by remember { mutableStateOf(0) }
            var emojiReload by remember { mutableStateOf(0) }
            val emojiStickers by produceState(emptyList<Pair<String, String>>(), emojiReload) {
                value = client.stickers()
            }
            Column(Modifier.fillMaxWidth().padding(horizontal = 10.dp)) {
                Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    Text(
                        "表情",
                        fontSize = 12.sp,
                        color = if (emojiTab == 0) WhaleColors.current.accent else WhaleColors.current.muted,
                        modifier = Modifier.clickable { emojiTab = 0 },
                    )
                    Text(
                        "表情包",
                        fontSize = 12.sp,
                        color = if (emojiTab == 1) WhaleColors.current.accent else WhaleColors.current.muted,
                        modifier = Modifier.clickable { emojiTab = 1 },
                    )
                }
                Spacer(Modifier.height(4.dp))
                if (emojiTab == 1) {
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        for ((name, id) in emojiStickers.take(8)) {
                            StickerThumb(
                                client = client,
                                mediaId = id,
                                context = context,
                                modifier = Modifier
                                    .size(44.dp)
                                    .clip(RoundedCornerShape(8.dp))
                                    .combinedClickable(
                                        onClick = { client.sendSticker(id, name); emojiOpen = false },
                                        onLongClick = { client.removeSticker(id); emojiReload += 1 },
                                    ),
                            )
                        }
                    }
                    return@Column
                }
            }
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 10.dp),
                horizontalArrangement = Arrangement.spacedBy(4.dp),
            ) {
                listOf("🐳", "😊", "🥲", "😴", "👍", "🎉", "🌙", "🍜").forEach { emoji ->
                    Text(
                        emoji,
                        fontSize = 20.sp,
                        modifier = Modifier
                            .clip(RoundedCornerShape(8.dp))
                            .clickable {
                                input += emoji
                                emojiOpen = false
                            }
                            .padding(horizontal = 6.dp, vertical = 4.dp),
                    )
                }
            }
        }

        var attachOpen by remember { mutableStateOf(false) }
        var stickerOpen by remember { mutableStateOf(false) }
        var personaOpen by remember { mutableStateOf(false) }
        if (attachOpen) {
            Column(Modifier.fillMaxWidth().padding(horizontal = 10.dp, vertical = 6.dp)) {
                val iconColor = WhaleColors.current.text
                val items: List<Triple<String, @Composable () -> Unit, () -> Unit>> = listOf(
                    Triple("相册", { AlbumIcon(20.dp, iconColor) }) { imagePicker.launch("image/*") },
                    Triple("拍摄", { CameraIcon(20.dp, iconColor) }) { videoPicker.launch("video/*") },
                    Triple("文件", { FileIcon(20.dp, iconColor) }) { filePicker.launch("*/*") },
                    Triple("表情包", { SmileIcon(20.dp, iconColor) }) { stickerOpen = true },
                    Triple("人设", { PencilIcon(20.dp, iconColor) }) { personaOpen = true },
                    Triple("@提及", { AtIcon(20.dp, iconColor) }) { input = input + "@" },
                    Triple("清空", { CloseIcon(18.dp, iconColor) }) { input = "" },
                )
                items.chunked(4).forEach { rowItems ->
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        rowItems.forEach { (label, icon, action) ->
                            Column(
                                horizontalAlignment = Alignment.CenterHorizontally,
                                modifier = Modifier
                                    .weight(1f)
                                    .clip(RoundedCornerShape(12.dp))
                                    .background(WhaleColors.current.surface2)
                                    .clickable { attachOpen = false; action() }
                                    .padding(vertical = 12.dp),
                            ) {
                                icon()
                                Spacer(Modifier.height(4.dp))
                                Text(label, fontSize = 11.sp, color = WhaleColors.current.muted)
                            }
                        }
                    }
                    Spacer(Modifier.height(8.dp))
                }
            }
        }

        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 6.dp, vertical = 8.dp),
            verticalAlignment = Alignment.Bottom,
            horizontalArrangement = Arrangement.spacedBy(4.dp),
        ) {
            // 6. 录音波纹：录的时候一圈圈扩散
            Box(contentAlignment = Alignment.Center) {
                if (recording && !reduced) {
                    val pulse = androidx.compose.animation.core.rememberInfiniteTransition(label = "ripple")
                    val scale by pulse.animateFloat(
                        initialValue = 1f,
                        targetValue = 2.1f,
                        animationSpec = androidx.compose.animation.core.infiniteRepeatable(
                            animation = tween(1200, easing = Motion.EASE_STANDARD),
                        ),
                        label = "ripple-scale",
                    )
                    val alpha by pulse.animateFloat(
                        initialValue = 0.5f,
                        targetValue = 0f,
                        animationSpec = androidx.compose.animation.core.infiniteRepeatable(
                            animation = tween(1200, easing = Motion.EASE_STANDARD),
                        ),
                        label = "ripple-alpha",
                    )
                    Box(
                        Modifier
                            .size(42.dp)
                            .graphicsLayer {
                                scaleX = scale
                                scaleY = scale
                                this.alpha = alpha
                            }
                            .clip(CircleShape)
                            .background(WhaleColors.current.danger),
                    )
                }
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
                            if (result == null) {
                                Toast.makeText(context, "录音太短，按住久一点再点一下结束", Toast.LENGTH_SHORT).show()
                            } else if (!client.connected) {
                                Toast.makeText(context, "没连上主机，语音没发出去", Toast.LENGTH_SHORT).show()
                            } else {
                                client.sendVoice(result.first, result.second, "audio/mp4")
                            }
                        } else {
                            if (!client.connected) {
                                Toast.makeText(context, "没连上主机，先等连接好", Toast.LENGTH_SHORT).show()
                            } else if (recorder.start()) {
                                recording = true
                            } else {
                                Toast.makeText(context, "没拿到麦克风权限，去系统设置里开一下", Toast.LENGTH_SHORT).show()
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
            }
            Spacer(Modifier.width(6.dp))
            var stickerReload by remember { mutableStateOf(0) }
            
            if (stickerPending != null) {
                androidx.compose.ui.window.Dialog(onDismissRequest = { stickerPending = null }) {
                    Surface(shape = RoundedCornerShape(16.dp), color = WhaleColors.current.bg) {
                        Column(Modifier.padding(14.dp).fillMaxWidth()) {
                            Text("给这张表情起个名字", fontSize = 14.sp)
                            Spacer(Modifier.height(8.dp))
                            androidx.compose.foundation.text.BasicTextField(
                                value = stickerName,
                                onValueChange = { stickerName = it },
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .background(WhaleColors.current.surface2, RoundedCornerShape(10.dp))
                                    .padding(10.dp),
                            )
                            Spacer(Modifier.height(10.dp))
                            Row(horizontalArrangement = Arrangement.End, modifier = Modifier.fillMaxWidth()) {
                                TextButton(onClick = { stickerPending = null }) { Text("取消") }
                                TextButton(onClick = {
                                    val data = stickerPending
                                    val name = stickerName.trim()
                                    if (data != null && name.isNotEmpty()) {
                                        client.uploadSticker(data.first, "sticker.png", data.second)
                                        stickerPending = null
                                        stickerOpen = false
                                        stickerReload += 1
                                    }
                                }) { Text("保存") }
                            }
                        }
                    }
                }
            }
            var personaText by remember { mutableStateOf("") }
            LaunchedEffect(personaOpen) { if (personaOpen) personaText = client.persona() }
            if (personaOpen) {
                androidx.compose.ui.window.Dialog(onDismissRequest = { personaOpen = false }) {
                    Surface(shape = RoundedCornerShape(16.dp), color = WhaleColors.current.bg) {
                        Column(Modifier.padding(14.dp).fillMaxWidth()) {
                            Text("大肥鱼的人设", fontSize = 14.sp)
                            Spacer(Modifier.height(6.dp))
                            Text("改完保存，新会话生效", fontSize = 11.sp, color = WhaleColors.current.muted)
                            Spacer(Modifier.height(8.dp))
                            androidx.compose.foundation.text.BasicTextField(
                                value = personaText,
                                onValueChange = { personaText = it },
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .heightIn(max = 320.dp)
                                    .background(WhaleColors.current.surface2, RoundedCornerShape(10.dp))
                                    .padding(10.dp),
                            )
                            Spacer(Modifier.height(10.dp))
                            Row(horizontalArrangement = Arrangement.End, modifier = Modifier.fillMaxWidth()) {
                                TextButton(onClick = { personaOpen = false }) { Text("取消") }
                                TextButton(onClick = {
                                    client.savePersona(personaText)
                                    personaOpen = false
                                }) { Text("保存") }
                            }
                        }
                    }
                }
            }
            val stickerList by produceState(emptyList<Pair<String, String>>(), stickerReload) {
                value = client.stickers()
            }
            if (stickerOpen) {
                androidx.compose.ui.window.Dialog(onDismissRequest = { stickerOpen = false }) {
                    Surface(shape = RoundedCornerShape(16.dp), color = WhaleColors.current.bg) {
                        Column(Modifier.padding(14.dp)) {
                            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                                Text("表情包", fontSize = 14.sp)
                                TextButton(onClick = { pickForSticker = true; imagePicker.launch("image/*") }) { Text("+ 上传", fontSize = 12.sp) }
                            }
                            Spacer(Modifier.height(8.dp))
                            if (stickerList.isEmpty()) {
                                Text("还没有表情包，去电脑上的设置里加", fontSize = 12.sp, color = WhaleColors.current.muted)
                            }
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                for ((name, id) in stickerList) {
                                    StickerThumb(
                                        client = client,
                                        mediaId = id,
                                        context = context,
                                        modifier = Modifier
                                            .size(52.dp)
                                            .clip(RoundedCornerShape(10.dp))
                                            .combinedClickable(
                                                onClick = {
                                                    stickerOpen = false
                                                    client.sendSticker(id, name)
                                                },
                                                onLongClick = {
                                                    client.removeSticker(id)
                                                    stickerReload += 1
                                                },
                                            ),
                                    )
                                }
                            }
                        }
                    }
                }
            }
            val interaction = remember { androidx.compose.foundation.interaction.MutableInteractionSource() }
            val focused by interaction.collectIsFocusedAsState()
            val focusColor by animateColorAsState(
                targetValue = if (focused) WhaleColors.current.accent else WhaleColors.current.surface2,
                animationSpec = tween(Motion.FAST, easing = Motion.EASE_STANDARD),
                label = "focus",
            )
            OutlinedTextField(
                value = input,
                onValueChange = { input = it },
                modifier = Modifier.weight(1f),
                maxLines = 4,
                interactionSource = interaction,
                colors = OutlinedTextFieldDefaults.colors(
                    focusedBorderColor = focusColor,
                    unfocusedBorderColor = WhaleColors.current.surface2,
                ),
                placeholder = { Text(if (chatId == "chat") "发消息…" else "和她说点什么…", fontSize = 13.sp) },
                shape = RoundedCornerShape(18.dp),
            )
            Spacer(Modifier.width(6.dp))
            Box(
                modifier = Modifier
                    .clip(RoundedCornerShape(8.dp))
                    .clickable { emojiOpen = !emojiOpen }
                    .padding(horizontal = 5.dp, vertical = 2.dp),
            ) {
                SmileIcon(size = 22.dp, color = WhaleColors.current.muted)
            }
            Icon(
                painter = painterResource(R.drawable.ic_plus),
                contentDescription = "更多",
                tint = WhaleColors.current.muted,
                modifier = Modifier
                    .clip(RoundedCornerShape(8.dp))
                    .clickable { attachOpen = !attachOpen }
                    .padding(5.dp)
                    .size(20.dp),
            )
            // 7. 发送按钮状态：由灰到亮时带一点弹
            val sendScale by animateFloatAsState(
                targetValue = if (input.isNotBlank()) 1f else 0.94f,
                animationSpec = tween(Motion.FAST, easing = Motion.EASE_SPRING_SOFT),
                label = "send-scale",
            )
            Surface(
                shape = CircleShape,
                color = if (input.isBlank()) WhaleColors.current.surface2 else WhaleColors.current.accent,
                modifier = Modifier
                    .size(42.dp)
                    // 飞入的起点：发送按钮在窗口里的中心
                    .onGloballyPositioned { sendButtonCenter = it.boundsInWindow().center }
                    .graphicsLayer {
                        scaleX = sendScale
                        scaleY = sendScale
                    }
                    .clip(CircleShape)
                    .clickable(enabled = input.isNotBlank()) {
                        val content = input
                        val from = sendButtonCenter
                        client.sendText(content)
                        input = ""
                        // 7.2 发送飞入：等这条消息真正落到列表里，再量位置放幽灵
                        if (!reduced && content.isNotBlank() && from != null) {
                            scope.launch {
                                val rows = kotlinx.coroutines.withTimeoutOrNull(1500) {
                                    client.messages.first { list ->
                                        list.any { it.sender == "mobile" && it.text() == content }
                                    }
                                } ?: return@launch
                                val target = rows.lastOrNull { it.sender == "mobile" && it.text() == content }
                                    ?: return@launch
                                awaitFrame()
                                val area = listRect ?: return@launch
                                val info = listState.layoutInfo.visibleItemsInfo
                                    .firstOrNull { it.key == target.id } ?: return@launch
                                flightGhost = FlightGhost(
                                    messageId = target.id,
                                    text = content,
                                    from = from,
                                    area = area,
                                    centerY = area.top + info.offset + info.size / 2f,
                                )
                                try {
                                    kotlinx.coroutines.delay(Motion.FLY.toLong())
                                } finally {
                                    flightGhost = null
                                }
                            }
                        }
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
            ThemeDialog(client, onClose = { showTheme = false })
        }

    }
    // 7.2 幽灵：从发送按钮飞到刚落地的那条消息上
    FlightGhostOverlay(flightGhost, reduced)
    }

}

/** 飞入动画的画面副本：跟真气泡同款，落点对齐。 */
@Composable
private fun FlightGhostOverlay(ghost: FlightGhost?, reduced: Boolean) {
    if (ghost == null || reduced) return
    val density = LocalDensity.current
    val progress = remember(ghost.messageId) { Animatable(0f) }
    LaunchedEffect(ghost.messageId) {
        progress.animateTo(1f, tween(durationMillis = Motion.FLY, easing = Motion.EASE_ENTER))
    }
    val p = progress.value
    // 幽灵自己是 wrap 的，量出来才知道往哪放
    var size by remember(ghost.messageId) { mutableStateOf(androidx.compose.ui.geometry.Size(0f, 0f)) }
    val avatarRail = with(density) { 48.dp.toPx() }
    val targetX = ghost.area.right - avatarRail - size.width / 2f
    val center = lerp(ghost.from, Offset(targetX, ghost.centerY), p)
    Box(
        Modifier
            .offset {
                IntOffset(
                    (center.x - size.width / 2f).roundToInt(),
                    (center.y - size.height / 2f).roundToInt(),
                )
            }
            .graphicsLayer {
                scaleX = 0.55f + 0.45f * p
                scaleY = 0.55f + 0.45f * p
                alpha = 0.25f + 0.75f * p
            }
            .onGloballyPositioned { size = androidx.compose.ui.geometry.Size(it.size.width.toFloat(), it.size.height.toFloat()) },
    ) {
        Surface(
            shape = RoundedCornerShape(Whale.bubbleState.value.dp),
            color = WhaleColors.current.mine,
        ) {
            Box(Modifier.widthIn(max = 260.dp).padding(horizontal = 12.dp, vertical = 8.dp)) {
                Text(ghost.text, color = Color.White, fontSize = 14.sp, lineHeight = 21.sp, maxLines = 4)
            }
        }
    }
}

@Composable
private fun ThemeDialog(client: WhaleClient, onClose: () -> Unit) {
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
                Spacer(Modifier.height(14.dp))
                DecoPicker(client)
                Spacer(Modifier.height(14.dp))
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


/** 读一张图的原字节（自定义装饰按原图上传，尺寸由模板约定）。 */
private fun readImage(context: android.content.Context, uri: android.net.Uri): Pair<ByteArray, String>? =
    try {
        val name = "custom.png"
        val bytes = context.contentResolver.openInputStream(uri)?.use { it.readBytes() }
        if (bytes == null || bytes.isEmpty()) null else bytes to name
    } catch (error: Exception) {
        null
    }

/** 发送前把图片压到最长边 1600px、JPEG 85%，省流量也省主机磁盘。 */
internal fun compressForSend(context: Context, uri: Uri): ByteArray? = try {
    val source = android.graphics.BitmapFactory.decodeStream(context.contentResolver.openInputStream(uri)) ?: return null
    val maxSide = 1600
    val scale = minOf(1f, maxSide.toFloat() / maxOf(source.width, source.height))
    val target = if (scale < 1f) {
        android.graphics.Bitmap.createScaledBitmap(
            source,
            (source.width * scale).toInt().coerceAtLeast(1),
            (source.height * scale).toInt().coerceAtLeast(1),
            true,
        )
    } else {
        source
    }
    val out = java.io.ByteArrayOutputStream()
    target.compress(android.graphics.Bitmap.CompressFormat.JPEG, 85, out)
    if (target !== source) target.recycle()
    source.recycle()
    out.toByteArray()
} catch (error: Exception) {
    null
}

@Composable
private fun DecoPicker(client: WhaleClient) {
    val catalog by client.decoCatalog.collectAsState()
    val decoState by client.deco.collectAsState()
    val context = LocalContext.current
    val reduced = remember { Motion.isReduced(context) }
    val scope = rememberCoroutineScope()
    var frame by remember { mutableStateOf(Whale.prefs.decoFrame) }
    var bubble by remember { mutableStateOf(Whale.prefs.decoBubble) }
    var background by remember { mutableStateOf(Whale.prefs.decoBackground) }
    var pendants by remember { mutableStateOf(Whale.prefs.decoPendants) }

    // 自定义装饰：选图 → 传主机 → 主机登记成 catalog 条目
    var uploadKind by remember { mutableStateOf("") }
    val customPicker = rememberLauncherForActivityResult(ActivityResultContracts.GetContent()) { uri ->
        if (uri != null && uploadKind.isNotEmpty()) {
            val kind = uploadKind
            scope.launch {
                val payload = withContext(Dispatchers.IO) { readImage(context, uri) }
                if (payload != null) {
                    client.uploadCustom(kind, payload.first, payload.second, "image/png")
                }
            }
        }
    }

    // 头像：读本地图 → 交给主机存
    val avatarPicker = rememberLauncherForActivityResult(ActivityResultContracts.GetContent()) { uri ->
        if (uri != null) {
            scope.launch {
                val bytes = withContext(Dispatchers.IO) { cropSquareJpeg(context, uri) }
                if (bytes != null && bytes.isNotEmpty()) {
                    client.setAvatar("self", bytes, "avatar.jpg", "image/jpeg")
                }
            }
        }
    }
    val aiAvatarPicker = rememberLauncherForActivityResult(ActivityResultContracts.GetContent()) { uri ->
        if (uri != null) {
            scope.launch {
                val bytes = withContext(Dispatchers.IO) { cropSquareJpeg(context, uri) }
                if (bytes != null && bytes.isNotEmpty()) {
                    client.setAvatar("dsh", bytes, "avatar.jpg", "image/jpeg")
                }
            }
        }
    }

    fun push() {
        Whale.prefs.decoFrame = frame
        Whale.prefs.decoBubble = bubble
        Whale.prefs.decoBackground = background
        Whale.prefs.decoPendants = pendants
        Whale.prefs.decoTouched = true
        client.sendDeco(
            com.whalechat.whalechat.ui.deco.DecoSelection(
                enable = Whale.prefs.decoEnable,
                frame = frame.ifEmpty { null },
                bubble = bubble.ifEmpty { null },
                pendants = pendants,
                background = background.ifEmpty { null },
            ),
        )
    }

    fun rows(key: String): List<kotlinx.serialization.json.JsonObject> {
        val arr = catalog?.get(key) as? kotlinx.serialization.json.JsonArray ?: return emptyList()
        return arr.mapNotNull { it as? kotlinx.serialization.json.JsonObject }
    }

    fun text(entry: kotlinx.serialization.json.JsonObject, key: String): String? =
        (entry[key] as? kotlinx.serialization.json.JsonPrimitive)?.contentOrNull

    fun previewUrl(entry: kotlinx.serialization.json.JsonObject): String? {
        val doc = entry["doc"] as? kotlinx.serialization.json.JsonObject ?: return null
        val layers = doc["layers"] as? kotlinx.serialization.json.JsonArray
        val first = layers?.firstOrNull() as? kotlinx.serialization.json.JsonObject
        val media = (first?.get("media") ?: doc["media"]) as? kotlinx.serialization.json.JsonObject
        val url = (media?.get("url") as? kotlinx.serialization.json.JsonPrimitive)?.contentOrNull ?: return null
        return client.decoUrl(url)
    }

    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Text("头像", fontSize = 13.sp)
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            AvatarPickerChip(
                label = "我",
                photoUrl = (Whale.prefs.deviceId?.let { decoState?.avatars?.get(it) })
                    ?.let { client.mediaUrl(it) },
                token = client.authHeader(),
                reduced = reduced,
                onPick = { avatarPicker.launch("image/*") },
                onReset = { client.resetAvatar("self") },
            )
            AvatarPickerChip(
                label = "大肥鱼",
                photoUrl = decoState?.avatars?.get("dsh")?.let { client.mediaUrl(it) },
                token = client.authHeader(),
                reduced = reduced,
                onPick = { aiAvatarPicker.launch("image/*") },
                onReset = { client.resetAvatar("dsh") },
            )
        }

        Text("聊天背景", fontSize = 13.sp)
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
          Text("当前：", fontSize = 11.sp, color = WhaleColors.current.muted)
          for (item in listOf("background" to "换一张")) {
            Surface(
              shape = RoundedCornerShape(999.dp),
              color = WhaleColors.current.surface2,
              modifier = Modifier.clickable { uploadKind = item.first; customPicker.launch("image/*") },
            ) {
              Text("+" + item.second, fontSize = 11.sp, modifier = Modifier.padding(horizontal = 10.dp, vertical = 5.dp))
            }
          }
        }
        if (catalog == null) {
            Text("还没拿到装扮目录，连上电脑后自动加载", fontSize = 11.sp, color = WhaleColors.current.muted)
        }

        if (rows("frames").isNotEmpty()) {
            Text("头像框", fontSize = 11.sp, color = WhaleColors.current.muted)
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                DecoChip("不戴", frame.isEmpty(), reduced) { frame = ""; push() }
                rows("frames").take(3).forEach { entry ->
                    val id = text(entry, "id") ?: return@forEach
                    DecoChip(text(entry, "name") ?: id, frame == id, reduced, previewUrl(entry),
                    onClick = { frame = id; push() },
                    onLongClick = if (id.startsWith("custom_")) ({ client.deleteCustomDeco(id) }) else null)
                }
            }
        }

        if (rows("bubbles").isNotEmpty()) {
            Text("气泡", fontSize = 11.sp, color = WhaleColors.current.muted)
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                DecoChip("默认", bubble.isEmpty(), reduced) { bubble = ""; push() }
                rows("bubbles").take(4).forEach { entry ->
                    val id = text(entry, "id") ?: return@forEach
                    DecoChip(text(entry, "name") ?: id, bubble == id, reduced,
                    onClick = { bubble = id; push() },
                    onLongClick = if (id.startsWith("custom_")) ({ client.deleteCustomDeco(id) }) else null)
                }
            }
        }

        if (rows("pendants").isNotEmpty()) {
            Text("挂件（最多 3 个）", fontSize = 11.sp, color = WhaleColors.current.muted)
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                rows("pendants").take(3).forEach { entry ->
                    val id = text(entry, "id") ?: return@forEach
                    DecoChip(text(entry, "name") ?: id, pendants.contains(id), reduced, previewUrl(entry)) {
                        pendants = if (pendants.contains(id)) pendants - id else (pendants + id).take(3)
                        push()
                    }
                }
            }
        }

        if (rows("backgrounds").isNotEmpty()) {
            Text("聊天背景", fontSize = 11.sp, color = WhaleColors.current.muted)
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                DecoChip("无", background.isEmpty(), reduced) { background = ""; push() }
                rows("backgrounds")
                    .filter { text(it, "id") != "bg_none" }
                    .take(3)
                    .forEach { entry ->
                        val id = text(entry, "id") ?: return@forEach
                        DecoChip(text(entry, "name") ?: id, background == id, reduced) { background = id; push() }
                    }
            }
        }

        Text("动效", fontSize = 11.sp, color = WhaleColors.current.muted)
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            listOf("auto" to "跟随系统", "full" to "全开", "reduced" to "减弱").forEach { pair ->
                val on = Whale.prefs.motionMode == pair.first
                Surface(
                    shape = RoundedCornerShape(10.dp),
                    color = if (on) WhaleColors.current.accent else WhaleColors.current.surface2,
                    modifier = Modifier
                        .clip(RoundedCornerShape(10.dp))
                        .clickable {
                            Whale.prefs.motionMode = pair.first
                            Motion.override = when (pair.first) {
                                "reduced" -> true
                                "full" -> false
                                else -> null
                            }
                        },
                ) {
                    Text(
                        pair.second,
                        fontSize = 11.sp,
                        color = if (on) Color.White else WhaleColors.current.text,
                        modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp),
                    )
                }
            }
        }
    }
}

@Composable
private fun AvatarPickerChip(
    label: String,
    photoUrl: String?,
    token: String?,
    reduced: Boolean,
    onPick: () -> Unit,
    onReset: () -> Unit,
) {
    Surface(
        shape = RoundedCornerShape(12.dp),
        color = WhaleColors.current.surface2,
        modifier = Modifier
            .clip(RoundedCornerShape(12.dp))
            .clickable { onPick() },
    ) {
        Column(
            horizontalAlignment = Alignment.CenterHorizontally,
            modifier = Modifier.padding(horizontal = 12.dp, vertical = 8.dp),
        ) {
            if (photoUrl != null) {
                com.whalechat.whalechat.ui.deco.AvatarPhoto(photoUrl, token, 34.dp)
            } else {
                Box(
                    Modifier
                        .size(34.dp)
                        .clip(RoundedCornerShape(11.dp))
                        .background(WhaleColors.current.panel),
                    contentAlignment = Alignment.Center,
                ) {
                    if (label == "大肥鱼") {
                        WhaleIcon(size = 18.dp, color = WhaleColors.current.text)
                    } else {
                        ChatIcon(size = 17.dp, color = WhaleColors.current.text)
                    }
                }
            }
            Spacer(Modifier.height(4.dp))
            Text(label, fontSize = 10.sp, color = WhaleColors.current.text)
            Text(
                if (photoUrl != null) "点按换一张 · 长按恢复" else "点按选图",
                fontSize = 8.sp,
                color = WhaleColors.current.muted,
                modifier = Modifier
                    .clickable(enabled = photoUrl != null) { onReset() },
            )
        }
    }
}

@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun DecoChip(
    label: String,
    selected: Boolean,
    reduced: Boolean,
    imageUrl: String? = null,
    onLongClick: (() -> Unit)? = null,
    onClick: () -> Unit,
) {
    Surface(
        shape = RoundedCornerShape(12.dp),
        color = if (selected) WhaleColors.current.accent else WhaleColors.current.surface2,
        modifier = Modifier
            .clip(RoundedCornerShape(12.dp))
            .combinedClickable(
                onClick = { onClick() },
                onLongClick = onLongClick,
            ),
    ) {
        Column(
            horizontalAlignment = Alignment.CenterHorizontally,
            modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp),
        ) {
            if (imageUrl != null) {
                com.whalechat.whalechat.ui.deco.DecoImage(
                    url = imageUrl,
                    modifier = Modifier.size(24.dp),
                    reduced = reduced,
                )
            }
            Text(
                label,
                fontSize = 10.sp,
                color = if (selected) Color.White else WhaleColors.current.text,
            )
        }
    }
}

private fun conversationTitle(conversations: List<ConversationInfo>, chatId: String): String =
    conversations.firstOrNull { it.id == chatId }?.title ?: "聊天"

private fun sendPicked(context: Context, client: WhaleClient, uri: Uri, kind: String) {
    val resolver = context.contentResolver
    val name = queryName(context, uri) ?: "file"
    val mime = resolver.getType(uri) ?: "application/octet-stream"
    try {
        if (kind == "video") {
            // 大视频先问一句：压缩还是原图
            val size = resolver.openInputStream(uri)?.use { it.available().toLong() } ?: 0L
            val megabytes = size / 1048576
            if (size > 12L * 1024 * 1024) {
                android.app.AlertDialog.Builder(context)
                    .setTitle("这个视频 " + megabytes + " MB")
                    .setMessage("发送前压缩吗？压缩后画面缩到 720p，体积小很多。")
                    .setPositiveButton("压缩发送") { _, _ ->
                        compressAndSend(context, client, uri, name, mime)
                    }
                    .setNegativeButton("原图发送") { _, _ ->
                        val bytes = resolver.openInputStream(uri)?.use { it.readBytes() } ?: return@setNegativeButton
                        client.sendVideo(bytes, name, mime, 0L)
                    }
                    .show()
                return
            }
            val bytes = resolver.openInputStream(uri)?.use { it.readBytes() } ?: return
            client.sendVideo(bytes, name, mime, 0L)
            return
        }
        val bytes = resolver.openInputStream(uri)?.use { it.readBytes() } ?: return
        when (kind) {
            "image" -> {
                // 先压再发：大图动辄 5~10MB，压到最长边 1600px 通常只剩 10%
                val compressed = compressForSend(context, uri)
                if (compressed != null && compressed.isNotEmpty()) {
                    client.sendImage(compressed, "photo.jpg", "image/jpeg")
                } else {
                    client.sendImage(bytes, name, mime)
                }
            }
            else -> client.sendFile(bytes, name, mime)
        }
    } catch (error: Exception) {
        Toast.makeText(context, "读取失败：" + (error.message ?: ""), Toast.LENGTH_LONG).show()
    }
}

/** 压缩后再发；压不动就退回原图。 */
private fun compressAndSend(context: Context, client: WhaleClient, uri: Uri, name: String, mime: String) {
    val toast = Toast.makeText(context, "正在压缩…", Toast.LENGTH_LONG).apply { show() }
    kotlinx.coroutines.MainScope().launch {
        val output = try {
            com.whalechat.whalechat.media.compressVideo(context, uri)
        } catch (error: Exception) {
            null
        }
        toast.cancel()
        if (output != null && output.exists()) {
            val bytes = output.readBytes()
            val newName = name.substringBeforeLast('.') + ".mp4"
            client.sendVideo(bytes, newName, "video/mp4", 0L)
            Toast.makeText(
                context,
                "已压缩：" + (bytes.size / 1048576) + " MB",
                Toast.LENGTH_SHORT,
            ).show()
            output.delete()
        } else {
            Toast.makeText(context, "压缩没成功，改发原图", Toast.LENGTH_SHORT).show()
            try {
                val bytes = context.contentResolver.openInputStream(uri)?.use { it.readBytes() }
                if (bytes != null) client.sendVideo(bytes, name, mime, 0L)
            } catch (_: Exception) {
            }
        }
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
private fun RowAvatar(
    doc: Decoration?,
    reduced: Boolean,
    mine: Boolean,
    ai: Boolean,
    photoUrl: String? = null,
    token: String? = null,
) {
    val frame = if (doc?.enabled == true) doc.frame else null
    // 头像按框的形状剪裁，并缩进框的内圈（规范 4.3）
    val core = com.whalechat.whalechat.ui.deco.avatarCoreSize(frame, 30f).dp
    val shape = com.whalechat.whalechat.ui.deco.avatarMaskShape(frame?.maskShape)
    FramedAvatar(
        frame = frame,
        size = 30.dp,
        reduced = reduced,
    ) {
        if (photoUrl != null) {
            com.whalechat.whalechat.ui.deco.AvatarPhoto(photoUrl, token, core, shape = shape)
        } else {
        Box(
            Modifier
                .size(core)
                .clip(shape)
                .background(if (ai) WhaleColors.current.ai else WhaleColors.current.surface2),
            contentAlignment = Alignment.Center,
        ) {
            if (ai) {
                WhaleIcon(size = core * 0.52f, color = Color.White)
            } else {
                ChatIcon(size = core * 0.5f, color = WhaleColors.current.text)
            }
        }
        }
        PendantOverlay(
            pendants = doc?.pendants ?: emptyList(),
            scope = "avatar",
            reduced = reduced,
            modifier = Modifier.fillMaxSize(),
        )
    }
}

@Composable
private fun MessageRow(
    context: Context,
    client: WhaleClient,
    message: ChatMessage,
    group: Boolean = false,
    doc: Decoration? = null,
    reduced: Boolean = false,
    animateEnter: Boolean = false,
    /** 飞入途中先把真实那条藏起来，避免幽灵和本体同时出现 */
    hidden: Boolean = false,
    /** 发送者设了自定义头像时的图片地址 */
    photoUrl: String? = null,
    /** 多选模式：整条变可点，点一下切勾选 */
    selecting: Boolean = false,
    selected: Boolean = false,
    /** 长按进多选并选中这条 */
    onStartSelect: (() -> Unit)? = null,
    onToggleSelect: (() -> Unit)? = null,
) {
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

    // 5. 新消息滑入：只在「第一次被组合」的那条上播一次
    val enter = remember { Animatable(if (animateEnter && !reduced) 0f else 1f) }
    LaunchedEffect(Unit) {
        if (enter.value < 1f) {
            enter.animateTo(1f, tween(durationMillis = Motion.ENTER, easing = Motion.EASE_ENTER))
        }
    }
    val density = LocalDensity.current
    val enterPx = with(density) { Motion.SLIDE_DP.dp.toPx() }

    val selectSource = remember { MutableInteractionSource() }
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(12.dp))
            .background(if (selected) WhaleColors.current.accent.copy(alpha = 0.14f) else Color.Transparent)
            .then(
                if (onStartSelect != null || onToggleSelect != null) {
                    Modifier.combinedClickable(
                        interactionSource = selectSource,
                        indication = null,
                        onClick = { if (selecting) onToggleSelect?.invoke() },
                        onLongClick = { if (!selecting) onStartSelect?.invoke() },
                    )
                } else {
                    Modifier
                },
            )
            .graphicsLayer {
                alpha = when {
                    hidden -> 0f
                    selecting && !selected -> 0.5f * enter.value
                    else -> enter.value
                }
                translationY = (1f - enter.value) * enterPx
            },
        horizontalArrangement = if (mine) Arrangement.End else Arrangement.Start,
        // 头像跟气泡顶端齐平，不要沉到下面那行时间上去
        verticalAlignment = Alignment.Top,
    ) {
        if (!mine) {
            // 群聊里气泡上面还有一行发送者名字要避让；平时比气泡再高一点点
            Box(Modifier.padding(top = if (group) 17.dp else 0.dp).offset(y = (-4).dp)) {
                RowAvatar(doc, reduced, false, message.sender == "dsh", photoUrl, client.authHeader())
            }
            Spacer(Modifier.width(6.dp))
        }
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
            Box {
                BubbleSurface(context, client, message, mine, doc, reduced)
                PendantOverlay(
                    pendants = doc?.pendants ?: emptyList(),
                    scope = "bubble",
                    reduced = reduced,
                    modifier = Modifier.matchParentSize(),
                )
            }
            Row(
                verticalAlignment = Alignment.CenterVertically,
                modifier = Modifier.padding(top = 2.dp, start = 4.dp, end = 4.dp),
            ) {
                Text(timeText(message.ts), fontSize = 9.sp, color = WhaleColors.current.muted)
                if (message.editedAt != null) {
                    Spacer(Modifier.width(4.dp))
                    Text("已编辑", fontSize = 9.sp, color = WhaleColors.current.muted)
                }
                if (mine) {
                    Spacer(Modifier.width(4.dp))
                    val statusColor =
                        if (message.status == "failed") WhaleColors.current.danger else WhaleColors.current.muted
                    if (message.status == "sent" || message.status == "delivered" || message.status == "read") {
                        MessageStatusGlyph(message.status, statusColor)
                    } else {
                        Text(statusGlyph(message.status), fontSize = 9.sp, color = statusColor)
                    }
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
        if (mine) {
            Spacer(Modifier.width(6.dp))
            Box(Modifier.offset(y = (-4).dp)) {
                RowAvatar(doc, reduced, true, false, photoUrl, client.authHeader())
            }
        }
    }
}

/** 气泡本体：有装扮走九宫格，没有就走原来的圆角 Surface。 */
/** 谁的账号设了头像就用谁的；"mobile" 是自己的旧消息，映射到本机设备。 */
private fun avatarUrlFor(state: DecoState?, message: ChatMessage, client: WhaleClient): String? {
    if (state == null) return null
    val key = message.senderId ?: message.sender
    val mediaId = state.avatars[key]
        ?: if (key == "mobile") client.prefs.deviceId?.let { state.avatars[it] } else null
    return mediaId?.let { client.mediaUrl(it) }
}

@Composable
private fun BubbleSurface(
    context: Context,
    client: WhaleClient,
    message: ChatMessage,
    mine: Boolean,
    doc: Decoration?,
    reduced: Boolean,
) {
    val theme = doc?.takeIf { it.enabled }?.bubble
    val side = if (mine) theme?.outgoing else theme?.incoming
    // 没有深色资源时底图没变，文字色也沿用浅色那套，避免白底白字
    val hasDark = !side?.bgUrlDarkWeb.isNullOrEmpty()
    val themed = if (side == null) null else parseColor(
        if (hasDark) (side.textDark ?: side.textLight ?: "#1B2430")
        else (side.textLight ?: "#1B2430"),
    )
    val ink = themed ?: (if (mine) Color.White else WhaleColors.current.text)
    val content: @Composable () -> Unit = {
        when (message.type) {
            "image" -> ImageBubble(context, client, message)
            // 老数据：mp3 / wav 曾被当成语音条发出去，按文件显示
            "voice" -> if (message.isVoiceNote()) VoiceBubble(context, client, message, mine, ink) else FileBubble(context, client, message, mine, ink)
            "video", "file" -> FileBubble(context, client, message, mine, ink)
            "sticker" -> StickerBubble(client, message, context)
            else -> {
                val scale = Whale.prefs.fontScale
                Text(
                    message.text(),
                    color = ink,
                    fontSize = (14f * scale).sp,
                    lineHeight = (21f * scale).sp,
                )
            }
        }
    }

    // 图片和表情包不套气泡（和桌面一致）：直接画内容
    if (message.type == "image" || message.type == "sticker") {
        content()
        return
    }

    // 有 skin 时：几何、圆角、内边距全部沿用默认气泡，只换颜色（和桌面一致）
    val skin = theme?.skin?.let { if (mine) it.outgoing else it.incoming }
    if (theme != null && skin != null) {
        Box {
            Surface(
                color = parseColor(skin.fill),
                border = BorderStroke(1.dp, parseColor(skin.border)),
                shape = RoundedCornerShape(Whale.bubbleState.value.dp),
                modifier = Modifier.widthIn(min = 44.dp, max = 262.dp),
            ) {
                Box(Modifier.padding(horizontal = 12.dp, vertical = 8.dp)) { content() }
            }
            val left = theme.skin.ornamentLeft
            val right = theme.skin.ornamentRight
            if (left != null && right != null) {
                com.whalechat.whalechat.ui.deco.DecoImage(
                    url = left,
                    modifier = Modifier.align(Alignment.TopStart).offset(x = 10.dp, y = (-13).dp)
                        .size(width = 26.dp, height = 17.dp),
                )
                com.whalechat.whalechat.ui.deco.DecoImage(
                    url = right,
                    modifier = Modifier.align(Alignment.TopEnd).offset(x = (-10).dp, y = (-13).dp)
                        .size(width = 26.dp, height = 17.dp),
                )
            }
        }
        return
    }


    if (theme == null || side == null) {
        Surface(
            color = when {
                mine -> WhaleColors.current.mine
                message.sender == "dsh" -> WhaleColors.current.ai
                else -> WhaleColors.current.other
            },
            shape = RoundedCornerShape(Whale.bubbleState.value.dp),
        ) {
            Box(Modifier.widthIn(min = 44.dp).padding(horizontal = 12.dp, vertical = 8.dp)) { content() }
        }
        return
    }

    val bitmap by produceState<ImageBitmap?>(null, side.bgUrlWeb) {
        value = loadDecoBitmap(context, side.bgUrlWeb)
    }
    val density = LocalDensity.current
    val borderPx = with(density) { side.borderWidthDp.dp.toPx() }
    val painter = bitmap?.let { bmp ->
        remember(bmp, side.slice, borderPx) { NineSlicePainter(bmp, side.slice, borderPx) }
    }
    val pad = { value: Float -> (value - side.borderWidthDp).coerceAtLeast(0f).dp }
    // 短消息的气泡至少和头像框一样宽
    val minBubble = (30f * (doc?.frame?.outerRatio ?: 1.47f)).dp

    Box(
        Modifier
            .drawBehind {
                val p = painter
                if (p != null) {
                    with(p) { draw(size) }
                }
            }
            .padding(
                start = pad(side.padLeft),
                end = pad(side.padRight),
                top = pad(side.padTop),
                bottom = pad(side.padBottom),
            ),
    ) {
        // 动图流光：铺在气泡内部、文字下面
        val anim = theme.animated
        if (anim != null && !reduced) {
            com.whalechat.whalechat.ui.deco.DecoImage(
                url = anim.url,
                modifier = Modifier.matchParentSize().graphicsLayer { alpha = anim.opacity },
                reduced = false,
            )
        }
        androidx.compose.runtime.CompositionLocalProvider(
            LocalContentColor provides ink,
        ) {
            Box(Modifier.widthIn(min = minBubble, max = 260.dp)) {
                content()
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
                SparkIcon(size = 12.dp, color = WhaleColors.current.muted)
                Spacer(Modifier.width(5.dp))
                Text("思考过程", fontSize = 11.sp, color = WhaleColors.current.muted)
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
    // 有缩略图就先显示缩略图：几 MB 的大图不至于每条都整张拉
    val thumbId = (message.payload["thumbMediaId"] as? kotlinx.serialization.json.JsonPrimitive)?.contentOrNull
    val displayId = if (thumbId.isNullOrEmpty()) mediaId else thumbId
    AsyncImage(
        model = ImageRequest.Builder(context)
            .data(client.mediaUrl(displayId))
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
private fun FileBubble(
    context: Context,
    client: WhaleClient,
    message: ChatMessage,
    mine: Boolean,
    tint: Color? = null,
) {
    val titleColor = tint ?: if (mine) Color.White else WhaleColors.current.text
    val subColor = (tint ?: if (mine) Color.White else WhaleColors.current.muted).copy(alpha = 0.78f)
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
        if (message.type == "video") {
            VideoIcon(size = 24.dp, color = WhaleColors.current.text)
        } else {
            FileIcon(size = 24.dp, color = WhaleColors.current.text)
        }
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
private fun VoiceBubble(
    context: Context,
    client: WhaleClient,
    message: ChatMessage,
    mine: Boolean,
    tint: Color? = null,
) {
    val voiceColor = tint ?: if (mine) Color.White else WhaleColors.current.text
    val scope = rememberCoroutineScope()
    var player by remember { mutableStateOf<MediaPlayer?>(null) }
    var playing by remember { mutableStateOf(false) }
    var progress by remember { mutableStateOf(0f) }
    // 播放中每 100ms 刷一次进度，播完归零
    LaunchedEffect(playing, player) {
        while (playing && player != null) {
            val current = player?.currentPosition ?: 0
            val total = player?.duration ?: 0
            progress = if (total > 0) (current.toFloat() / total).coerceIn(0f, 1f) else 0f
            kotlinx.coroutines.delay(100)
        }
        if (!playing) progress = 0f
    }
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
        // 进度条：底 + 填充
        Box(
            modifier = Modifier
                .width(56.dp)
                .height(4.dp)
                .clip(RoundedCornerShape(2.dp))
                .background(voiceColor.copy(alpha = 0.25f)),
        ) {
            Box(
                modifier = Modifier
                    .fillMaxHeight()
                    .fillMaxWidth(progress)
                    .background(voiceColor),
            )
        }
        Spacer(Modifier.width(8.dp))
        Text(
            if (playing || progress > 0f) {
                val played = (message.durationMs() * progress / 1000f).toInt()
                played.toString() + "\""
            } else {
                (message.durationMs() / 1000).toString() + "\""
            },
            color = voiceColor,
            fontSize = 13.sp,
        )
    }
}

/**
 * 居中裁成正方形并缩到 256，输出 JPEG 字节。
 * 先裁再传：头像永远是被框适配的方图，也不会把几 MB 的原图塞给主机。
 */
private fun cropSquareJpeg(context: Context, uri: Uri): ByteArray? {
    return runCatching {
        val bounds = android.graphics.BitmapFactory.Options().apply { inJustDecodeBounds = true }
        context.contentResolver.openInputStream(uri)?.use {
            android.graphics.BitmapFactory.decodeStream(it, null, bounds)
        }
        val longest = maxOf(bounds.outWidth, bounds.outHeight).coerceAtLeast(1)
        var sample = 1
        while (longest / sample > 1024) sample *= 2
        val opts = android.graphics.BitmapFactory.Options().apply { inSampleSize = sample }
        val raw = context.contentResolver.openInputStream(uri)?.use {
            android.graphics.BitmapFactory.decodeStream(it, null, opts)
        } ?: return null
        val side = minOf(raw.width, raw.height).coerceAtLeast(1)
        val square = android.graphics.Bitmap.createBitmap(
            raw,
            (raw.width - side) / 2,
            (raw.height - side) / 2,
            side,
            side,
        )
        val scaled = android.graphics.Bitmap.createScaledBitmap(square, 256, 256, true)
        val out = java.io.ByteArrayOutputStream()
        scaled.compress(android.graphics.Bitmap.CompressFormat.JPEG, 90, out)
        if (square !== raw) raw.recycle()
        if (scaled !== square && scaled !== raw) square.recycle()
        scaled.recycle()
        out.toByteArray()
    }.getOrNull()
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

/** 只有文字类状态还用字符；已发送/已送达/已读走 WhaleGlyphs 里的手绘图标。 */
private fun statusGlyph(status: String): String = when (status) {
    "sending" -> "···"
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