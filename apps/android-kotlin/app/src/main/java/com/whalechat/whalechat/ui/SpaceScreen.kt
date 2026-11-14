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
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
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
    val comments: List<Pair<String, String>>,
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
            (c["author"]?.jsonPrimitive?.contentOrNull ?: "pc") to (c["text"]?.jsonPrimitive?.contentOrNull ?: "")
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
        )
    }
    return Triple(moments, photos, notes)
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

/** 空间：说说 / 相册 / 留言 / 装扮。 */
@Composable
fun SpaceScreen(client: WhaleClient, onClose: () -> Unit) {
    val colors = WhaleColors.current
    val space by client.space.collectAsState()
    var tab by remember { mutableStateOf("moments") }
    var showMoment by remember { mutableStateOf(true) }
    var showPhoto by remember { mutableStateOf(true) }
    var showNote by remember { mutableStateOf(true) }
    var draft by remember { mutableStateOf("") }
    var noteDraft by remember { mutableStateOf("") }
    var commentDraft by remember { mutableStateOf("") }

    // 打开就拉一次
    androidx.compose.runtime.LaunchedEffect(Unit) { client.sendSpace("list") }

    val payload = space?.obj("payload")
    val parsed = remember(payload) { parseItems(payload) }
    val feed = remember(parsed, showMoment, showPhoto, showNote) {
        val list = mutableListOf<FeedItem>()
        if (showMoment) list += parsed.first
        if (showNote) list += parsed.third
        if (showPhoto) {
            parsed.second.forEachIndexed { index, mediaId ->
                list += FeedItem("photo", "photo-$index", "pc", "", listOf(mediaId), 0L, emptyList(), emptyList())
            }
        }
        list.sortedByDescending { it.at }
    }

    Column(Modifier.fillMaxSize().background(colors.bg)) {
        Row(
            Modifier.fillMaxWidth().padding(12.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text("×", fontSize = 22.sp, modifier = Modifier.clickable { onClose() })
            Spacer(Modifier.width(12.dp))
            Text("我的空间", fontSize = 16.sp, fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f))
            listOf("moments" to "动态", "album" to "相册", "guestbook" to "留言", "dress" to "装扮").forEach { (id, label) ->
                val on = tab == id
                Text(
                    label,
                    fontSize = 12.sp,
                    color = if (on) androidx.compose.ui.graphics.Color.White else colors.muted,
                    modifier = Modifier
                        .padding(start = 6.dp)
                        .clip(RoundedCornerShape(14.dp))
                        .background(if (on) colors.accent else colors.surface2)
                        .clickable { tab = id }
                        .padding(horizontal = 10.dp, vertical = 5.dp),
                )
            }
        }

        when (tab) {
            "moments" -> Column(Modifier.weight(1f)) {
                OutlinedTextField(
                    value = draft,
                    onValueChange = { draft = it },
                    placeholder = { Text("说点什么…", fontSize = 13.sp) },
                    modifier = Modifier.fillMaxWidth().padding(horizontal = 12.dp),
                )
                Row(Modifier.padding(horizontal = 12.dp, vertical = 6.dp), verticalAlignment = Alignment.CenterVertically) {
                    listOf(
                        Triple("说说", showMoment) { showMoment = !showMoment },
                        Triple("相册更新", showPhoto) { showPhoto = !showPhoto },
                        Triple("留言", showNote) { showNote = !showNote },
                    ).forEach { (label, on, toggle) ->
                        Text(
                            label,
                            fontSize = 11.5.sp,
                            color = if (on) androidx.compose.ui.graphics.Color.White else colors.muted,
                            modifier = Modifier
                                .padding(end = 8.dp)
                                .clip(RoundedCornerShape(20.dp))
                                .background(if (on) colors.accent else colors.surface2)
                                .clickable { toggle() }
                                .padding(horizontal = 12.dp, vertical = 5.dp),
                        )
                    }
                    Spacer(Modifier.weight(1f))
                    Button(onClick = {
                        if (draft.isNotBlank()) {
                            client.sendSpace("moment.add", buildJsonObject { put("text", JsonPrimitive(draft)) })
                            draft = ""
                        }
                    }) { Text("发表", fontSize = 12.sp) }
                }
                LazyColumn(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    items(feed) { item ->
                        Column(
                            Modifier
                                .fillMaxWidth()
                                .padding(horizontal = 12.dp)
                                .clip(RoundedCornerShape(14.dp))
                                .background(colors.surface)
                                .padding(12.dp),
                        ) {
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                Text(if (item.author == "dsh") "🐋" else "我", fontSize = 15.sp)
                                Spacer(Modifier.width(8.dp))
                                Column(Modifier.weight(1f)) {
                                    Text(if (item.author == "dsh") "大肥鱼" else "我", fontSize = 13.sp, fontWeight = FontWeight.SemiBold, color = colors.text)
                                    Text(
                                        when (item.kind) {
                                            "photo" -> "上传了照片"
                                            "note" -> "在留言板留言 · " + timeAgo(item.at)
                                            else -> timeAgo(item.at)
                                        },
                                        fontSize = 11.sp,
                                        color = colors.muted,
                                    )
                                }
                            }
                            if (item.text.isNotBlank()) {
                                Text(item.text, fontSize = 13.5.sp, color = colors.text, modifier = Modifier.padding(top = 8.dp))
                            }
                            if (item.images.isNotEmpty()) {
                                Row(Modifier.padding(top = 8.dp), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                    item.images.take(3).forEach { mediaId ->
                                        AsyncImage(
                                            model = ImageRequest.Builder(androidx.compose.ui.platform.LocalContext.current)
                                                .data(client.mediaUrl(mediaId))
                                                .addHeader("Authorization", client.authHeader() ?: "")
                                                .build(),
                                            contentDescription = null,
                                            modifier = Modifier.size(72.dp).clip(RoundedCornerShape(10.dp)),
                                        )
                                    }
                                }
                            }
                            if (item.kind == "moment") {
                                Row(Modifier.padding(top = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                                    Text(
                                        (if (item.likes.contains("pc")) "♥ " else "♡ ") + (if (item.likes.isEmpty()) "" else item.likes.size.toString()),
                                        fontSize = 13.sp,
                                        color = if (item.likes.contains("pc")) colors.accent else colors.muted,
                                        modifier = Modifier.clickable {
                                            client.sendSpace("moment.like", buildJsonObject { put("id", JsonPrimitive(item.id)) })
                                        },
                                    )
                                    Spacer(Modifier.width(12.dp))
                                    Text(if (item.comments.isEmpty()) "" else item.comments.size.toString() + " 条评论", fontSize = 11.sp, color = colors.muted)
                                }
                                item.comments.forEach { (author, text) ->
                                    Text(
                                        (if (author == "dsh") "大肥鱼" else "我") + "：" + text,
                                        fontSize = 12.sp,
                                        color = colors.text,
                                        modifier = Modifier
                                            .padding(top = 6.dp)
                                            .fillMaxWidth()
                                            .clip(RoundedCornerShape(8.dp))
                                            .background(colors.surface2)
                                            .padding(6.dp),
                                    )
                                }
                                OutlinedTextField(
                                    value = if (commentDraft.startsWith(item.id)) commentDraft.removePrefix(item.id) else "",
                                    onValueChange = { commentDraft = item.id + it },
                                    placeholder = { Text("评论…", fontSize = 12.sp) },
                                    modifier = Modifier.fillMaxWidth().padding(top = 6.dp),
                                )
                            }
                        }
                    }
                }
            }

            "album" -> Column(Modifier.weight(1f)) {
                val context = LocalContext.current
                val scope = rememberCoroutineScope()
                val picker = rememberLauncherForActivityResult(ActivityResultContracts.GetContent()) { uri ->
                    if (uri == null) return@rememberLauncherForActivityResult
                    scope.launch {
                        try {
                            val mime = context.contentResolver.getType(uri) ?: "image/jpeg"
                            val bytes = withContext(Dispatchers.IO) {
                                context.contentResolver.openInputStream(uri)?.use { it.readBytes() }
                            } ?: return@launch
                            val mediaId = client.upload(bytes, "photo-" + System.currentTimeMillis() + ".jpg", mime)
                            client.sendSpace("photo.add", buildJsonObject { put("mediaId", JsonPrimitive(mediaId)) })
                        } catch (error: Exception) {
                            client.reportError("上传照片失败：" + (error.message ?: ""))
                        }
                    }
                }
                Row(Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                    Text(parsed.second.size.toString() + " 张照片", fontSize = 12.sp, color = colors.muted, modifier = Modifier.weight(1f))
                    Button(onClick = { picker.launch("image/*") }) { Text("添加照片", fontSize = 12.sp) }
                }
                LazyVerticalGrid(columns = GridCells.Fixed(3), modifier = Modifier.weight(1f).padding(12.dp)) {
                    items(parsed.second) { mediaId ->
                        AsyncImage(
                            model = ImageRequest.Builder(androidx.compose.ui.platform.LocalContext.current)
                                .data(client.mediaUrl(mediaId))
                                .addHeader("Authorization", client.authHeader() ?: "")
                                .build(),
                            contentDescription = null,
                            modifier = Modifier
                                .padding(3.dp)
                                .aspectRatio(1f)
                                .clip(RoundedCornerShape(10.dp)),
                        )
                    }
                }
                if (parsed.second.isEmpty()) {
                    Text("相册还是空的", fontSize = 12.5.sp, color = colors.muted, modifier = Modifier.padding(16.dp))
                }
            }

            "guestbook" -> Column(Modifier.weight(1f)) {
                Row(Modifier.padding(12.dp), verticalAlignment = Alignment.CenterVertically) {
                    OutlinedTextField(
                        value = noteDraft,
                        onValueChange = { noteDraft = it },
                        placeholder = { Text("写点什么…", fontSize = 12.5.sp) },
                        modifier = Modifier.weight(1f),
                    )
                    Spacer(Modifier.width(8.dp))
                    Button(onClick = {
                        if (noteDraft.isNotBlank()) {
                            client.sendSpace("note.add", buildJsonObject { put("text", JsonPrimitive(noteDraft)) })
                            noteDraft = ""
                        }
                    }) { Text("留言", fontSize = 12.sp) }
                }
                LazyColumn(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    items(parsed.third) { note ->
                        Column(
                            Modifier
                                .fillMaxWidth()
                                .padding(horizontal = 12.dp)
                                .clip(RoundedCornerShape(14.dp))
                                .background(colors.surface)
                                .padding(12.dp),
                        ) {
                            Text(note.text, fontSize = 13.sp, color = colors.text)
                            Text(
                                (if (note.author == "dsh") "大肥鱼" else "我") + " · " + timeAgo(note.at),
                                fontSize = 11.sp,
                                color = colors.muted,
                                modifier = Modifier.padding(top = 4.dp),
                            )
                        }
                    }
                }
            }

            "dress" -> Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text("主题", fontSize = 12.sp, color = colors.muted)
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    listOf(
                        Triple("浅色", "light", "#FB7299"),
                        Triple("深色", "dark", "#7AA2FF"),
                    ).forEach { (label, mode, accent) ->
                        val on = Whale.prefs.theme == mode
                        Text(
                            label,
                            fontSize = 12.sp,
                            color = if (on) androidx.compose.ui.graphics.Color.White else colors.muted,
                            modifier = Modifier
                                .clip(RoundedCornerShape(20.dp))
                                .background(if (on) colors.accent else colors.surface2)
                                .clickable {
                                    Whale.prefs.theme = mode
                                    Whale.prefs.accentColor = android.graphics.Color.parseColor(accent)
                                    Whale.darkState.value = mode == "dark"
                                    Whale.accentState.value = androidx.compose.ui.graphics.Color(
                                        android.graphics.Color.parseColor(accent),
                                    )
                                }
                                .padding(horizontal = 14.dp, vertical = 6.dp),
                        )
                    }
                }
                Spacer(Modifier.height(6.dp))
                Text("主题色", fontSize = 12.sp, color = colors.muted)
                Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    listOf("#FB7299", "#00A1D6", "#6FBF73", "#E06C9F", "#B48EAD").forEach { accent ->
                        Box(
                            Modifier
                                .size(34.dp)
                                .clip(RoundedCornerShape(17.dp))
                                .background(androidx.compose.ui.graphics.Color(android.graphics.Color.parseColor(accent)))
                                .clickable {
                                    Whale.prefs.accentColor = android.graphics.Color.parseColor(accent)
                                    Whale.accentState.value = androidx.compose.ui.graphics.Color(
                                        android.graphics.Color.parseColor(accent),
                                    )
                                },
                        )
                    }
                }
            }
        }
    }
}