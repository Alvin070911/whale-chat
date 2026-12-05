package com.whalechat.whalechat.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.Icon
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import com.whalechat.whalechat.R
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.rememberCoroutineScope
import android.net.Uri
import androidx.compose.ui.platform.LocalContext
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.nestedscroll.nestedScroll
import kotlinx.coroutines.launch

import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import coil.compose.AsyncImage
import coil.request.ImageRequest
import com.whalechat.whalechat.net.WhaleClient
import com.whalechat.whalechat.protocol.Wire
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.contentOrNull

private data class FeedItem(
    val kind: String,
    val id: String,
    val author: String,
    val text: String,
    val images: List<String>,
    val at: Long,
    val likes: List<String>,
    val comments: List<Triple<String, String, String>>,
    /** 留言回复的是哪条（可选） */
    val replyTo: String? = null,
)

private fun parseItems(payload: JsonObject?): Triple<List<FeedItem>, List<String>, List<FeedItem>> {
    if (payload == null) return Triple(emptyList(), emptyList(), emptyList())
    val moments = mutableListOf<FeedItem>()
    val photos = mutableListOf<String>()
    val notes = mutableListOf<FeedItem>()
    (payload["moments"] as? kotlinx.serialization.json.JsonArray)?.forEach { element ->
        val obj = element.jsonObject
        val images = (obj["images"] as? kotlinx.serialization.json.JsonArray)
            ?.mapNotNull { it.jsonPrimitive.contentOrNull } ?: emptyList()
        val comments = (obj["comments"] as? kotlinx.serialization.json.JsonArray)?.map {
            val c = it.jsonObject
            Triple(
                c["id"]?.jsonPrimitive?.contentOrNull ?: "",
                c["author"]?.jsonPrimitive?.contentOrNull ?: "pc",
                c["text"]?.jsonPrimitive?.contentOrNull ?: "",
            )
        } ?: emptyList()
        val likes = (obj["likes"] as? kotlinx.serialization.json.JsonArray)
            ?.mapNotNull { it.jsonPrimitive.contentOrNull } ?: emptyList()
        moments += FeedItem(
            kind = "moment",
            id = obj["id"]?.jsonPrimitive?.contentOrNull ?: "",
            author = obj["author"]?.jsonPrimitive?.contentOrNull ?: "pc",
            text = obj["text"]?.jsonPrimitive?.contentOrNull ?: "",
            images = images,
            at = obj["createdAt"]?.jsonPrimitive?.contentOrNull?.toLongOrNull() ?: 0L,
            likes = likes,
            comments = comments,
        )
    }
    (payload["photos"] as? kotlinx.serialization.json.JsonArray)?.forEach {
        val obj = it.jsonObject
        photos += obj["mediaId"]?.jsonPrimitive?.contentOrNull ?: ""
    }
    (payload["notes"] as? kotlinx.serialization.json.JsonArray)?.forEach {
        val obj = it.jsonObject
        notes += FeedItem(
            kind = "note",
            id = obj["id"]?.jsonPrimitive?.contentOrNull ?: "",
            author = obj["author"]?.jsonPrimitive?.contentOrNull ?: "pc",
            text = obj["text"]?.jsonPrimitive?.contentOrNull ?: "",
            images = emptyList(),
            at = obj["createdAt"]?.jsonPrimitive?.contentOrNull?.toLongOrNull() ?: 0L,
            likes = emptyList(),
            comments = emptyList(),
            replyTo = obj["replyTo"]?.jsonPrimitive?.contentOrNull,
        )
    }
    return Triple(moments, photos, notes)
}

private fun dayLabel(ts: Long): String {
    val zone = java.util.Calendar.getInstance()
    val day = java.util.Calendar.getInstance().apply { timeInMillis = ts }
    fun sameDay(a: java.util.Calendar, b: java.util.Calendar) =
        a.get(java.util.Calendar.YEAR) == b.get(java.util.Calendar.YEAR) &&
            a.get(java.util.Calendar.DAY_OF_YEAR) == b.get(java.util.Calendar.DAY_OF_YEAR)
    if (sameDay(day, zone)) return "今天"
    zone.add(java.util.Calendar.DAY_OF_YEAR, -1)
    if (sameDay(day, zone)) return "昨天"
    return "%d/%d".format(day.get(java.util.Calendar.MONTH) + 1, day.get(java.util.Calendar.DAY_OF_MONTH))
}

private fun timeAgo(ts: Long): String {
    if (ts <= 0) return ""
    val diff = System.currentTimeMillis() - ts
    return when {
        diff < 60_000 -> "刚刚"
        diff < 3_600_000 -> (diff / 60_000).toString() + " 分钟前"
        diff < 86_400_000 -> (diff / 3_600_000).toString() + " 小时前"
        else -> (diff / 86_400_000).toString() + " 天前"
    }
}

/** 动态流：顶部三个按钮 + 信息流。 */
@Composable
fun SpaceFeed(
    client: WhaleClient,
    onOpenPage: (String) -> Unit,
    onOpenDetail: (String) -> Unit = {},
    modifier: Modifier = Modifier,
) {
    val colors = WhaleColors.current
    val space by client.space.collectAsState()
    var shareMoment by remember { mutableStateOf("") }
    var commentFor by remember { mutableStateOf("") }
    var commentText by remember { mutableStateOf("") }
        var commentReplyTo by remember { mutableStateOf("") }
    var query by remember { mutableStateOf("") }
    val spacePayload = remember(space) {
        val body = (space?.body as? kotlinx.serialization.json.JsonObject)
        (body?.get("payload") as? kotlinx.serialization.json.JsonObject) ?: space?.obj("payload")
    }
    val parsed = remember(spacePayload) { parseItems(spacePayload) }
    val feedItems = remember(parsed) { parsed.first + parsed.third }
    val shownItems = remember(feedItems, query) {
        val keyword = query.trim()
        if (keyword.isEmpty()) feedItems
        else feedItems.filter {
            it.text.contains(keyword, ignoreCase = true) ||
                it.comments.any { (_, _, text) -> text.contains(keyword, ignoreCase = true) }
        }
    }

    androidx.compose.runtime.LaunchedEffect(Unit) {
        client.sendSpace("list")
        client.sendSpace("visit.add", buildJsonObject { put("visitor", JsonPrimitive("mobile")) })
    }

    val listState = androidx.compose.foundation.lazy.rememberLazyListState()
    val overscroll = androidx.compose.animation.core.Animatable(0f)
    val scope = androidx.compose.runtime.rememberCoroutineScope()
    val bounceConnection = androidx.compose.runtime.remember {
        object : androidx.compose.ui.input.nestedscroll.NestedScrollConnection {
            override fun onPostScroll(
                consumed: androidx.compose.ui.geometry.Offset,
                available: androidx.compose.ui.geometry.Offset,
                source: androidx.compose.ui.input.nestedscroll.NestedScrollSource,
            ): androidx.compose.ui.geometry.Offset {
                if (source == androidx.compose.ui.input.nestedscroll.NestedScrollSource.Drag && available.y != 0f) {
                    val next = (overscroll.value + available.y * 0.45f).coerceIn(-150f, 150f)
                    scope.launch { overscroll.snapTo(next) }
                }
                return androidx.compose.ui.geometry.Offset.Zero
            }

            override suspend fun onPostFling(consumed: androidx.compose.ui.unit.Velocity, available: androidx.compose.ui.unit.Velocity): androidx.compose.ui.unit.Velocity {
                // 临界阻尼：阻尼比 1，松手后带着速度弹回
                overscroll.animateTo(
                    targetValue = 0f,
                    initialVelocity = available.y * 0.6f,
                    animationSpec = androidx.compose.animation.core.spring(
                        dampingRatio = 1f,
                        stiffness = androidx.compose.animation.core.Spring.StiffnessLow,
                        visibilityThreshold = 0.5f,
                    ),
                )
                return androidx.compose.ui.unit.Velocity.Zero
            }
        }
    }
    val atTop by remember {
        androidx.compose.runtime.derivedStateOf {
            listState.firstVisibleItemIndex == 0 && listState.firstVisibleItemScrollOffset < 40
        }
    }

    Column(
        modifier.fillMaxSize()
            .nestedScroll(bounceConnection),
    ) {
        androidx.compose.animation.AnimatedVisibility(visible = atTop) {
        Row(
            Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 6.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            listOf(
                "说说" to "moments",
                "相册" to "album",
                "留言" to "guestbook",
            ).forEach { (label, page) ->
                Text(
                    label,
                    fontSize = 12.5.sp,
                    color = colors.text,
                    modifier = Modifier
                        .clip(RoundedCornerShape(18.dp))
                        .background(colors.surface2)
                        .clickable { onOpenPage(page) }
                        .padding(horizontal = 16.dp, vertical = 7.dp),
                )
            }
            Spacer(Modifier.weight(1f))
            Text(
                "设置",
                fontSize = 12.sp,
                color = colors.muted,
                modifier = Modifier
                    .clip(RoundedCornerShape(16.dp))
                    .clickable { onOpenPage("settings") }
                    .padding(horizontal = 8.dp, vertical = 6.dp),
            )
            Text(
                "信息",
                fontSize = 12.sp,
                color = colors.muted,
                modifier = Modifier
                    .clip(RoundedCornerShape(16.dp))
                    .clickable { onOpenPage("notify") }
                    .padding(horizontal = 8.dp, vertical = 6.dp),
            )
        }
        }

        var previewId by remember { mutableStateOf<String?>(null) }
        OutlinedTextField(
            value = query,
            onValueChange = { query = it },
            singleLine = true,
            placeholder = { Text("搜索动态 / 评论…", fontSize = 12.sp) },
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 12.dp, vertical = 4.dp),
        )
        // 空间概况：真实统计，不编造访客
        val momentsOnly = parsed.first
        val todayCount = momentsOnly.count {
            val cal = java.util.Calendar.getInstance().apply { timeInMillis = it.at }
            val now = java.util.Calendar.getInstance()
            cal.get(java.util.Calendar.YEAR) == now.get(java.util.Calendar.YEAR) &&
                cal.get(java.util.Calendar.DAY_OF_YEAR) == now.get(java.util.Calendar.DAY_OF_YEAR)
        }
        val likeTotal = momentsOnly.sumOf { it.likes.size }
        val commentTotal = momentsOnly.sumOf { it.comments.size }
        Row(
            Modifier
                .fillMaxWidth()
                .padding(horizontal = 12.dp, vertical = 2.dp),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            listOf(
                "今天" to todayCount.toString(),
                "动态" to momentsOnly.size.toString(),
                "获赞" to likeTotal.toString(),
                "评论" to commentTotal.toString(),
            ).forEach { (label, value) ->
                Column(
                    Modifier
                        .weight(1f)
                        .clip(RoundedCornerShape(12.dp))
                        .background(colors.surface2)
                        .padding(vertical = 8.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                ) {
                    Text(value, fontSize = 15.sp, color = colors.text)
                    Text(label, fontSize = 10.5.sp, color = colors.muted)
                }
            }
        }
        // 最近访客（主机按人去重记录）
        val visits = remember(space) {
            (space?.obj("payload")?.get("visits") as? kotlinx.serialization.json.JsonArray)
                ?.mapNotNull { it.jsonObject["visitor"]?.jsonPrimitive?.contentOrNull } ?: emptyList()
        }
        if (visits.isNotEmpty()) {
            Text(
                "最近访客：" + visits.joinToString(" · ") { if (it == "dsh") "大肥鱼" else if (it == "pc") "电脑" else "手机" },
                fontSize = 11.sp,
                color = colors.muted,
                modifier = Modifier.fillMaxWidth().padding(horizontal = 14.dp, vertical = 2.dp),
            )
        }
        LazyColumn(
            Modifier
                .weight(1f)
                .graphicsLayer { translationY = overscroll.value },
            state = listState,
            verticalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            itemsIndexed(shownItems, key = { _, item -> item.id }) { index, item ->
                val showDay = index == 0 || dayLabel(item.at) != dayLabel(shownItems[index - 1].at)
                if (showDay) {
                    Text(
                        dayLabel(item.at),
                        fontSize = 11.5.sp,
                        color = colors.muted,
                        modifier = Modifier.padding(start = 4.dp, top = 4.dp, bottom = 2.dp),
                    )
                }
                Column(
                    Modifier
                        .animateItem()
                        .fillMaxWidth()
                        .padding(horizontal = 12.dp)
                        .clip(RoundedCornerShape(14.dp))
                        .background(colors.surface)
                        .clickable { if (item.kind == "moment") onOpenDetail(item.id) }
                        .padding(12.dp),
                ) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Icon(
                            painter = androidx.compose.ui.res.painterResource(
                                if (item.author == "dsh") R.drawable.ic_whale else R.drawable.ic_user,
                            ),
                            contentDescription = null,
                            tint = if (item.author == "dsh") colors.accent else colors.muted,
                            modifier = Modifier.size(16.dp),
                        )
                        Spacer(Modifier.width(8.dp))
                        Column(Modifier.weight(1f)) {
                            Text(if (item.author == "dsh") "大肥鱼" else "我", fontSize = 13.sp, fontWeight = FontWeight.SemiBold, color = colors.text)
                            Text(
                                if (item.kind == "note") "留言 · " + timeAgo(item.at) else timeAgo(item.at),
                                fontSize = 11.sp,
                                color = colors.muted,
                            )
                        }
                    }
                    if (item.text.isNotBlank()) {
                        Text(item.text, fontSize = 13.5.sp, color = colors.text, modifier = Modifier.padding(top = 8.dp))
                    }
                    if (item.images.isNotEmpty()) {
                        Column(
                            Modifier.padding(top = 8.dp),
                            verticalArrangement = Arrangement.spacedBy(4.dp),
                        ) {
                            item.images.chunked(3).forEach { row ->
                                Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                                    row.forEach { mediaId ->
                                        AsyncImage(
                                            model = ImageRequest.Builder(androidx.compose.ui.platform.LocalContext.current)
                                                .data(client.mediaUrl(mediaId))
                                                .addHeader("Authorization", client.authHeader() ?: "")
                                                .build(),
                                            contentDescription = null,
                                            modifier = Modifier
                                                .weight(1f)
                                                .aspectRatio(1f)
                                                .clip(RoundedCornerShape(8.dp))
                                                .clickable { previewId = mediaId },
                                        )
                                    }
                                    repeat(3 - row.size) { Spacer(Modifier.weight(1f)) }
                                }
                            }
                        }
                    }
                    if (item.kind == "moment") {
                        // 点赞时心形弹一下
                        val heartScale = androidx.compose.animation.core.Animatable(1f)
                        androidx.compose.runtime.LaunchedEffect(item.likes.size) {
                            heartScale.animateTo(1.35f, androidx.compose.animation.core.tween(110))
                            heartScale.animateTo(1f, androidx.compose.animation.core.spring(stiffness = androidx.compose.animation.core.Spring.StiffnessMediumLow))
                        }
                        Row(Modifier.padding(top = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                            val liked = item.likes.contains("pc")
                            val accent = if (liked) colors.accent else colors.muted
                            Row(
                                verticalAlignment = Alignment.CenterVertically,
                                modifier = Modifier
                                    .graphicsLayer { scaleX = heartScale.value; scaleY = heartScale.value }
                                    .clickable {
                                        client.sendSpace("moment.like", buildJsonObject { put("id", JsonPrimitive(item.id)) })
                                    },
                            ) {
                                WhaleHeart(size = 14.dp, color = accent, filled = liked)
                                Spacer(Modifier.width(4.dp))
                                Text(
                                    if (item.likes.isEmpty()) "赞" else item.likes.size.toString(),
                                    fontSize = 13.sp,
                                    color = accent,
                                )
                            }
                            Spacer(Modifier.width(12.dp))
                            Row(
                                verticalAlignment = Alignment.CenterVertically,
                                modifier = Modifier
                                    .clip(RoundedCornerShape(6.dp))
                                    .clickable { commentFor = if (commentFor == item.id) "" else item.id; commentText = "" }
                                    .padding(horizontal = 4.dp, vertical = 2.dp),
                            ) {
                                ChatIcon(size = 13.dp, color = colors.muted)
                                Spacer(Modifier.width(4.dp))
                                Text(
                                    if (item.comments.isEmpty()) "评论" else item.comments.size.toString(),
                                    fontSize = 11.5.sp,
                                    color = colors.muted,
                                )
                            }
                        }
                        item.comments.forEach { (commentId, author, text) ->
                            Row(
                                Modifier
                                    .clickable {
                                        commentFor = item.id
                                        commentReplyTo = if (author == "dsh") "@大肥鱼 " else "@我 "
                                        commentText = commentReplyTo
                                    }
                                    .padding(top = 5.dp)
                                    .fillMaxWidth()
                                    .clip(RoundedCornerShape(8.dp))
                                    .background(colors.surface2)
                                    .padding(6.dp),
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                Text(
                                    (if (author == "dsh") "大肥鱼" else "我") + "：" + text,
                                    fontSize = 12.sp,
                                    color = colors.text,
                                    modifier = Modifier.weight(1f),
                                )
                                if (author == "pc" && commentId.isNotEmpty()) {
                                    Text(
                                        "×",
                                        fontSize = 14.sp,
                                        color = colors.muted,
                                        modifier = Modifier
                                            .clickable {
                                                client.sendSpace("moment.comment.delete", buildJsonObject { put("id", JsonPrimitive(commentId)) })
                                            }
                                            .padding(start = 8.dp),
                                    )
                                }
                            }
                        }
                    }
                }
            }
            if (space == null) {
                item {
                    Text(
                        "正在加载动态…",
                        fontSize = 12.5.sp,
                        color = colors.muted,
                        modifier = Modifier.padding(horizontal = 16.dp, vertical = 24.dp),
                    )
                }
            } else if (shownItems.isEmpty()) {
                item {
                    Text(
                        if (query.isNotBlank()) "没有匹配「" + query + "」的动态" else "还没有动态，发一条试试",
                        fontSize = 12.5.sp,
                        color = colors.muted,
                        modifier = Modifier.padding(horizontal = 16.dp, vertical = 24.dp),
                    )
                }
            }
        }
        val showPreview = previewId
        if (showPreview != null) {
            androidx.compose.ui.window.Dialog(onDismissRequest = { previewId = null }) {
                AsyncImage(
                    model = ImageRequest.Builder(androidx.compose.ui.platform.LocalContext.current)
                        .data(client.mediaUrl(showPreview))
                        .addHeader("Authorization", client.authHeader() ?: "")
                        .build(),
                    contentDescription = null,
                    modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)),
                )
            }
        }
    }
}

/** 二级页：说说 / 相册 / 留言 / 信息 / 装扮。 */
@Composable
fun SpacePage(kind: String, client: WhaleClient, onClose: () -> Unit) {
    val colors = WhaleColors.current
    val space by client.space.collectAsState()
    var draft by remember { mutableStateOf("") }
    var noteDraft by remember { mutableStateOf("") }
    val parsed = remember(space) { parseItems(space?.obj("payload")) }
    val context = LocalContext.current
    val scope = rememberCoroutineScope()

    androidx.compose.runtime.LaunchedEffect(Unit) { client.sendSpace("list") }

    Column(Modifier.fillMaxSize().background(colors.bg)) {
        Row(Modifier.fillMaxWidth().padding(12.dp), verticalAlignment = Alignment.CenterVertically) {
            Text("‹", fontSize = 24.sp, color = colors.text, modifier = Modifier.clickable { onClose() })
            Spacer(Modifier.width(10.dp))
            Text(
                when (kind) {
                    "album" -> "相册"
                    "guestbook" -> "留言"
                    "notify" -> "信息"
                    "dress" -> "装扮"
                    "settings" -> "设置"
                    "help" -> "帮助与反馈"
                    else -> "说说"
                },
                fontSize = 16.sp,
                fontWeight = FontWeight.SemiBold,
                color = colors.text,
            )
        }

        when (kind) {
            "moments" -> Column {
                var pickedImages by remember { mutableStateOf<List<String>>(emptyList()) }
                val momentPicker = rememberLauncherForActivityResult(ActivityResultContracts.GetContent()) { uri ->
                    if (uri == null) return@rememberLauncherForActivityResult
                    scope.launch {
                        try {
                            val bytes = withContext(Dispatchers.IO) {
                                context.contentResolver.openInputStream(uri)?.use { it.readBytes() }
                            } ?: return@launch
                            val mediaId = client.upload(bytes, "moment-" + System.currentTimeMillis(), "image/jpeg")
                            if (pickedImages.size < 3) pickedImages = pickedImages + mediaId
                        } catch (error: Exception) {
                            client.reportError("上传图片失败：" + (error.message ?: ""))
                        }
                    }
                }
                OutlinedTextField(
                    value = draft,
                    onValueChange = { draft = it },
                    placeholder = { Text("说点什么…", fontSize = 13.sp) },
                    minLines = 3,
                    maxLines = 8,
                    modifier = Modifier.fillMaxWidth().padding(horizontal = 12.dp),
                )
                Row(
                    Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 6.dp),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    pickedImages.forEach { id ->
                        androidx.compose.foundation.Image(
                            painter = coil.compose.rememberAsyncImagePainter(
                                coil.request.ImageRequest.Builder(context)
                                    .data(client.mediaUrl(id))
                                    .addHeader("Authorization", client.authHeader() ?: "")
                                    .build(),
                            ),
                            contentDescription = null,
                            modifier = Modifier.size(56.dp).clip(RoundedCornerShape(8.dp)),
                        )
                    }
                    if (pickedImages.size < 3) {
                        Text(
                            "＋图片",
                            fontSize = 12.sp,
                            color = colors.muted,
                            modifier = Modifier
                                .clip(RoundedCornerShape(8.dp))
                                .background(colors.surface2)
                                .clickable { momentPicker.launch("image/*") }
                                .padding(horizontal = 10.dp, vertical = 8.dp),
                        )
                    }
                }
                Row(Modifier.fillMaxWidth().padding(12.dp), horizontalArrangement = Arrangement.End) {
                    Button(onClick = {
                        if (draft.isNotBlank()) {
                            client.sendSpace("moment.add", buildJsonObject {
                                put("text", JsonPrimitive(draft))
                                put("images", kotlinx.serialization.json.JsonArray(pickedImages.map { JsonPrimitive(it) }))
                            })
                            draft = ""
                            onClose()
                        }
                    }) { Text("发表") }
                }
            }

            "album" -> Column {
                // 一次可以挑多张：逐张压缩后上传，全部传完再一起刷新列表
                var uploading by remember { mutableStateOf(0) }
                val picker = rememberLauncherForActivityResult(ActivityResultContracts.GetMultipleContents()) { uris ->
                    if (uris.isNullOrEmpty()) return@rememberLauncherForActivityResult
                    scope.launch {
                        uploading = uris.size
                        var done = 0
                        var failed = 0
                        for (uri in uris) {
                            try {
                                val mime = context.contentResolver.getType(uri) ?: "image/jpeg"
                                val bytes = withContext(Dispatchers.IO) {
                                    compressForSend(context, uri)
                                        ?: context.contentResolver.openInputStream(uri)?.use { it.readBytes() }
                                }
                                if (bytes != null) {
                                    val mediaId = client.upload(
                                        bytes,
                                        "photo-" + System.currentTimeMillis() + "-" + done + ".jpg",
                                        if (mime == "image/png") "image/jpeg" else mime,
                                    )
                                    client.sendSpace("photo.add", buildJsonObject { put("mediaId", JsonPrimitive(mediaId)) })
                                }
                            } catch (error: Exception) {
                                failed += 1
                            }
                            done += 1
                            uploading = uris.size - done
                        }
                        // 传完主动要一次快照，相册才会立刻出现新图
                        client.sendSpace("list")
                        if (failed > 0) client.reportError(failed.toString() + " 张照片没传上去")
                    }
                }
                Row(Modifier.fillMaxWidth().padding(horizontal = 12.dp), verticalAlignment = Alignment.CenterVertically) {
                    Text(
                        if (uploading > 0) "正在上传 " + uploading + " 张…" else parsed.second.size.toString() + " 张照片",
                        fontSize = 12.sp,
                        color = colors.muted,
                        modifier = Modifier.weight(1f),
                    )
                    Button(onClick = { picker.launch("image/*") }, enabled = uploading == 0) {
                        Text(if (uploading > 0) "上传中…" else "添加照片", fontSize = 12.sp)
                    }
                }
                LazyVerticalGrid(columns = GridCells.Fixed(3), modifier = Modifier.weight(1f).padding(12.dp)) {
                    items(parsed.second) { mediaId ->
                        AsyncImage(
                            model = ImageRequest.Builder(context)
                                .data(client.mediaUrl(mediaId))
                                .addHeader("Authorization", client.authHeader() ?: "")
                                .build(),
                            contentDescription = null,
                            contentScale = androidx.compose.ui.layout.ContentScale.Crop,
                            modifier = Modifier.padding(3.dp).aspectRatio(1f).clip(RoundedCornerShape(10.dp)),
                        )
                    }
                }
            }

            "guestbook" -> Column {
                // 正在回复哪条留言（null = 发新留言）
                var noteReply by remember { mutableStateOf<FeedItem?>(null) }
                noteReply?.let { target ->
                    Row(
                        Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 2.dp)
                            .clip(RoundedCornerShape(10.dp)).background(colors.surface2)
                            .padding(horizontal = 10.dp, vertical = 6.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text(
                            "回复 " + (if (target.author == "dsh") "大肥鱼" else "我") + "：" + target.text.take(24),
                            fontSize = 11.sp,
                            color = colors.muted,
                            modifier = Modifier.weight(1f),
                            maxLines = 1,
                        )
                        Text(
                            "取消",
                            fontSize = 11.sp,
                            color = colors.accent,
                            modifier = Modifier.clickable { noteReply = null }.padding(start = 8.dp),
                        )
                    }
                }
                Row(Modifier.padding(12.dp), verticalAlignment = Alignment.CenterVertically) {
                    OutlinedTextField(
                        value = noteDraft,
                        onValueChange = { noteDraft = it },
                        placeholder = { Text(if (noteReply == null) "写点什么…" else "回复点什么…", fontSize = 12.5.sp) },
                        modifier = Modifier.weight(1f),
                    )
                    Spacer(Modifier.width(8.dp))
                    Button(onClick = {
                        if (noteDraft.isNotBlank()) {
                            client.sendSpace("note.add", buildJsonObject {
                                put("text", JsonPrimitive(noteDraft))
                                noteReply?.let { put("replyTo", JsonPrimitive(it.id)) }
                            })
                            // 主机不会主动回推快照，自己再要一次，列表才看得到新留言
                            client.sendSpace("list")
                            noteDraft = ""
                            noteReply = null
                        }
                    }) { Text(if (noteReply == null) "留言" else "回复", fontSize = 12.sp) }
                }
                // 留言多的时候别一次铺满，先给 20 条，点一次多 20 条
                var noteLimit by remember { mutableStateOf(20) }
                val allNotes = parsed.third
                LazyColumn(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    items(allNotes.take(noteLimit)) { note ->
                        val source = note.replyTo?.let { id -> allNotes.firstOrNull { it.id == id } }
                        Column(
                            Modifier.fillMaxWidth().padding(horizontal = 12.dp)
                                .clip(RoundedCornerShape(14.dp)).background(colors.surface).padding(12.dp),
                        ) {
                            source?.let {
                                Text(
                                    "回复 " + (if (it.author == "dsh") "大肥鱼" else "我") + "：" + it.text.take(30),
                                    fontSize = 11.sp,
                                    color = colors.accent,
                                    maxLines = 1,
                                    modifier = Modifier.padding(bottom = 4.dp),
                                )
                            }
                            Text(note.text, fontSize = 13.sp, color = colors.text)
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                Text(
                                    (if (note.author == "dsh") "大肥鱼" else "我") + " · " + timeAgo(note.at),
                                    fontSize = 11.sp,
                                    color = colors.muted,
                                    modifier = Modifier.weight(1f).padding(top = 4.dp),
                                )
                                Text(
                                    "回复",
                                    fontSize = 11.sp,
                                    color = colors.accent,
                                    modifier = Modifier
                                        .clickable { noteReply = note; noteDraft = "" }
                                        .padding(start = 10.dp, top = 4.dp),
                                )
                                if (note.author != "dsh") {
                                    Text(
                                        "删除",
                                        fontSize = 11.sp,
                                        color = colors.muted,
                                        modifier = Modifier
                                            .clickable {
                                                client.sendSpace("note.delete", buildJsonObject { put("id", JsonPrimitive(note.id)) })
                                                client.sendSpace("list")
                                                if (noteReply?.id == note.id) noteReply = null
                                            }
                                            .padding(start = 10.dp, top = 4.dp),
                                    )
                                }
                            }
                        }
                    }
                    if (allNotes.size > noteLimit) {
                        item {
                            Row(Modifier.fillMaxWidth().padding(vertical = 6.dp), horizontalArrangement = Arrangement.Center) {
                                Text(
                                    "还有 " + (allNotes.size - noteLimit) + " 条，点这里看更早的",
                                    fontSize = 12.sp,
                                    color = colors.accent,
                                    modifier = Modifier
                                        .clip(RoundedCornerShape(12.dp))
                                        .clickable { noteLimit += 20 }
                                        .padding(horizontal = 12.dp, vertical = 6.dp),
                                )
                            }
                        }
                    }
                }
            }

            "help" -> Column(Modifier.padding(18.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text("帮助与反馈", fontSize = 15.sp, fontWeight = FontWeight.SemiBold, color = colors.text)
                Text("· 手机和电脑要在同一个局域网\n· 连不上先在电脑端点「配对手机」重新扫码\n· 聊天记录存在手机本地，换机前先别卸载\n· 动态、相册、留言都是跟电脑同步的", fontSize = 13.sp, color = colors.muted)
            }

            "settings" -> Column(Modifier.padding(18.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                // 人设：和电脑端同一个接口，读写都走 /persona
                val personaScope = rememberCoroutineScope()
                var personaOpen by remember { mutableStateOf(false) }
                var personaText by remember { mutableStateOf("") }
                // 头像：自己
                val ctx = androidx.compose.ui.platform.LocalContext.current
                var avatarKind by remember { mutableStateOf("") }
                val picker = androidx.activity.compose.rememberLauncherForActivityResult(
                    androidx.activity.result.contract.ActivityResultContracts.GetContent(),
                ) { uri ->
                    if (uri != null && avatarKind.isNotEmpty()) {
                        val kind = avatarKind
                        personaScope.launch {
                            val bytes = withContext(Dispatchers.IO) {
                                ctx.contentResolver.openInputStream(uri)?.use { it.readBytes() }
                            }
                            if (bytes != null && bytes.isNotEmpty()) {
                                if (kind == "background") {
                                    Whale.client.uploadCustom("background", bytes, "bg.png", "image/png")
                                } else {
                                    Whale.client.setAvatar(kind, bytes, "avatar.jpg", "image/jpeg")
                                }
                            }
                        }
                    }
                }

                Text("头像与背景", fontSize = 12.sp, color = colors.muted)
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    listOf("我" to "self", "大肥鱼" to "dsh", "背景" to "background").forEach { (label, kind) ->
                        Text(
                            label,
                            fontSize = 12.sp,
                            color = colors.text,
                            modifier = Modifier
                                .clip(RoundedCornerShape(20.dp))
                                .background(colors.surface2)
                                .clickable { avatarKind = kind; picker.launch("image/*") }
                                .padding(horizontal = 14.dp, vertical = 7.dp),
                        )
                    }
                }

                Text("气泡圆角", fontSize = 12.sp, color = colors.muted)
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    listOf("圆润" to 18, "标准" to 12, "方正" to 6).forEach { (label, radius) ->
                        val on = (Whale.prefs.bubbleRadius ?: 14) == radius
                        Text(
                            label,
                            fontSize = 12.sp,
                            color = if (on) Color.White else colors.muted,
                            modifier = Modifier
                                .clip(RoundedCornerShape(20.dp))
                                .background(if (on) colors.accent else colors.surface2)
                                .clickable { Whale.prefs.bubbleRadius = radius; Whale.bubbleState.value = radius }
                                .padding(horizontal = 14.dp, vertical = 7.dp),
                        )
                    }
                }
                Text("人设", fontSize = 12.sp, color = colors.muted)
                if (!personaOpen) {
                    Button(onClick = {
                        personaScope.launch {
                            personaText = withContext(Dispatchers.IO) { Whale.client.persona() }
                            personaOpen = true
                        }
                    }) { Text("编辑大肥鱼的人设") }
                } else {
                    OutlinedTextField(
                        value = personaText,
                        onValueChange = { personaText = it },
                        modifier = Modifier.fillMaxWidth(),
                        minLines = 6,
                    )
                    Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        Button(onClick = { personaOpen = false }) { Text("取消") }
                        Button(onClick = {
                            val text = personaText
                            personaScope.launch {
                                withContext(Dispatchers.IO) { Whale.client.savePersona(text) }
                                personaOpen = false
                            }
                        }) { Text("保存") }
                    }
                }

                // 电脑端设置：读主机的 prefs，和电脑共用一份
                var hostPrefs by remember { mutableStateOf<kotlinx.serialization.json.JsonObject?>(null) }
                androidx.compose.runtime.LaunchedEffect(Unit) { Whale.client.sendSpace("prefs.get") }
                androidx.compose.runtime.LaunchedEffect(Whale.client.space) {
                    val body = (Whale.client.space.value?.body as? kotlinx.serialization.json.JsonObject)
                    val op = body?.get("op")?.jsonPrimitive?.contentOrNull
                    if (op == "prefs.state" && Whale.prefs.syncWithPc) {
                        val p2 = body.get("payload")?.jsonObject?.get("prefs")?.jsonObject
                        if (p2 != null) {
                            p2.get("fontSize")?.jsonPrimitive?.contentOrNull?.toFloatOrNull()?.let {
                                Whale.prefs.fontScale = (it / 14.5f).coerceIn(0.8f, 1.4f)
                            }
                            p2.get("bubbleRadius")?.jsonPrimitive?.contentOrNull?.toIntOrNull()?.let {
                                Whale.prefs.bubbleRadius = it
                                Whale.bubbleState.value = it
                            }
                            p2.get("imageMaxWidth")?.jsonPrimitive?.contentOrNull?.toIntOrNull()?.let {
                                Whale.prefs.imageMaxWidth = it
                            }
                            p2.get("stickerSize")?.jsonPrimitive?.contentOrNull?.toIntOrNull()?.let {
                                Whale.prefs.stickerSize = it
                            }
                        }
                    }
                    if (op == "prefs.get" || op == "prefs.set" || op == "prefs.state") {
                        hostPrefs = body.get("payload")?.jsonObject?.get("prefs") as? kotlinx.serialization.json.JsonObject
                    }
                }
                // 同步开关 + 手动拉取电脑设置
                var syncOn by remember { mutableStateOf(Whale.prefs.syncWithPc) }
                Row(
                    Modifier.fillMaxWidth().padding(vertical = 4.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween,
                ) {
                    Text("跟随电脑端设置", fontSize = 12.5.sp, color = colors.text)
                    Text(
                        if (syncOn) "开" else "关",
                        fontSize = 12.sp,
                        color = if (syncOn) Color.White else colors.muted,
                        modifier = Modifier
                            .clip(RoundedCornerShape(20.dp))
                            .background(if (syncOn) colors.accent else colors.surface2)
                            .clickable {
                                syncOn = !syncOn
                                Whale.prefs.syncWithPc = syncOn
                                if (syncOn) Whale.client.sendSpace("prefs.get")
                            }
                            .padding(horizontal = 16.dp, vertical = 6.dp),
                    )
                }
                Button(onClick = { Whale.client.sendSpace("prefs.get") }) { Text("同步电脑端设置") }
                // 手机本地设置（与电脑互相独立）
                Text("文字大小", fontSize = 12.sp, color = colors.muted)
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    listOf("小" to 0.9f, "标准" to 1f, "大" to 1.15f).forEach { (label, scale) ->
                        val on = kotlin.math.abs(Whale.prefs.fontScale - scale) < 0.01f
                        Text(
                            label,
                            fontSize = 12.sp,
                            color = if (on) Color.White else colors.muted,
                            modifier = Modifier
                                .clip(RoundedCornerShape(20.dp))
                                .background(if (on) colors.accent else colors.surface2)
                                .clickable { Whale.prefs.fontScale = scale }
                                .padding(horizontal = 16.dp, vertical = 7.dp),
                        )
                    }
                }
                Text("图片最大宽度 " + Whale.prefs.imageMaxWidth + "dp", fontSize = 12.sp, color = colors.muted)
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    listOf(180, 260, 340).forEach { width ->
                        val on = Whale.prefs.imageMaxWidth == width
                        Text(
                            width.toString(),
                            fontSize = 12.sp,
                            color = if (on) Color.White else colors.muted,
                            modifier = Modifier
                                .clip(RoundedCornerShape(20.dp))
                                .background(if (on) colors.accent else colors.surface2)
                                .clickable { Whale.prefs.imageMaxWidth = width }
                                .padding(horizontal = 14.dp, vertical = 7.dp),
                        )
                    }
                }
                Text("表情包大小 " + Whale.prefs.stickerSize + "dp", fontSize = 12.sp, color = colors.muted)
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    listOf(72, 96, 128).forEach { size ->
                        val on = Whale.prefs.stickerSize == size
                        Text(
                            size.toString(),
                            fontSize = 12.sp,
                            color = if (on) Color.White else colors.muted,
                            modifier = Modifier
                                .clip(RoundedCornerShape(20.dp))
                                .background(if (on) colors.accent else colors.surface2)
                                .clickable { Whale.prefs.stickerSize = size }
                                .padding(horizontal = 14.dp, vertical = 7.dp),
                        )
                    }
                }
                Text("头像与背景", fontSize = 12.sp, color = colors.muted)
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    listOf("我" to "self", "大肥鱼" to "dsh", "背景" to "background").forEach { (label, kind) ->
                        Text(
                            label,
                            fontSize = 12.sp,
                            color = colors.text,
                            modifier = Modifier
                                .clip(RoundedCornerShape(20.dp))
                                .background(colors.surface2)
                                .clickable { avatarKind = kind; picker.launch("image/*") }
                                .padding(horizontal = 14.dp, vertical = 7.dp),
                        )
                    }
                }

                Text("人设", fontSize = 12.sp, color = colors.muted)
                if (!personaOpen) {
                    Button(onClick = {
                        personaScope.launch {
                            personaText = withContext(Dispatchers.IO) { Whale.client.persona() }
                            personaOpen = true
                        }
                    }) { Text("编辑大肥鱼的人设") }
                } else {
                    OutlinedTextField(
                        value = personaText,
                        onValueChange = { personaText = it },
                        modifier = Modifier.fillMaxWidth(),
                        minLines = 6,
                    )
                    Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        Button(onClick = { personaOpen = false }) { Text("取消") }
                        Button(onClick = {
                            val text = personaText
                            personaScope.launch {
                                withContext(Dispatchers.IO) { Whale.client.savePersona(text) }
                                personaOpen = false
                            }
                        }) { Text("保存") }
                    }
                }

                Text("主题", fontSize = 12.sp, color = colors.muted)
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    listOf("浅色" to "light", "深色" to "dark").forEach { (label, mode) ->
                        val on = Whale.prefs.theme == mode
                        Text(
                            label,
                            fontSize = 12.sp,
                            color = if (on) Color.White else colors.muted,
                            modifier = Modifier
                                .clip(RoundedCornerShape(20.dp))
                                .background(if (on) colors.accent else colors.surface2)
                                .clickable {
                                    Whale.prefs.theme = mode
                                    Whale.darkState.value = mode == "dark"
                                }
                                .padding(horizontal = 16.dp, vertical = 7.dp),
                        )
                    }
                }
                Text("主题色", fontSize = 12.sp, color = colors.muted)
                Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    listOf("#FB7299", "#00A1D6", "#6FBF73", "#E06C9F", "#B48EAD").forEach { accent ->
                        Box(
                            Modifier
                                .size(34.dp)
                                .clip(RoundedCornerShape(17.dp))
                                .background(Color(android.graphics.Color.parseColor(accent)))
                                .clickable {
                                    Whale.prefs.accentColor = android.graphics.Color.parseColor(accent)
                                    Whale.accentState.value = Color(android.graphics.Color.parseColor(accent))
                                },
                        )
                    }
                }
            }

            "notify" -> LazyColumn(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                val alerts = parsed.first.filter { it.author == "pc" }.flatMap { moment ->
                    moment.comments.filter { it.first == "dsh" }.map { "大肥鱼评论了你：" + it.second } +
                        (if (moment.likes.contains("dsh")) listOf("大肥鱼赞了你的说说") else emptyList())
                }
                if (alerts.isEmpty()) {
                    item { Text("还没有新的互动", fontSize = 12.5.sp, color = colors.muted) }
                }
                items(alerts) { text ->
                    Text(
                        text, fontSize = 13.sp, color = colors.text,
                        modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp))
                            .background(colors.surface).padding(12.dp),
                    )
                }
            }
        }
    }
}
/** 动态详情页：全文 + 图片 + 点赞 + 评论。 */
@Composable
fun SpaceMomentDetail(client: WhaleClient, momentId: String, onClose: () -> Unit) {
    val colors = WhaleColors.current
    val space by client.space.collectAsState()
    var draft by remember { mutableStateOf("") }
    val payload = space?.obj("payload")
    val moments = remember(payload) { parseItems(payload).first }
    val moment = moments.find { it.id == momentId }

    androidx.compose.runtime.LaunchedEffect(Unit) { client.sendSpace("list") }

    Column(Modifier.fillMaxSize().background(colors.bg)) {
        Row(Modifier.fillMaxWidth().padding(12.dp), verticalAlignment = Alignment.CenterVertically) {
            Text("‹", fontSize = 24.sp, color = colors.text, modifier = Modifier.clickable { onClose() })
            Spacer(Modifier.width(10.dp))
            Text("动态详情", fontSize = 16.sp, fontWeight = FontWeight.SemiBold, color = colors.text)
            if (moment?.author == "pc") {
                Spacer(Modifier.weight(1f))
                Text(
                    "删除",
                    fontSize = 13.sp,
                    color = colors.danger,
                    modifier = Modifier
                        .clickable {
                            client.sendSpace("moment.delete", buildJsonObject { put("id", JsonPrimitive(momentId)) })
                            onClose()
                        }
                        .padding(4.dp),
                )
            }
            Spacer(Modifier.width(4.dp))
            Text("动态详情", fontSize = 16.sp, fontWeight = FontWeight.SemiBold, color = colors.text)
        }
        if (moment == null) {
            Text("加载中…", fontSize = 12.5.sp, color = colors.muted, modifier = Modifier.padding(20.dp))
            return@Column
        }
        LazyColumn(Modifier.weight(1f).padding(horizontal = 14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            item {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Icon(
                        painter = androidx.compose.ui.res.painterResource(
                            if (moment.author == "dsh") R.drawable.ic_whale else R.drawable.ic_user,
                        ),
                        contentDescription = null,
                        tint = if (moment.author == "dsh") colors.accent else colors.muted,
                        modifier = Modifier.size(19.dp),
                    )
                    Spacer(Modifier.width(8.dp))
                    Column {
                        Text(if (moment.author == "dsh") "大肥鱼" else "我", fontSize = 14.sp, fontWeight = FontWeight.SemiBold, color = colors.text)
                        Text(timeAgo(moment.at), fontSize = 11.sp, color = colors.muted)
                    }
                }
                Spacer(Modifier.height(10.dp))
                if (moment.text.isNotBlank()) {
                    Text(moment.text, fontSize = 14.sp, color = colors.text)
                }
                if (moment.images.isNotEmpty()) {
                    Column(verticalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.padding(top = 10.dp)) {
                        moment.images.forEach { mediaId ->
                            AsyncImage(
                                model = ImageRequest.Builder(LocalContext.current)
                                    .data(client.mediaUrl(mediaId))
                                    .addHeader("Authorization", client.authHeader() ?: "")
                                    .build(),
                                contentDescription = null,
                                modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)),
                            )
                        }
                    }
                }
                Row(Modifier.padding(vertical = 10.dp), verticalAlignment = Alignment.CenterVertically) {
                    val liked = moment.likes.contains("pc")
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        modifier = Modifier.clickable {
                            client.sendSpace("moment.like", buildJsonObject { put("id", JsonPrimitive(moment.id)) })
                        },
                    ) {
                        WhaleHeart(size = 16.dp, color = if (liked) colors.accent else colors.muted, filled = liked)
                        Spacer(Modifier.width(5.dp))
                        Text(
                            if (moment.likes.isEmpty()) "赞" else moment.likes.size.toString(),
                            fontSize = 14.sp,
                            color = if (liked) colors.accent else colors.muted,
                        )
                    }
                    Spacer(Modifier.width(14.dp))
                    Text(moment.comments.size.toString() + " 条评论", fontSize = 12.sp, color = colors.muted)
                }
            }
            items(moment.comments) { comment ->
                val (_, author, text) = comment
                Text(
                    (if (author == "dsh") "大肥鱼" else "我") + "：" + text,
                    fontSize = 12.5.sp,
                    color = colors.text,
                    modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(10.dp)).background(colors.surface).padding(10.dp),
                )
            }
        }
        Row(Modifier.fillMaxWidth().padding(12.dp), verticalAlignment = Alignment.CenterVertically) {
            OutlinedTextField(
                value = draft,
                onValueChange = { draft = it },
                placeholder = { Text("写评论…", fontSize = 12.5.sp) },
                modifier = Modifier.weight(1f),
            )
            Spacer(Modifier.width(8.dp))
            Button(onClick = {
                if (draft.isNotBlank()) {
                    client.sendSpace("moment.comment", buildJsonObject {
                        put("id", JsonPrimitive(moment.id))
                        put("text", JsonPrimitive(draft))
                    })
                    draft = ""
                }
            }) { Text("发送", fontSize = 12.sp) }
        }
    }
}