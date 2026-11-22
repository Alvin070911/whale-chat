package com.whalechat.whalechat.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.foundation.Image
import androidx.compose.runtime.remember
import androidx.compose.ui.graphics.asImageBitmap
import com.google.zxing.BarcodeFormat
import com.google.zxing.qrcode.QRCodeWriter
import com.whalechat.whalechat.R
import com.whalechat.whalechat.net.WhaleClient
import com.whalechat.whalechat.protocol.ConversationInfo

/** 首页：底部四个 Tab —— 聊天 / 联系人 / 动态 / 我的。 */
@Composable
fun HomeScreen(client: WhaleClient, onUnpaired: () -> Unit) {
    var tab by remember { mutableStateOf(0) }
    // 深链 whale://shot/space|contacts|mine|chat 直接切到对应 tab
    val shot by Whale.shotPage.collectAsState()
    var openChatId by remember { mutableStateOf<String?>(null) }
    var page by remember { mutableStateOf<String?>(null) }
    var detailId by remember { mutableStateOf<String?>(null) }
    androidx.compose.runtime.LaunchedEffect(shot) {
        val target = when (shot) {
            "chat" -> 0
            "contacts" -> 1
            "space" -> 2
            "mine" -> 3
            else -> null
        }
        if (target != null) {
            tab = target
            Whale.shotPage.value = null
        } else if (shot == "album" || shot == "guestbook" || shot == "notify") {
            // 截图辅助：直接落进空间里的二级页
            tab = 2
            page = shot
            Whale.shotPage.value = null
        }
    }

    val chat = openChatId
    androidx.activity.compose.BackHandler(enabled = chat != null || page != null || detailId != null) {
        when {
            detailId != null -> detailId = null
            page != null -> page = null
            else -> openChatId = null
        }
    }
    if (chat != null) {
        ChatScreen(client = client, onUnpaired = onUnpaired, initialChatId = chat, onBack = { openChatId = null })
        return
    }

    Box(Modifier.fillMaxSize()) {
        Column(Modifier.fillMaxSize().statusBarsPadding()) {
            Box(Modifier.weight(1f)) {
                when (tab) {
                    0 -> ChatListTab(client) { openChatId = it }
                    1 -> ContactsTab(client) { openChatId = it }
                    2 -> MomentsTab(client, onOpenPage = { page = it }, onOpenDetail = { detailId = it })
                    else -> ProfileTab(client, onUnpaired = onUnpaired, onOpenPage = { page = it })
                }
            }
            BottomBar(tab) { tab = it }
        }
        page?.let { kind ->
            Box(Modifier.fillMaxSize().background(WhaleColors.current.bg).statusBarsPadding()) {
                SpacePage(kind = kind, client = client, onClose = { page = null })
            }
        }
        detailId?.let { id ->
            Box(Modifier.fillMaxSize().background(WhaleColors.current.bg).statusBarsPadding()) {
                SpaceMomentDetail(client = client, momentId = id, onClose = { detailId = null })
            }
        }
    }
}

@Composable
private fun BottomBar(current: Int, onSelect: (Int) -> Unit) {
    val colors = WhaleColors.current
    val items = listOf(
        R.drawable.ic_chat to "聊天",
        R.drawable.ic_contacts to "联系人",
        R.drawable.ic_globe to "动态",
        R.drawable.ic_user to "我的",
    )
    androidx.compose.foundation.layout.BoxWithConstraints(
        Modifier
            .fillMaxWidth()
            .background(colors.panel)
            .navigationBarsPadding()
            .height(56.dp),
    ) {
    val slot = maxWidth / items.size
    val indicatorX by androidx.compose.animation.core.animateDpAsState(
        targetValue = slot * current,
        animationSpec = androidx.compose.animation.core.spring(
            dampingRatio = 1f,
            stiffness = androidx.compose.animation.core.Spring.StiffnessMediumLow,
        ),
        label = "tabIndicator",
    )
    // 临界阻尼滑动的下划线
    Box(
        Modifier
            .offset(x = indicatorX)
            .width(slot)
            .align(Alignment.BottomStart),
        contentAlignment = Alignment.BottomCenter,
    ) {
        Box(
            Modifier
                .padding(bottom = 6.dp)
                .width(20.dp)
                .height(3.dp)
                .clip(RoundedCornerShape(2.dp))
                .background(colors.accent),
        )
    }
    Row(Modifier.fillMaxSize(), verticalAlignment = Alignment.CenterVertically) {
        items.forEachIndexed { index, (icon, label) ->
            val on = current == index
            Column(
                Modifier.weight(1f).clickable { onSelect(index) },
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.Center,
            ) {
                Icon(
                    painter = androidx.compose.ui.res.painterResource(icon),
                    contentDescription = label,
                    tint = if (on) colors.accent else colors.muted,
                    modifier = Modifier.size(21.dp),
                )
                Text(
                    label,
                    fontSize = 10.5.sp,
                    color = if (on) colors.accent else colors.muted,
                    fontWeight = if (on) FontWeight.SemiBold else FontWeight.Normal,
                )
            }
        }
    }
    }
}

/**
 * 会话头像：设了就用照片，没设还是原来的图标。
 * AI 会话 → 大肥鱼，单聊 → 对端设备，群 → 群图标。
 */
@Composable
private fun ConversationAvatar(
    client: WhaleClient,
    kind: String,
    deco: com.whalechat.whalechat.ui.deco.DecoState?,
    size: androidx.compose.ui.unit.Dp,
    radius: androidx.compose.ui.unit.Dp,
) {
    val colors = WhaleColors.current
    val owner = com.whalechat.whalechat.ui.deco.conversationAvatarOwner(kind, deco?.peer?.userId)
    val mediaId = owner?.let { deco?.avatars?.get(it) }
    if (mediaId != null) {
        com.whalechat.whalechat.ui.deco.AvatarPhoto(
            url = client.mediaUrl(mediaId),
            token = client.authHeader(),
            size = size,
            shape = RoundedCornerShape(radius),
        )
        return
    }
    Box(
        Modifier.size(size).clip(RoundedCornerShape(radius))
            .background(if (kind == "ai") colors.ai else colors.surface2),
        contentAlignment = Alignment.Center,
    ) {
        Icon(
            painter = androidx.compose.ui.res.painterResource(
                when (kind) {
                    "ai" -> R.drawable.ic_whale
                    "group" -> R.drawable.ic_contacts
                    else -> R.drawable.ic_chat
                },
            ),
            contentDescription = null,
            tint = if (kind == "chat") colors.muted else colors.accent,
            modifier = Modifier.size(size / 2.3f),
        )
    }
}

@OptIn(androidx.compose.foundation.ExperimentalFoundationApi::class)
@Composable
private fun ChatListTab(client: WhaleClient, onOpen: (String) -> Unit) {
    val colors = WhaleColors.current
    val conversations by client.conversations.collectAsState()
    val messages by client.messages.collectAsState()
    val deco by client.deco.collectAsState()
    val prefs = remember { Whale.prefs }
    var pinned by remember { mutableStateOf(prefs.pinnedIds) }
    var menuFor by remember { mutableStateOf<String?>(null) }
    val ordered = conversations.sortedWith(
        compareByDescending<com.whalechat.whalechat.protocol.ConversationInfo> { pinned.contains(it.id) },
    )

    Column(Modifier.fillMaxSize().background(colors.bg)) {
        Row(
            Modifier.fillMaxWidth().padding(horizontal = 14.dp, vertical = 12.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text("鲸聊", fontSize = 20.sp, fontWeight = FontWeight.Bold, color = colors.text, modifier = Modifier.weight(1f))
            var newGroupOpen by remember { mutableStateOf(false) }
            var newGroupName by remember { mutableStateOf("") }
            var newGroupIsAi by remember { mutableStateOf(false) }
            Text(
                "+",
                fontSize = 24.sp,
                color = colors.muted,
                modifier = Modifier
                    .clip(RoundedCornerShape(8.dp))
                    .clickable { newGroupName = ""; newGroupOpen = true }
                    .padding(horizontal = 6.dp, vertical = 2.dp),
            )
            if (newGroupOpen) {
                androidx.compose.ui.window.Dialog(onDismissRequest = { newGroupOpen = false }) {
                    androidx.compose.material3.Surface(
                        shape = RoundedCornerShape(16.dp),
                        color = colors.bg,
                    ) {
                        Column(Modifier.padding(16.dp).fillMaxWidth()) {
                            Text(if (newGroupIsAi) "新建 AI 会话" else "新建群聊", fontSize = 15.sp, color = colors.text)
                            Spacer(Modifier.height(8.dp))
                            Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                                Text(
                                    if (!newGroupIsAi) "● 群聊" else "○ 群聊",
                                    fontSize = 12.sp,
                                    color = if (!newGroupIsAi) colors.accent else colors.muted,
                                    modifier = Modifier.clickable { newGroupIsAi = false },
                                )
                                Text(
                                    if (newGroupIsAi) "● AI 会话" else "○ AI 会话",
                                    fontSize = 12.sp,
                                    color = if (newGroupIsAi) colors.accent else colors.muted,
                                    modifier = Modifier.clickable { newGroupIsAi = true },
                                )
                            }
                            Spacer(Modifier.height(10.dp))
                            OutlinedTextField(
                                value = newGroupName,
                                onValueChange = { newGroupName = it },
                                singleLine = true,
                                label = { Text(if (newGroupIsAi) "名字" else "群名") },
                                modifier = Modifier.fillMaxWidth(),
                            )
                            Spacer(Modifier.height(12.dp))
                            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End) {
                                Text(
                                    "取消",
                                    fontSize = 13.sp,
                                    color = colors.muted,
                                    modifier = Modifier
                                        .clickable { newGroupOpen = false }
                                        .padding(horizontal = 12.dp, vertical = 8.dp),
                                )
                                Text(
                                    "创建",
                                    fontSize = 13.sp,
                                    color = colors.accent,
                                    modifier = Modifier
                                        .clickable {
                                            client.createConversation(
                                                newGroupName.trim().ifEmpty { if (newGroupIsAi) "AI 会话" else "群聊" },
                                                if (newGroupIsAi) "ai" else "group",
                                            )
                                            newGroupOpen = false
                                        }
                                        .padding(horizontal = 12.dp, vertical = 8.dp),
                                )
                            }
                        }
                    }
                }
            }
        }
        LazyColumn(Modifier.weight(1f)) {
            items(ordered) { conversation ->
                val last = messages.lastOrNull { it.chatId == conversation.id }
                Box {
                androidx.compose.material3.DropdownMenu(
                    expanded = menuFor == conversation.id,
                    onDismissRequest = { menuFor = null },
                ) {
                    androidx.compose.material3.DropdownMenuItem(
                        text = { Text(if (pinned.contains(conversation.id)) "取消置顶" else "置顶") },
                        onClick = {
                            val next = if (pinned.contains(conversation.id)) pinned - conversation.id else pinned + conversation.id
                            pinned = next
                            prefs.pinnedIds = next
                            menuFor = null
                        },
                    )
                    if (conversation.id != "chat") {
                        androidx.compose.material3.DropdownMenuItem(
                            text = { Text("删除会话", color = colors.danger) },
                            onClick = {
                                client.deleteConversation(conversation.id)
                                menuFor = null
                            },
                        )
                    }
                }
                Row(
                    Modifier
                        .fillMaxWidth()
                        .combinedClickable(
                            onClick = { onOpen(conversation.id) },
                            onLongClick = { menuFor = conversation.id },
                        )
                        .padding(horizontal = 14.dp, vertical = 10.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    ConversationAvatar(client, conversation.kind, deco, 44.dp, 14.dp)
                    Spacer(Modifier.width(12.dp))
                    Column(Modifier.weight(1f)) {
                        Text(
                            conversation.title + (if (conversation.kind == "ai") "[AI]" else ""),
                            fontSize = 14.sp,
                            fontWeight = FontWeight.SemiBold,
                            color = colors.text,
                        )
                        Text(
                            previewOf(last?.type, last?.text() ?: ""),
                            fontSize = 12.sp,
                            color = colors.muted,
                            maxLines = 1,
                        )
                    }
                    Text(
                        if (last == null) "" else clockOf(last.ts),
                        fontSize = 11.sp,
                        color = colors.muted,
                    )
                }
                }
            }
        }
    }
}

@OptIn(androidx.compose.foundation.ExperimentalFoundationApi::class)
@Composable
private fun ContactsTab(client: WhaleClient, onOpen: (String) -> Unit) {
    val colors = WhaleColors.current
    val conversations by client.conversations.collectAsState()
    val deco by client.deco.collectAsState()
    var query by remember { mutableStateOf("") }
    val filtered = conversations.filter { query.isBlank() || it.title.contains(query, ignoreCase = true) }
    val grouped = filtered.groupBy { firstLetter(it.title) }.toSortedMap()

    Column(Modifier.fillMaxSize().background(colors.bg)) {
        Row(Modifier.fillMaxWidth().padding(14.dp), verticalAlignment = Alignment.CenterVertically) {
            Text("通讯录", fontSize = 20.sp, fontWeight = FontWeight.Bold, color = colors.text, modifier = Modifier.weight(1f))
            Text("+", fontSize = 24.sp, color = colors.muted)
        }
        OutlinedTextField(
            value = query,
            onValueChange = { query = it },
            placeholder = { Text("搜索", fontSize = 12.5.sp) },
            modifier = Modifier.fillMaxWidth().padding(horizontal = 14.dp),
        )
        Spacer(Modifier.height(6.dp))
        Box(Modifier.weight(1f)) {
        LazyColumn(Modifier.fillMaxSize()) {
            grouped.forEach { (letter, list) ->
                item {
                    Text(
                        letter,
                        fontSize = 11.sp,
                        color = colors.muted,
                        modifier = Modifier.fillMaxWidth().background(colors.surface2).padding(horizontal = 14.dp, vertical = 4.dp),
                    )
                }
                items(list) { conversation ->
                    var menuOpen by remember { mutableStateOf(false) }
                    Box {
                    Row(
                        Modifier
                            .fillMaxWidth()
                            .combinedClickable(
                                onClick = { onOpen(conversation.id) },
                                onLongClick = { menuOpen = true },
                            )
                            .padding(horizontal = 14.dp, vertical = 10.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        ConversationAvatar(client, conversation.kind, deco, 38.dp, 12.dp)
                        Spacer(Modifier.width(12.dp))
                        Text(
                            conversation.title + (if (conversation.kind == "ai") "[AI]" else ""),
                            fontSize = 14.sp,
                            color = colors.text,
                        )
                    }
                    androidx.compose.material3.DropdownMenu(expanded = menuOpen, onDismissRequest = { menuOpen = false }) {
                        androidx.compose.material3.DropdownMenuItem(
                            text = { Text("发消息", fontSize = 13.sp) },
                            onClick = {
                                menuOpen = false
                                onOpen(conversation.id)
                            },
                        )
                        androidx.compose.material3.DropdownMenuItem(
                            text = { Text("查看资料", fontSize = 13.sp) },
                            onClick = {
                                menuOpen = false
                                onOpen(conversation.id)
                            },
                        )
                    }
                    }
                }
            }
            if (grouped.isEmpty()) {
                item { Text("没有匹配的联系人", fontSize = 12.5.sp, color = colors.muted, modifier = Modifier.padding(20.dp)) }
            }
        }
        Column(
            Modifier.align(Alignment.CenterEnd).padding(end = 4.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            grouped.forEach { (letter, _) ->
                Text(
                    letter,
                    fontSize = 10.sp,
                    color = colors.muted,
                    modifier = Modifier.padding(vertical = 1.dp),
                )
            }
        }
        }
    }
}

@Composable
private fun MomentsTab(client: WhaleClient, onOpenPage: (String) -> Unit, onOpenDetail: (String) -> Unit) {
    val colors = WhaleColors.current
    Column(Modifier.fillMaxSize().background(colors.bg)) {
        Row(Modifier.fillMaxWidth().padding(14.dp), verticalAlignment = Alignment.CenterVertically) {
            Text("动态", fontSize = 20.sp, fontWeight = FontWeight.Bold, color = colors.text, modifier = Modifier.weight(1f))
        }
        SpaceFeed(client = client, onOpenPage = onOpenPage, onOpenDetail = onOpenDetail, modifier = Modifier.weight(1f))
    }
}

@Composable
private fun ProfileTab(client: WhaleClient, onUnpaired: () -> Unit, onOpenPage: (String) -> Unit) {
    val colors = WhaleColors.current
    val prefs = client.prefs
    val deco by client.deco.collectAsState()
    val myAvatar = prefs.deviceId?.let { deco?.avatars?.get(it) }?.let { client.mediaUrl(it) }
    var nickname by remember { mutableStateOf(prefs.nickname) }
    var signature by remember { mutableStateOf(prefs.signature) }
    val whaleId = remember { prefs.whaleId }

    LazyColumn(Modifier.fillMaxSize().background(colors.bg)) {
        item {
            Row(Modifier.fillMaxWidth().padding(18.dp), verticalAlignment = Alignment.CenterVertically) {
                if (myAvatar != null) {
                    com.whalechat.whalechat.ui.deco.AvatarPhoto(
                        url = myAvatar,
                        token = client.authHeader(),
                        size = 58.dp,
                        shape = CircleShape,
                    )
                } else {
                    Box(
                        Modifier.size(58.dp).clip(CircleShape).background(colors.accent),
                        contentAlignment = Alignment.Center,
                    ) { Text(nickname.take(1).ifBlank { "我" }, color = Color.White, fontSize = 22.sp) }
                }
                Spacer(Modifier.width(14.dp))
                Column(Modifier.weight(1f)) {
                    Text(if (nickname.isBlank()) "我" else nickname, fontSize = 17.sp, fontWeight = FontWeight.SemiBold, color = colors.text)
                    Text("鲸聊号：" + whaleId, fontSize = 12.sp, color = colors.muted)
                    Text(if (signature.isBlank()) "还没有签名" else signature, fontSize = 12.sp, color = colors.muted)
                }
                val qr = remember(whaleId) {
                    runCatching {
                        val matrix = QRCodeWriter().encode("whale://me/" + whaleId, BarcodeFormat.QR_CODE, 220, 220)
                        val bitmap = android.graphics.Bitmap.createBitmap(matrix.width, matrix.height, android.graphics.Bitmap.Config.ARGB_8888)
                        for (x in 0 until matrix.width) {
                            for (y in 0 until matrix.height) {
                                bitmap.setPixel(x, y, if (matrix.get(x, y)) android.graphics.Color.BLACK else android.graphics.Color.WHITE)
                            }
                        }
                        bitmap
                    }.getOrNull()
                }
                if (qr != null) {
                    Image(
                        bitmap = qr.asImageBitmap(),
                        contentDescription = "我的二维码",
                        modifier = Modifier.size(56.dp).clip(RoundedCornerShape(8.dp)),
                    )
                }
            }
        }
        item {
            OutlinedTextField(
                value = nickname,
                onValueChange = { nickname = it; prefs.nickname = it },
                placeholder = { Text("昵称", fontSize = 12.5.sp) },
                modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp),
            )
            Spacer(Modifier.height(8.dp))
            OutlinedTextField(
                value = signature,
                onValueChange = { signature = it; prefs.signature = it },
                placeholder = { Text("个性签名", fontSize = 12.5.sp) },
                modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp),
            )
        }
        item { Spacer(Modifier.height(12.dp)) }
        item {
            // 三个入口合并成一个设置页
            EntryRow("设置") { onOpenPage("settings") }
            EntryRow("帮助与反馈") { onOpenPage("help") }
        }
        item { Spacer(Modifier.height(20.dp)) }
    }
}

@Composable
private fun EntryRow(label: String, onClick: () -> Unit) {
    val colors = WhaleColors.current
    Row(
        Modifier.fillMaxWidth().background(colors.surface).clickable { onClick() }.padding(horizontal = 18.dp, vertical = 14.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(label, fontSize = 14.sp, color = colors.text, modifier = Modifier.weight(1f))
        Text("›", fontSize = 16.sp, color = colors.muted)
    }
    Spacer(Modifier.height(1.dp))
}

private fun firstLetter(title: String): String {
    val ch = title.trim().firstOrNull() ?: return "#"
    return when {
        ch in 'a'..'z' -> ch.uppercase()
        ch in 'A'..'Z' -> ch.toString()
        else -> "#"
    }
}

private fun previewOf(type: String?, text: String): String = when (type) {
    "text" -> text
    "image" -> "[图片]"
    "video" -> "[视频]"
    "voice" -> "[语音]"
    "file" -> "[文件]"
    else -> "…"
}

private fun clockOf(ts: Long): String {
    val date = java.util.Date(ts)
    val fmt = java.text.SimpleDateFormat("HH:mm", java.util.Locale.getDefault())
    val today = java.util.Calendar.getInstance()
    val then = java.util.Calendar.getInstance().apply { time = date }
    return when {
        today.get(java.util.Calendar.YEAR) == then.get(java.util.Calendar.YEAR) &&
            today.get(java.util.Calendar.DAY_OF_YEAR) == then.get(java.util.Calendar.DAY_OF_YEAR) -> fmt.format(date)
        else -> (then.get(java.util.Calendar.MONTH) + 1).toString() + "/" + then.get(java.util.Calendar.DAY_OF_MONTH)
    }
}