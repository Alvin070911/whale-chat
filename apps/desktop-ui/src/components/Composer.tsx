import { useEffect, useRef, useState } from "react";
import type { IncomingFile } from "../types";
import { encodeSticker, looksAnimated, STICKER_MIME } from "../sticker/format";
import { askConfirm } from "../confirm";
import { api, mediaUrl } from "../api";
import { StickerView } from "../sticker/StickerView";
import { compressVideo } from "../media/compress";
import { bytes } from "../format";
import { CloseIcon, FileIcon, MicIcon, PaperclipIcon, SendIcon, SmileIcon, VideoIcon } from "../Icons";

interface PendingAttachment extends IncomingFile {
  localId: string;
  previewUrl?: string;
  /** 本地绝对路径，视频压缩要用 */
  path?: string;
}

function kindOf(mime: string, name: string): IncomingFile["kind"] {
  if (mime.startsWith("image/")) return "image";
  if (mime.startsWith("video/")) return "video";
  if (mime.startsWith("audio/")) return "voice";
  if (/\.(png|jpe?g|gif|webp|heic)$/i.test(name)) return "image";
  if (/\.(mp4|mov|webm|mkv)$/i.test(name)) return "video";
  if (/\.(m4a|aac|mp3|wav|ogg|opus)$/i.test(name)) return "voice";
  return "file";
}

async function probeImage(bytesValue: Uint8Array): Promise<{ width: number; height: number }> {
  try {
    const blob = new Blob([bytesValue as unknown as BlobPart]);
    const bitmap = await createImageBitmap(blob);
    const size = { width: bitmap.width, height: bitmap.height };
    bitmap.close();
    return size;
  } catch {
    return { width: 0, height: 0 };
  }
}

async function probeVideo(bytesValue: Uint8Array): Promise<number> {
  return new Promise((resolve) => {
    try {
      const blob = new Blob([bytesValue as unknown as BlobPart], { type: "video/mp4" });
      const url = URL.createObjectURL(blob);
      const video = document.createElement("video");
      video.preload = "metadata";
      video.onloadedmetadata = () => {
        const ms = Math.round((video.duration || 0) * 1000);
        URL.revokeObjectURL(url);
        resolve(ms);
      };
      video.onerror = () => {
        URL.revokeObjectURL(url);
        resolve(0);
      };
      video.src = url;
    } catch {
      resolve(0);
    }
  });
}

export default function Composer({
  chatId,
  onSent,
  onToast,
  onSendFailed,
  members = [],
  replyTo,
  onCancelReply,
  stickerVersion = 0,
  onStickersChanged,
}: {
  chatId: string;
  /** 群聊成员：输入 @ 时给联想 */
  members?: { id: string; label: string }[];
  /** 发出去了；带上发送按钮的视口坐标，供「飞入」动画当起点（7.2） */
  onSent: (from?: { x: number; y: number } | null) => void;
  onToast: (text: string) => void;
  onSendFailed?: (text: string) => void;
  /** 正在引用的消息 */
  replyTo?: { id: string; who: string; text: string } | null;
  onCancelReply?: () => void;
  /** 表情包列表变了（外面加/删过）就换个数，面板会重新拉 */
  stickerVersion?: number;
  /** 面板里自己加了/删了，通知外面刷新 */
  onStickersChanged?: () => void;
}) {
  const [text, setText] = useState("");
  const [attachments, setAttachments] = useState<PendingAttachment[]>([]);
  const [busy, setBusy] = useState(false);
  const [busyLabel, setBusyLabel] = useState("");
  // @ 联想：光标前是 @ 或 @片段 时弹成员列表
  const mentionQuery = (() => {
    const match = /(^|[\s])@([^\s@]{0,12})$/.exec(text);
    return match ? match[2] : null;
  })();
  const mentionHits =
    mentionQuery === null || members.length === 0
      ? []
      : members.filter((item) => item.label.toLowerCase().includes(mentionQuery.toLowerCase())).slice(0, 6);
  const insertMention = (label: string) => {
    setText((current) => current.replace(/(^|[\s])@([^\s@]{0,12})$/, (_all, prefix: string) => prefix + "@" + label + " "));
    areaRef.current?.focus();
  };
  const [panelTab, setPanelTab] = useState<"emoji" | "sticker">("emoji");
  const [namingSticker, setNamingSticker] = useState<{ bytes: Uint8Array; name: string } | null>(null);

  /** 选中的图片一律转成表情包：正方形、最多 512、透明保留。 */
  const addStickerFromFile = async (file: File) => {
    try {
      const bitmap = await createImageBitmap(file);
      // 保持原始比例，只把过大的图缩小（不裁切、不补白）
      const longest = Math.max(bitmap.width, bitmap.height);
      const side = Math.min(longest, 512);
      const canvas = document.createElement("canvas");
      canvas.width = Math.round((bitmap.width * side) / longest);
      canvas.height = Math.round((bitmap.height * side) / longest);
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("画不出来");
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const raw = new Uint8Array(await file.arrayBuffer());
      const animated = looksAnimated(file.type, raw);
      let payload: Uint8Array;
      let innerMime = "image/png";
      if (animated) {
        // 动图保持原样（GIF / 动画 WebP），裁切会把动画弄没
        payload = raw;
        innerMime = file.type || "image/gif";
      } else {
        const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
        if (!blob) throw new Error("转码失败");
        payload = new Uint8Array(await blob.arrayBuffer());
      }
      setNamingSticker({
        bytes: encodeSticker({ kind: animated ? "animated" : "static", mime: innerMime, bytes: payload }),
        name: file.name.replace(/\.[^.]+$/, ""),
      });
    } catch (error) {
      onToast("添加失败：" + (error instanceof Error ? error.message : String(error)));
    }
  };
  const [stickers, setStickers] = useState<{ id: string; name: string; mediaId: string }[]>([]);


  const [focused, setFocused] = useState(false);
  const [panelOpen, setPanelOpen] = useState(false);
  // 表情包：面板打开时拉一次
  useEffect(() => {
    if (!panelOpen) return;
    let cancelled = false;
    api
      .stickers()
      .then((list) => {
        if (!cancelled) setStickers(list);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [panelOpen, stickerVersion]);
  const sendRef = useRef<HTMLButtonElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const [recording, setRecording] = useState(false);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const recordStart = useRef(0);
  const areaRef = useRef<HTMLTextAreaElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const typingTimer = useRef<number | null>(null);
  const enterWasTyping = useRef(false);

  useEffect(() => {
    setText("");
    setAttachments((current) => {
      current.forEach((item) => item.previewUrl && URL.revokeObjectURL(item.previewUrl));
      return [];
    });
  }, [chatId]);

  useEffect(() => {
    const node = areaRef.current;
    if (!node) return;
    node.style.height = "auto";
    node.style.height = Math.min(168, node.scrollHeight) + "px";
  }, [text]);

  useEffect(() => {
    const onDragOver = (event: DragEvent) => {
      if (!event.dataTransfer) return;
      event.preventDefault();
      setDragging(true);
    };
    const onDragLeave = (event: DragEvent) => {
      if (event.relatedTarget === null) setDragging(false);
    };
    const onDrop = (event: DragEvent) => {
      event.preventDefault();
      setDragging(false);
      if (event.dataTransfer?.files?.length) void addBrowserFiles(Array.from(event.dataTransfer.files));
    };
    window.addEventListener("dragover", onDragOver);
    window.addEventListener("dragleave", onDragLeave);
    window.addEventListener("drop", onDrop);
    return () => {
      window.removeEventListener("dragover", onDragOver);
      window.removeEventListener("dragleave", onDragLeave);
      window.removeEventListener("drop", onDrop);
    };
  }, []);

  const addBrowserFiles = async (files: File[]) => {
    const added: PendingAttachment[] = [];
    for (const file of files) {
      const buffer = new Uint8Array(await file.arrayBuffer());
      const kind = kindOf(file.type || "", file.name);
      added.push({
        localId: Math.random().toString(36).slice(2),
        name: file.name || "file",
        size: buffer.length,
        mimeType: file.type || "application/octet-stream",
        bytes: buffer,
        kind,
        previewUrl: kind === "image" ? URL.createObjectURL(file) : undefined,
      });
    }
    setAttachments((current) => [...current, ...added]);
  };

  const MAX_FILE = 300 * 1024 * 1024;
  const addFromDialog = async () => {
    if (!window.whale) {
      const input = document.createElement("input");
      input.type = "file";
      input.multiple = true;
      input.onchange = () => {
        if (input.files) void addBrowserFiles(Array.from(input.files));
      };
      input.click();
      return;
    }
    const picked = (await window.whale.openFiles()).filter((item) => {
      if (item.size <= MAX_FILE) return true;
      onToast(`${item.name} 超过 300MB，先压缩或剪短一点`);
      return false;
    });
    const added: PendingAttachment[] = [];
    for (const item of picked) {
      const copied = new Uint8Array(item.data);
      const kind = kindOf("", item.name);
      let durationMs = 0;
      let width = 0;
      let height = 0;
      if (kind === "image") {
        const size = await probeImage(copied);
        width = size.width;
        height = size.height;
      } else if (kind === "video") {
        durationMs = await probeVideo(copied);
      }
      added.push({
        localId: Math.random().toString(36).slice(2),
        path: item.path,
        name: item.name,
        size: copied.length,
        mimeType: guessMime(item.name),
        bytes: copied,
        kind,
        durationMs,
        width,
        height,
      });
    }
    if (added.length) setAttachments((current) => [...current, ...added]);
  };

  const removeAttachment = (localId: string) => {
    setAttachments((current) => {
      const target = current.find((item) => item.localId === localId);
      if (target?.previewUrl) URL.revokeObjectURL(target.previewUrl);
      return current.filter((item) => item.localId !== localId);
    });
  };

  const toggleRecord = async () => {
    if (recording) {
      recorderRef.current?.stop();
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mime = MediaRecorder.isTypeSupported("audio/webm;codecs=opus")
        ? "audio/webm;codecs=opus"
        : "audio/webm";
      const recorder = new MediaRecorder(stream, { mimeType: mime });
      chunksRef.current = [];
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunksRef.current.push(event.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((track) => track.stop());
        setRecording(false);
        const durationMs = Date.now() - recordStart.current;
        const blob = new Blob(chunksRef.current, { type: mime });
        if (blob.size < 800) return;
        try {
          const bytes = new Uint8Array(await blob.arrayBuffer());
          const uploaded = await api.upload(bytes, "voice.webm", mime);
          await api.sendMedia({
            mediaId: uploaded.id,
            kind: "voice",
            durationMs,
            size: uploaded.size,
            mimeType: mime,
            chatId,
          });
          onSent();
        } catch (error) {
          onToast(error instanceof Error ? error.message : "语音发送失败");
        }
      };
      recorder.start();
      recorderRef.current = recorder;
      recordStart.current = Date.now();
      setRecording(true);
    } catch {
      onToast("没有麦克风权限");
    }
  };

  const notifyTyping = () => {
    if (typingTimer.current) window.clearTimeout(typingTimer.current);
    if (!enterWasTyping.current) {
      enterWasTyping.current = true;
      api.typing(true).catch(() => undefined);
    }
    typingTimer.current = window.setTimeout(() => {
      enterWasTyping.current = false;
      api.typing(false).catch(() => undefined);
    }, 1600);
  };

  /** 大视频发送前问一句：压缩还是原图。 */
  const settleVideo = async (item: PendingAttachment): Promise<PendingAttachment> => {
    const LIMIT = 12 * 1024 * 1024;
    if (item.kind !== "video" || item.size <= LIMIT) return item;
    const megabytes = (item.size / 1048576).toFixed(0);
    const seconds = item.durationMs ? Math.round(item.durationMs / 1000) : 0;
    const agree = await askConfirm(
      `这个视频 ${megabytes} MB${seconds ? "（" + seconds + " 秒）" : ""}，发送前压缩吗？` +
        "确定 = 压缩后发送" +
        (seconds ? `（大约要 ${seconds} 秒，缩到 1280 宽、体积小很多）` : "（缩到 1280 宽，体积小很多）") +
        "\n取消 = 原图发送",
    );
    if (!agree) return item;
    try {
      // 有 ffmpeg 就用它（快、质量好）；没有就用浏览器自带的编码器（实时，但零依赖）
      const ffmpeg = (await window.whale?.ffmpegStatus?.()) ?? { installed: false, path: "" };
      if (ffmpeg.installed && item.path && window.whale?.compressVideo) {
        setBusyLabel("正在压缩视频…");
        const result = await window.whale.compressVideo({ path: item.path, maxHeight: 1080, crf: 28 });
        if (result.ok && result.path) {
          const bytes = await window.whale.readFile(result.path);
          onToast(`已压缩：${megabytes} MB → ${(bytes.length / 1048576).toFixed(1)} MB`);
          return {
            ...item,
            bytes: new Uint8Array(bytes),
            size: bytes.length,
            name: item.name.replace(/\.[^.]+$/, "") + ".mp4",
            mimeType: "video/mp4",
            previewUrl: undefined,
          };
        }
      }
      const compressed = await compressVideo(new Blob([item.bytes as unknown as BlobPart]), item.name, (progress) => {
        setBusyLabel(`正在压缩 ${Math.round(progress.ratio * 100)}%（${Math.round(progress.seconds)}/${Math.round(progress.totalSeconds)} 秒）`);
      });
      onToast(`已压缩：${megabytes} MB → ${(compressed.bytes.length / 1048576).toFixed(1)} MB`);
      return {
        ...item,
        bytes: compressed.bytes,
        size: compressed.bytes.length,
        name: compressed.name,
        mimeType: compressed.mimeType,
        width: compressed.width,
        height: compressed.height,
        durationMs: compressed.durationMs,
        previewUrl: undefined,
      };
    } catch (error) {
      onToast("压缩没成功，改发原图：" + (error instanceof Error ? error.message : String(error)));
      return item;
    } finally {
      setBusyLabel("");
    }
  };

  const submit = async () => {
    const value = text.trim();
    if (busy) return;
    if (!value && attachments.length === 0) return;
    setBusy(true);
    try {
      for (const attachment of attachments) {
        const item = await settleVideo(attachment);
        // 大图先出一张 640 的缩略图：对方先看到小的，点开才拉原图
        let thumbId = "";
        if (item.kind === "image" && item.size > 300 * 1024) {
          try {
            const thumb = await makeThumb(item.bytes, 640);
            if (thumb && thumb.length < item.size * 0.8) {
              const uploadedThumb = await api.upload(thumb, "thumb.jpg", "image/jpeg");
              thumbId = uploadedThumb.id;
            }
          } catch {
            thumbId = "";
          }
        }
        const uploaded = await api.upload(item.bytes, item.name, item.mimeType);
        await api.sendMedia({
          mediaId: uploaded.id,
          ...(thumbId ? { thumbMediaId: thumbId } : {}),
          kind: item.kind,
          name: item.name,
          size: uploaded.size,
          mimeType: item.mimeType,
          durationMs: item.durationMs ?? 0,
          width: item.width ?? 0,
          height: item.height ?? 0,
          chatId,
        });
      }
      if (value) {
        try {
          await api.send(value, chatId, replyTo?.id);
          onCancelReply?.();
        } catch (error) {
          onSendFailed?.(value);
          throw error;
        }
      }
      setAttachments((current) => {
        current.forEach((item) => item.previewUrl && URL.revokeObjectURL(item.previewUrl));
        return [];
      });
      setText("");
      if (typingTimer.current) window.clearTimeout(typingTimer.current);
      enterWasTyping.current = false;
      api.typing(false).catch(() => undefined);
      const rect = sendRef.current?.getBoundingClientRect();
      onSent(rect ? { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 } : null);
    } catch (error) {
      onToast(error instanceof Error ? error.message : "发送失败");
    } finally {
      setBusy(false);
      areaRef.current?.focus();
    }
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      void submit();
    }
  };

  return (
    <div className="composer-wrap">
      {dragging && (
        <div className="drop-overlay">
          <div className="drop-card">
            <strong>松手就放进对话框</strong>
            图片、视频、文件都能拖，不会立刻发出去
          </div>
        </div>
      )}
      <div className={"composer" + (focused ? " focused" : "")}>
        {attachments.length > 0 && (
          <div className="attachments">
            {attachments.map((item) => (
              <div className="attachment" key={item.localId}>
                {item.kind === "image" && item.previewUrl ? (
                  <img className="attachment-thumb" src={item.previewUrl} alt="" />
                ) : (
                  <span className="attachment-thumb">
                    {item.kind === "video" ? (
                      <VideoIcon size={15} />
                    ) : item.kind === "voice" ? (
                      <MicIcon size={15} />
                    ) : (
                      <FileIcon size={15} />
                    )}
                  </span>
                )}
                <span className="attachment-name" title={item.name}>{item.name}</span>
                <span style={{ color: "var(--muted)" }}>{bytes(item.size)}</span>
                <button className="attachment-x" onClick={() => removeAttachment(item.localId)}>
                  <CloseIcon size={11} />
                </button>
              </div>
            ))}
          </div>
        )}
        {mentionHits.length > 0 && (
          <div className="mention-list">
            <div className="mention-list-head">当前群成员</div>
            {mentionHits.map((item) => (
              <button key={item.id} onMouseDown={(event) => { event.preventDefault(); insertMention(item.label); }}>
                @{item.label}
              </button>
            ))}
          </div>
        )}
        {namingSticker && (
          <div className="backdrop" onClick={() => setNamingSticker(null)}>
            <div className="dialog" onClick={(event) => event.stopPropagation()}>
              <div className="dialog-head">
                <div className="dialog-title">给这个表情起个名字</div>
              </div>
              <div className="dialog-body">
                <div className="field">
                  <input
                    autoFocus
                    defaultValue={namingSticker.name}
                    onChange={(event) => setNamingSticker({ ...namingSticker, name: event.target.value })}
                  />
                </div>
              </div>
              <div className="dialog-foot">
                <button className="btn" onClick={() => setNamingSticker(null)}>取消</button>
                <button
                  className="btn primary"
                  onClick={async () => {
                    const draft = namingSticker;
                    setNamingSticker(null);
                    try {
                      const media = await api.upload(draft.bytes, "sticker.wstk", STICKER_MIME);
                      await api.addSticker(draft.name.trim() || "表情", media.id);
                      setStickers(await api.stickers());
                      onToast("已添加：" + draft.name);
                    } catch (error) {
                      onToast("保存失败：" + (error instanceof Error ? error.message : String(error)));
                    }
                  }}
                >
                  保存
                </button>
              </div>
            </div>
          </div>
        )}
        {panelOpen && (
          <div className="composer-panel" ref={panelRef}>
            <input
              id="sticker-file-input"
              type="file"
              accept="image/*"
              style={{ display: "none" }}
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = "";
                if (file) void addStickerFromFile(file);
              }}
            />
            <div className="panel-tabs">
              <button
                className={"panel-tab" + (panelTab === "emoji" ? " on" : "")}
                onClick={() => setPanelTab("emoji")}
              >
                表情
              </button>
              <button
                className={"panel-tab" + (panelTab === "sticker" ? " on" : "")}
                onClick={() => setPanelTab("sticker")}
              >
                表情包
              </button>
            </div>
            {panelTab === "emoji" && (
            <div className="emoji-row">
              {["🐳", "😊", "🥲", "😴", "👍", "🎉", "🌙", "☕", "🍜", "❤️"].map((emoji) => (
                <button
                  key={emoji}
                  onClick={() => {
                    setText((current) => current + emoji);
                    areaRef.current?.focus();
                  }}
                >
                  {emoji}
                </button>
              ))}
            </div>
            )}
            {panelTab === "sticker" && (
              <div className="sticker-row">
                <button
                  className="sticker-add"
                  title="添加表情包"
                  onClick={() => document.getElementById("sticker-file-input")?.click()}
                >
                  +
                </button>
                {stickers.map((item) => (
                  <button
                    key={item.id}
                    title={item.name + "（右键删除）"}
                    onContextMenu={async (event) => {
                      event.preventDefault();
                      if (!(await askConfirm("删除表情包「" + item.name + "」？", "删除"))) return;
                      try {
                        await api.removeSticker(item.id);
                        setStickers(await api.stickers());
                        onToast("已删除：" + item.name);
                        onStickersChanged?.();
                      } catch (error) {
                        onToast("删除失败：" + (error instanceof Error ? error.message : String(error)));
                      }
                    }}
                    onClick={async () => {
                      try {
                        await api.sendMedia({
                          mediaId: item.mediaId,
                          kind: "sticker",
                          name: item.name,
                          size: 0,
                          chatId,
                        });
                        setPanelOpen(false);
                        onSent();
                      } catch (error) {
                        onToast("发失败：" + (error instanceof Error ? error.message : String(error)));
                      }
                    }}
                  >
                    <StickerView mediaId={item.mediaId} size={44} />
                  </button>
                ))}
              </div>
            )}
            <div className="composer-hint" style={{ marginTop: 6 }}>
              <span>点一下插进输入框</span>
              <span>文件也可以直接拖进来</span>
            </div>
          </div>
        )}
        {replyTo && (
          <div className="reply-bar">
            <span className="reply-bar-text">
              回复 {replyTo.who}：{replyTo.text.slice(0, 40)}
            </span>
            <button className="icon-btn" onClick={() => onCancelReply?.()} title="取消引用">
              <CloseIcon size={13} />
            </button>
          </div>
        )}
        <div className="composer-row">
          <button className="icon-btn" title="表情和更多" onClick={() => setPanelOpen((v) => !v)} aria-expanded={panelOpen}>
            <SmileIcon size={17} />
          </button>
          <button className="icon-btn" title="添加文件（拖进来也行）" onClick={() => void addFromDialog()}>
            <PaperclipIcon size={17} />
          </button>
          <button
            className="icon-btn"
            title={recording ? "停止录音" : "录一段语音"}
            onClick={() => void toggleRecord()}
            style={recording ? { color: "var(--danger)", position: "relative" } : undefined}
          >
            <MicIcon size={17} />
            {recording && <span className="voice-ripple" />}
          </button>
          <textarea
            ref={areaRef}
            rows={1}
            value={text}
            placeholder={chatId === "chat" ? "发消息…（Enter 发送，Shift+Enter 换行）" : "和 AI 说点什么…"}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            onChange={(event) => {
              setText(event.target.value);
              notifyTyping();
            }}
            onKeyDown={onKeyDown}
            onPaste={(event) => {
              const files = Array.from(event.clipboardData.files);
              if (files.length) {
                event.preventDefault();
                void addBrowserFiles(files);
              }
            }}
          />
          <button
            ref={sendRef}
            className={"send-btn" + (text.trim() || attachments.length ? " armed" : "")}
            disabled={busy || (!text.trim() && attachments.length === 0)}
            onClick={() => void submit()}
            title="发送（Enter）"
          >
            {busy ? <span className="spinner" /> : <SendIcon size={17} />}
          </button>
        </div>
      </div>
      <div className="composer-hint">
        <span>Enter 发送 · Shift+Enter 换行</span>
        <span>{busyLabel || "文件拖进来先待在对话框，写完一起发"}</span>
      </div>
    </div>
  );
}

/** 居中缩放成 max 边长的 JPEG；失败返回 null（那就发原图）。 */
async function makeThumb(input: Uint8Array, max: number): Promise<Uint8Array | null> {
  try {
    const bitmap = await createImageBitmap(new Blob([input as unknown as BlobPart]));
    const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(bitmap, 0, 0, width, height);
    bitmap.close();
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.82));
    if (!blob) return null;
    return new Uint8Array(await blob.arrayBuffer());
  } catch {
    return null;
  }
}

function guessMime(name: string): string {
  const ext = name.slice(name.lastIndexOf(".")).toLowerCase();
  const table: Record<string, string> = {
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".gif": "image/gif",
    ".webp": "image/webp",
    ".heic": "image/heic",
    ".mp4": "video/mp4",
    ".mov": "video/quicktime",
    ".webm": "video/webm",
    ".m4a": "audio/mp4",
    ".mp3": "audio/mpeg",
    ".wav": "audio/wav",
    ".aac": "audio/aac",
    ".ogg": "audio/ogg",
    ".pdf": "application/pdf",
    ".txt": "text/plain",
    ".zip": "application/zip",
  };
  return table[ext] ?? "application/octet-stream";
}