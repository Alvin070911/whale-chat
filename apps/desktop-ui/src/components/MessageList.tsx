import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { WhaleMessage } from "../types";
import { getApiBase, mediaUrl } from "../api";
import { StickerView } from "../sticker/StickerView";
import { bytes, dayLabel, duration, hourMinute } from "../format";
import { CheckIcon, ChevronRight, DoubleCheckIcon, DownloadIcon, FileIcon, LaptopIcon, PauseIcon, PencilIcon, PlayIcon, SmartphoneIcon, SparkIcon, TrashIcon, WhaleLogo } from "../Icons";
import { useSpringScroller } from "../spring";
import { EASE, MOTION, isReduced, useReducedMotion } from "../motion";
import { avatarCoreSize, avatarMaskRadius, type DecorationDoc } from "../deco/model";
import { AvatarPhoto } from "../deco/AvatarPhoto";
import { FramedAvatar } from "../deco/AvatarFrame";
import { DecoBubble } from "../deco/BubbleBox";
import { PendantLayer } from "../deco/Pendant";

function reasoningTitle(text: string): string {
  const firstLine = text.split("\n").find((line) => line.trim().length > 0) ?? "";
  const clean = firstLine.replace(/[#*>\u0060_-]/g, "").trim();
  const short = clean.length > 26 ? clean.slice(0, 26) + "…" : clean;
  const seconds = Math.max(1, Math.round(text.length / 40));
  return short ? short + " · 约 " + seconds + " 秒" : "思考了约 " + seconds + " 秒";
}

function Reasoning({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div className={"reasoning" + (open ? " open" : "")}>
      <button className="reasoning-head" onClick={() => setOpen(!open)}>
        <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
          <SparkIcon size={13} />思考过程
        </span>
        <span style={{ opacity: 0.6, marginLeft: 2, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
          {open ? "" : reasoningTitle(text)}
        </span>
        <ChevronRight size={13} className="chev" />
      </button>
      {open && <div className="reasoning-body">{text}</div>}
    </div>
  );
}

async function saveMedia(message: WhaleMessage) {
  const payload = message.payload;
  const url = mediaUrl(payload.mediaId ?? "");
  const name = payload.name ?? (message.type === "image" ? "image.jpg" : "file");
  if (window.whale) {
    const buffer = await fetch(url).then((response) => response.arrayBuffer());
    await window.whale.saveFile({ name, data: new Uint8Array(buffer) });
    return;
  }
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = name;
  anchor.click();
}

function VoicePlayer({ message }: { message: WhaleMessage }) {
  const [playing, setPlaying] = useState(false);
  const [progress, setProgress] = useState(0);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const bars = useMemo(
    () => Array.from({ length: 16 }, (_, index) => 4 + ((index * 7 + message.id.length * 3) % 13)),
    [message.id],
  );

  const ensureAudio = () => {
    if (audioRef.current) return audioRef.current;
    const audio = new Audio(mediaUrl(message.payload.mediaId ?? ""));
    audio.onended = () => {
      setPlaying(false);
      setProgress(0);
    };
    audio.ontimeupdate = () => {
      const total = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : 0;
      setProgress(total ? Math.min(1, audio.currentTime / total) : 0);
    };
    audioRef.current = audio;
    return audio;
  };

  useEffect(() => () => audioRef.current?.pause(), []);

  const toggle = () => {
    const audio = ensureAudio();
    if (playing) {
      audio.pause();
      setPlaying(false);
    } else {
      void audio.play();
      setPlaying(true);
    }
  };

  return (
    <button className="voice-card" onClick={toggle} style={{ color: "inherit" }}>
      <span style={{ display: "grid", placeItems: "center" }}>
        {playing ? <PauseIcon size={16} /> : <PlayIcon size={16} />}
      </span>
      <span className={"voice-track" + (playing ? " playing" : "")} style={{ ["--p" as string]: String(progress) }}>
        <span className="voice-bar">
          {bars.map((height, index) => (
            <span key={index} style={{ height }} />
          ))}
        </span>
        <span className="voice-fill" style={{ width: Math.round(progress * 100) + "%" }} />
      </span>
      <span className="voice-duration">
        {playing || progress > 0 ? duration(Math.round(progress * Number(message.payload.durationMs ?? 0))) : duration(message.payload.durationMs)}
      </span>
    </button>
  );
}

function FileCard({ message }: { message: WhaleMessage }) {
  const payload = message.payload;
  return (
    <div className="file-card">
      <div className="file-icon">
        <FileIcon size={18} />
      </div>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div className="file-name">{payload.name ?? "文件"}</div>
        <div className="file-size">{bytes(payload.size)}</div>
      </div>
      <button className="icon-btn" title="另存为" onClick={() => void saveMedia(message)}>
        <DownloadIcon size={16} />
      </button>
    </div>
  );
}

function kindOf(message: WhaleMessage): string {
  return message.type || (message.payload as { type?: string }).type || "text";
}

/** 气泡里的内容。外层容器（九宫格/挂件）由 renderBubble 统一包。 */
function bubbleInner(message: WhaleMessage, onPreview: (url: string) => void, stickerIds: Set<string> = new Set()) {
  const payload = message.payload;
  const kind = kindOf(message);
  if (kind === "sticker") {
    const mediaId = (payload as { mediaId?: string }).mediaId;
    if (!mediaId) return <WhaleLogo size={34} />;
    return <StickerView mediaId={mediaId} />;
  }
  if (kind === "image") {
    const url = mediaUrl(payload.mediaId ?? "");
    // 有缩略图就先显示缩略图（小、快），点开才拉原图
    const thumb = payload.thumbMediaId ? mediaUrl(payload.thumbMediaId) : url;
    return (
      <>
        <img
          loading="lazy"
          decoding="async"
          src={thumb}
          alt=""
          onClick={() => onPreview(url)}
          style={{ cursor: "zoom-in" }}
        />
        {payload.caption ? <div style={{ padding: "7px 8px 3px" }}>{payload.caption}</div> : null}
      </>
    );
  }
  if (kind === "video") {
    return <video src={mediaUrl(payload.mediaId ?? "")} controls preload="metadata" />;
  }
  if (kind === "voice") {
    // 老数据：mp3 / wav 曾被当成语音条发出去（0:00 那种），名字不是 voice.* 的按文件显示
    const voiceName = String((payload as { name?: string }).name ?? "");
    if (voiceName === "" || /^voice\./i.test(voiceName)) return <VoicePlayer message={message} />;
    return <FileCard message={message} />;
  }
  if (kind === "file") {
    const file = payload as { mediaId?: string; name?: string; mimeType?: string };
    const lower = (file.name ?? "").toLowerCase();
    const looksSticker =
      !!file.mediaId &&
      (stickerIds.has(file.mediaId) ||
        lower.endsWith(".png") ||
        lower.endsWith(".gif") ||
        lower.endsWith(".webp") ||
        lower.endsWith(".apng") ||
        lower.endsWith(".wstk") ||
        (file.mimeType ?? "").startsWith("image/") ||
        file.mimeType === "application/x-wstk");
    if (looksSticker) return <StickerView mediaId={file.mediaId!} />;
    return <FileCard message={message} />;
  }
  return <>{renderMentions(payload.text ?? "")}</>;
}

/** 把 @某人 标成高亮；没点名就原样返回。 */
function renderMentions(text: string): React.ReactNode {
  if (!text.includes("@")) return text;
  const parts: React.ReactNode[] = [];
  const re = /@([\u4e00-\u9fa5A-Za-z0-9_]{1,16})/g;
  let index = 0;
  let hit: RegExpExecArray | null;
  let key = 0;
  while ((hit = re.exec(text)) !== null) {
    if (hit.index > index) parts.push(text.slice(index, hit.index));
    parts.push(
      <span className="mention" key={key++}>
        {hit[0]}
      </span>,
    );
    index = hit.index + hit[0].length;
  }
  if (index < text.length) parts.push(text.slice(index));
  return parts;
}

function statusMark(message: WhaleMessage) {
  const mark = { display: "inline-flex", alignItems: "center", gap: 3, verticalAlign: "-2px" } as const;
  switch (message.status) {
    case "sending":
      return <span>···</span>;
    case "sent":
      return (
        <span style={mark} title="已发送">
          <CheckIcon size={11} />
        </span>
      );
    case "delivered":
      return (
        <span style={mark} title="已送达">
          <DoubleCheckIcon size={13} />
        </span>
      );
    case "read":
      return (
        <span style={mark} title="已读">
          <DoubleCheckIcon size={13} />
          已读
        </span>
      );
    case "failed":
      return <span>!</span>;
    default:
      return null;
  }
}

export default function MessageList({
  messages,
  typing,
  failed = [],
  onDelete,
  onReply,
  onRetry,
  selecting = false,
  selected,
  onToggleSelect,
  onSelectStart,
  focusId,
  onFocusDone,
  onEdit,
  onMenu,
  group = false,
  stickerIds = new Set<string>(),
  announce = "",
  chatId,
  deco,
  avatars = {},
  dark = true,
  flyId,
  flyFrom,
}: {
  messages: WhaleMessage[];
  typing: boolean;
  failed?: { id: string; chatId: string; text: string }[];
  onDelete: (id: string) => void;
  onReply?: (message: WhaleMessage) => void;
  onRetry?: (item: { id: string; chatId: string; text: string }) => void;
  /** 多选删除模式：点击气泡变勾选，不再打开预览 */
  selecting?: boolean;
  selected?: Set<string>;
  /** 点一下勾选/取消；shift 为 true 时表示要连选一段 */
  onToggleSelect?: (id: string, shift: boolean) => void;
  /** 长按气泡：直接进多选并选中这条 */
  onSelectStart?: (id: string) => void;
  /** 从搜索结果点进来后要高亮定位的那条消息 */
  focusId?: string | null;
  /** 高亮播完通知外面清状态 */
  onFocusDone?: () => void;
  /** 编辑自己发的文字消息 */
  onEdit?: (message: WhaleMessage) => void;
  /** 右键菜单：位置用视口坐标 */
  onMenu?: (message: WhaleMessage, at: { x: number; y: number }) => void;
  /** 群聊：非连续消息上方显示发送者名字 */
  group?: boolean;
  /** 群公告：显示在消息流最上面 */
  announce?: string;
  /** 所有表情包的 mediaId：命中就按表情包渲染，不管消息类型是什么 */
  stickerIds?: Set<string>;
  /** 当前会话 id：变了就瞬间落底，不做动画 */
  chatId?: string;
  /** 装扮：自己一份、对端一份（规范第 4 章） */
  deco?: {
    self: DecorationDoc | null;
    peer: DecorationDoc | null;
    byUser?: Record<string, DecorationDoc | null>;
  };
  /** 自定义头像：owner（pc / dsh / deviceId） → 媒体 id */
  avatars?: Record<string, string>;
  dark?: boolean;
  /** 刚发出的一条：做「飞入」（7.2） */
  flyId?: string | null;
  /** 飞入起点（发送按钮的视口矩形） */
  flyFrom?: { x: number; y: number } | null;
}) {
  const scroller = useSpringScroller();
  const stickRef = useRef(true);
  const [preview, setPreview] = useState<string | null>(null);
  const [freshIds, setFreshIds] = useState<string[]>([]);
  const reduced = useReducedMotion();
  const base = getApiBase();

  // 切会话：直接落底，不跑弹簧
  useEffect(() => {
    stickRef.current = true;
    scroller.jumpToBottom();
    const raf = requestAnimationFrame(() => scroller.jumpToBottom());
    return () => cancelAnimationFrame(raf);
  }, [chatId]);

  // 新消息：粘着底部时直接落底（不做弹跳）
  useEffect(() => {
    if (!stickRef.current) return;
    scroller.jumpToBottom();
  }, [messages.length, typing]);

  // 图片/视频加载完会把内容撑高，粘着底部时要跟过去
  useEffect(() => {
    const content = scroller.contentRef.current;
    if (!content) return;
    const observer = new ResizeObserver(() => {
      if (stickRef.current) scroller.jumpToBottom();
    });
    observer.observe(content);
    const raf = requestAnimationFrame(() => scroller.jumpToBottom());
    return () => {
      observer.disconnect();
      cancelAnimationFrame(raf);
    };
  }, [scroller]);

  useEffect(() => {
    const node = scroller.containerRef.current;
    if (!node) return;
    const onEnd = () => {
      stickRef.current = scroller.isAtBottom();
    };
    // 滚到顶部附近时，把更早的一批放出来
    const onScroll = () => {
      if (node.scrollTop > 80) return;
      setWindowSize((current) => Math.min(messages.length, current + 80));
    };
    node.addEventListener("wheel", onEnd, { passive: true });
    node.addEventListener("pointerup", onEnd);
    node.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      node.removeEventListener("wheel", onEnd);
      node.removeEventListener("pointerup", onEnd);
      node.removeEventListener("scroll", onScroll);
    };
  }, [scroller, messages.length]);

  // 5. 新消息滑入：只在「已经在看这个会话」时给新到的消息加一次入场
  // 长按：按住 480ms 且没怎么移动就算长按，进多选
  const longPressTimer = useRef<number | null>(null);
  const longPressOrigin = useRef<{ x: number; y: number } | null>(null);
  const longPressed = useRef(false);
  const cancelLongPress = () => {
    if (longPressTimer.current) {
      window.clearTimeout(longPressTimer.current);
      longPressTimer.current = null;
    }
    longPressOrigin.current = null;
  };

  const [windowSize, setWindowSize] = useState(120);
  const seenRef = useRef<Set<string>>(new Set());
  const chatKeyRef = useRef<string | undefined>(undefined);
  useLayoutEffect(() => {
    if (chatKeyRef.current !== chatId) {
      chatKeyRef.current = chatId;
      setWindowSize(120);
      seenRef.current = new Set(messages.map((item) => item.id));
      setFreshIds([]);
      return;
    }
    const added = messages.filter((item) => !seenRef.current.has(item.id)).map((item) => item.id);
    for (const item of messages) seenRef.current.add(item.id);
    if (added.length > 0) setFreshIds(added);
  }, [messages, chatId]);

  // 2. 发送飞入（7.2）：只对「自己刚发的一条」做，历史/接收一律不做
  useLayoutEffect(() => {
    if (!flyId || reduced || isReduced()) return;
    const target = scroller.contentRef.current?.querySelector<HTMLElement>('[data-mid="' + flyId + '"] .bubble');
    if (!target) return;
    const rect = target.getBoundingClientRect();
    if (rect.width === 0) return;
    const ghost = target.cloneNode(true) as HTMLElement;
    ghost.classList.add("fly-ghost");
    ghost.style.width = rect.width + "px";
    ghost.style.height = rect.height + "px";
    ghost.style.left = rect.left + "px";
    ghost.style.top = rect.top + "px";
    const layer = document.createElement("div");
    layer.className = "fly-layer";
    layer.appendChild(ghost);
    document.body.appendChild(layer);
    const from = flyFrom ?? { x: rect.left + rect.width / 2, y: window.innerHeight - 40 };
    const dx = from.x - rect.left - rect.width / 2;
    const dy = from.y - rect.top - rect.height / 2;
    target.style.opacity = "0";
    const animation = ghost.animate(
      [
        { transform: "translate(" + dx + "px," + dy + "px) scale(0.55)", opacity: 0.2 },
        { transform: "translate(0,0) scale(1)", opacity: 1 },
      ],
      { duration: MOTION.fly, easing: EASE.enter, fill: "both" },
    );
    const cleanup = () => {
      target.style.opacity = "";
      layer.remove();
    };
    animation.finished.then(cleanup).catch(cleanup);
    return cleanup;
  }, [flyId, flyFrom, reduced, scroller]);

  let lastDay = "";
  let lastSender = "";
  let lastTs = 0;

  // 搜索结果点进来：目标可能在窗口化之外，先把它放出来，再滚过去闪一下
  useEffect(() => {
    if (!focusId) return;
    const index = messages.findIndex((item) => item.id === focusId);
    if (index < 0) {
      onFocusDone?.();
      return;
    }
    const missing = messages.length - index;
    if (missing > windowSize) setWindowSize(missing + 20);
    let raf = 0;
    let timer = 0;
    const tryScroll = (attempt: number) => {
      const node = scroller.containerRef.current?.querySelector<HTMLElement>('[data-mid="' + focusId + '"]');
      if (node) {
        node.scrollIntoView({ block: "center", behavior: "smooth" });
        node.classList.add("focus-flash");
        timer = window.setTimeout(() => {
          node.classList.remove("focus-flash");
          onFocusDone?.();
        }, 1800);
        return;
      }
      if (attempt < 12) raf = window.requestAnimationFrame(() => tryScroll(attempt + 1));
      else onFocusDone?.();
    };
    raf = window.requestAnimationFrame(() => tryScroll(0));
    return () => {
      cancelAnimationFrame(raf);
      if (timer) window.clearTimeout(timer);
    };
  }, [focusId, messages, windowSize, scroller, onFocusDone]);

  // 窗口化：一次只渲染最近 windowSize 条，用户往上滚到顶再往前放一批。
  // 几百条以上的会话不至于一次性铺满 DOM。
  const shown = messages.slice(Math.max(0, messages.length - windowSize));
  const hidden = messages.length - shown.length;

  // 每条消息按「发送者自己的」装扮渲染；byUser 里没有就退回 self/peer。
  // 这样群聊里每个人各穿各的，大肥鱼也不会再借用手机的框。
  const docFor = (message: WhaleMessage): DecorationDoc | null => {
    const key = message.senderId ?? message.sender;
    const fromMap = deco?.byUser?.[key];
    if (fromMap !== undefined) return fromMap;
    if (key === "pc") return deco?.self ?? null;
    if (key === "dsh") return null;
    return deco?.peer ?? null;
  };

  return (
    <div className="messages" ref={scroller.containerRef}>
      <div className="messages-inner" ref={scroller.contentRef}>
        {announce ? (
          <div className="group-announce">
            <span className="group-announce-tag">公告</span>
            <span>{announce}</span>
          </div>
        ) : null}
        {hidden > 0 && (
          <div className="messages-more" onClick={() => setWindowSize((current) => current + 80)}>
            上面还有 {hidden} 条，点这里或往上滚加载
          </div>
        )}
        {shown.map((message) => {
          const day = dayLabel(message.ts);
          const showDay = day !== lastDay;
          lastDay = day;
          const mine = message.sender === "pc";
          // 分组只影响「发送者名字」要不要重复显示，头像每条都画
          const grouped = !showDay && message.sender === lastSender && message.ts - lastTs < 180000;
          lastSender = message.sender;
          lastTs = message.ts;
          const doc = docFor(message);
          const kind = kindOf(message);
          // 自定义头像：谁的账号设了就用谁的照片，没设还是原来的图标
          // 老消息没有 senderId：sender 是 mobile 就归到对端那台设备上，
          // 不能拿 avatars 里的随便一个来顶（那会显示成别人的头像）
          const senderKey =
            message.senderId ??
            (message.sender === "mobile" ? (deco?.peer?.user_id ?? "mobile") : message.sender);
          const avatarMedia = avatars[senderKey];
          const avatarUrl = avatarMedia ? mediaUrl(avatarMedia) : null;
          // 头像按框剪裁：圆形框就剪成圆，方形框就留直角；尺寸缩进框的内圈
          const maskRadius = avatarMaskRadius(doc?.avatar_frame?.mask_shape, 32);
          const coreSize = avatarCoreSize(doc?.avatar_frame, 32);
          // 短消息的气泡至少和头像框一样宽，不然一颗小药丸挨着大框很违和
          const frameDiameter = doc?.avatar_frame
            ? Math.round(32 * doc.avatar_frame.outer_ratio)
            : 44;
          if (kind === "system") {
            return (
              <div key={message.id} style={{ display: "contents" }}>
                {showDay && <div className="day">{day}</div>}
                <div className="msg-row system">
                  <div className="bubble system">{message.payload.text}</div>
                </div>
              </div>
            );
          }
          const freshIndex = freshIds.indexOf(message.id);
          const entering = freshIndex >= 0 && message.sender !== "pc";
          const picked = selecting && (selected?.has(message.id) ?? false);
          return (
            <div key={message.id} style={{ display: "contents" }}>
              {showDay && <div className="day">{day}</div>}
              <div
                className={
                  "msg-row" +
                  (mine ? " mine" : "") +
                  (message.sender === "dsh" ? " dsh" : "") +
                  (group && !grouped && !mine ? " has-name" : "") +
                  (entering ? " slide-in" : "") +
                  (selecting ? " selecting" : "") +
                  (picked ? " picked" : "")
                }
                data-mid={message.id}
                style={
                  entering
                    ? ({ "--enter-delay": Math.min(freshIndex, 5) * 45 + "ms" } as React.CSSProperties)
                    : undefined
                }
              >
                {selecting && (
                  <button
                    type="button"
                    className={"sel-box" + (picked ? " on" : "")}
                    title={picked ? "取消选择" : "选择这条"}
                    onClick={(event) => onToggleSelect?.(message.id, event.shiftKey)}
                  >
                    {picked ? <CheckIcon size={13} /> : null}
                  </button>
                )}
                <FramedAvatar doc={doc} size={32} base={base}>
                  <AvatarPhoto
                    url={avatarUrl ?? ""}
                    className="avatar avatar-photo"
                    style={{
                      width: coreSize,
                      height: coreSize,
                      borderRadius: maskRadius,
                      objectFit: "cover",
                    }}
                    fallback={
                      <div
                        className={"avatar" + (message.sender === "dsh" ? " ai" : "")}
                        style={{
                          width: coreSize,
                          height: coreSize,
                          borderRadius: maskRadius,
                          fontSize: 14,
                        }}
                      >
                        {message.sender === "dsh" ? <WhaleLogo size={19} /> : mine ? <LaptopIcon size={18} /> : <SmartphoneIcon size={18} />}
                      </div>
                    }
                  />
                  <PendantLayer pendants={doc?.pendants ?? []} scope="avatar" base={base} />
                </FramedAvatar>
                <div
                  className="msg-col"
                  style={
                    kind === "image" || kind === "video" || kind === "sticker"
                      ? { width: "fit-content", maxWidth: "100%" }
                      : undefined
                  }
                >
                  {group && !grouped && !mine && (
                    <div className="msg-sender">
                      {message.sender === "dsh" ? "大肥鱼" : message.sender === "mobile" ? "手机" : "电脑"}
                    </div>
                  )}
                  {message.reasoning ? <Reasoning text={message.reasoning} /> : null}
                  {message.replyTo
                    ? (() => {
                        const source = messages.find((item) => item.id === message.replyTo);
                        if (!source) return null;
                        return (
                          <div className="quote-inline">
                            <strong>{source.sender === "pc" ? "我" : source.sender === "dsh" ? "大肥鱼" : "手机"}</strong>
                            ：{(source.payload?.text ?? "[非文本]").slice(0, 40)}
                          </div>
                        );
                      })()
                    : null}
                  <div
                    className="bubble-wrap"
                    onPointerDown={(event) => {
                      if (selecting || event.button !== 0) return;
                      longPressed.current = false;
                      cancelLongPress();
                      longPressOrigin.current = { x: event.clientX, y: event.clientY };
                      longPressTimer.current = window.setTimeout(() => {
                        longPressTimer.current = null;
                        longPressed.current = true;
                        onSelectStart?.(message.id);
                      }, 480);
                    }}
                    onPointerMove={(event) => {
                      const origin = longPressOrigin.current;
                      if (!origin || !longPressTimer.current) return;
                      if (Math.abs(event.clientX - origin.x) > 8 || Math.abs(event.clientY - origin.y) > 8) {
                        cancelLongPress();
                      }
                    }}
                    onPointerUp={cancelLongPress}
                    onPointerLeave={cancelLongPress}
                    onClickCapture={(event) => {
                      // 长按刚进多选：这一下 click 是长按的尾巴，别再切回去
                      if (longPressed.current) {
                        longPressed.current = false;
                        event.preventDefault();
                        event.stopPropagation();
                        return;
                      }
                      if (!selecting) return;
                      event.preventDefault();
                      event.stopPropagation();
                      onToggleSelect?.(message.id, event.shiftKey);
                    }}
                    onContextMenu={(event) => {
                      event.preventDefault();
                      if (selecting) {
                        onToggleSelect?.(message.id, event.shiftKey);
                        return;
                      }
                      // 有菜单就给菜单（引用/编辑/复制/删除），没有就退回右键引用
                      if (onMenu) onMenu(message, { x: event.clientX, y: event.clientY });
                      else onReply?.(message);
                    }}
                    title="右键引用这条消息"
                    style={{ alignSelf: mine ? "flex-end" : "flex-start", maxWidth: "100%" }}>
                    {kind === "image" || kind === "video" || kind === "sticker" ? (
                      <div className="media-plain">{bubbleInner(message, setPreview, stickerIds)}</div>
                    ) : (
                      <DecoBubble
                        doc={doc}
                        mine={mine}
                        dark={dark}
                        base={base}
                        style={{ minWidth: frameDiameter }}
                      >
                        {bubbleInner(message, setPreview, stickerIds)}
                      </DecoBubble>
                    )}
                    <PendantLayer pendants={doc?.pendants ?? []} scope="bubble" base={base} />
                  </div>
                  {message.editedAt ? <div className="edited-tag">已编辑</div> : null}
                  <div className="msg-meta">
                    <span>{hourMinute(message.ts)}</span>
                    {mine && <span>{statusMark(message)}</span>}
                    {mine && kind === "text" && onEdit ? (
                      <button
                        className="icon-btn"
                        style={{ width: 20, height: 20 }}
                        title="编辑这条消息"
                        onClick={() => onEdit(message)}
                      >
                        <PencilIcon size={12} />
                      </button>
                    ) : null}
                    <button
                      className="icon-btn"
                      style={{ width: 20, height: 20 }}
                      title="删除消息"
                      onClick={() => onDelete(message.id)}
                    >
                      <TrashIcon size={12} />
                    </button>
                  </div>
                </div>
              </div>
            </div>
          );
        })}
        {failed.map((item) => (
          <div className="msg-row mine" key={item.id}>
            <div className="avatar" style={{ width: 32, height: 32, borderRadius: 11 }}>
              <LaptopIcon size={16} />
            </div>
            <div className="msg-col">
              <div className="bubble" style={{ opacity: 0.65 }}>{item.text}</div>
              <div className="msg-meta" style={{ opacity: 1 }}>
                <span style={{ color: "var(--danger)" }}>发送失败</span>
                <button className="btn" style={{ padding: "2px 8px", fontSize: 11 }} onClick={() => onRetry?.(item)}>
                  重发
                </button>
              </div>
            </div>
          </div>
        ))}
        {typing && (
          <div className="typing-row">
            <span className="dot-typing"><i /><i /><i /></span>
            <span>对方正在输入…</span>
          </div>
        )}
      </div>

      <div className="scroll-thumb" ref={scroller.barRef} />
      {preview && (
        <div className="backdrop" onClick={() => setPreview(null)} style={{ cursor: "zoom-out" }}>
          <img loading="lazy" decoding="async" src={preview} alt="" style={{ maxWidth: "90vw", maxHeight: "88vh", borderRadius: 14 }} />
        </div>
      )}
    </div>
  );
}
