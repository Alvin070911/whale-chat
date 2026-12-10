import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, mediaUrl, setApiBase, subscribe , setApiToken } from "./api";
import type { ConversationInfo, Health, PairingState, Prefs, State, TaskInfo, WhaleMessage } from "./types";
import { Shell, type Tab } from "./components/Shell";
import { ContactList, ConversationList, MeEntries, MomentDetail, MomentList } from "./components/Panes";
import QRCode from "qrcode";
import SpaceView, { NotifyPanel } from "./components/SpaceView";
import SpaceHome from "./components/SpaceHome";
import DiaryPage, { DiaryIndex } from "./components/DiaryPage";
import MessageList from "./components/MessageList";
import Composer from "./components/Composer";
import { TaskBar } from "./components/TaskBar";
import { ChatBackground } from "./deco/ChatBackground";
import { normalizeDecoDoc, type DecoCatalog, type DecorationDoc, type DecoSelection } from "./deco/model";
import { avatarOwnerOf, avatarUrlOf, cropSquareJpeg } from "./deco/avatar";
import { AvatarPhoto } from "./deco/AvatarPhoto";
import { PersonaDialog } from "./components/PersonaDialog";
import { setMotionPref, useReducedMotion } from "./motion";
import PairingDialog from "./components/PairingDialog";
import SettingsDialog from "./components/SettingsDialog";
import ConversationDialog from "./components/ConversationDialog";
import { ChatIcon, CheckAllIcon, ChevronLeft, CloseIcon, ContactsIcon, DownloadIcon, PencilIcon, QrIcon, SearchIcon, SettingsIcon, TrashIcon, UserIcon } from "./Icons";
import { chatToImage, chatToMarkdown } from "./export";
import { WhaleLogo } from "./Icons";
import { previewText } from "./format";
import { ConfirmHost } from "./confirm";

/** 把命中的关键词包成高亮片段。 */
function highlight(text: string, query: string): React.ReactNode {
  const needle = query.trim();
  if (!needle) return text;
  const lower = text.toLowerCase();
  const target = needle.toLowerCase();
  const parts: React.ReactNode[] = [];
  let index = 0;
  let hit = lower.indexOf(target);
  let key = 0;
  while (hit >= 0) {
    if (hit > index) parts.push(text.slice(index, hit));
    parts.push(
      <mark key={key++} className="search-mark">
        {text.slice(hit, hit + needle.length)}
      </mark>,
    );
    index = hit + needle.length;
    hit = lower.indexOf(target, index);
  }
  if (index < text.length) parts.push(text.slice(index));
  return parts.length ? parts : text;
}


type Dialog = "pair" | "settings" | "new" | null;

export default function App() {
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [health, setHealth] = useState<Health | null>(null);
  const [conversations, setConversations] = useState<ConversationInfo[]>([]);
  const [messages, setMessages] = useState<WhaleMessage[]>([]);
  /** 日记页：左边点日期，右边定位那一天 */
  const [diaryDate, setDiaryDate] = useState<string | null>(null);
  const [latest, setLatest] = useState<Record<string, WhaleMessage>>({});
  /** 删消息后合并刷新状态，别一条一个请求 */
  const deleteTimer = useRef<number | null>(null);
  const [typing, setTyping] = useState(false);
  const [prefs, setPrefs] = useState<Prefs>({});
  const [pairing, setPairing] = useState<PairingState | null>(null);
  const [unreadByChat, setUnreadByChat] = useState<Record<string, number>>({});
  const [failedSends, setFailedSends] = useState<{ id: string; chatId: string; text: string }[]>([]);
  const [dshPlugin, setDshPlugin] = useState<{ installed: boolean; enabled: boolean } | null>(null);
  const [pluginBannerDismissed, setPluginBannerDismissed] = useState(false);
  const [shotTab, setShotTab] = useState<"look" | "deco" | "ai" | "notify" | undefined>(undefined);
  const [pluginInstalling, setPluginInstalling] = useState(false);
  const [active, setActive] = useState("chat");
  useEffect(() => {
    const root = document.documentElement;
    if (prefs.imageMaxWidth) root.style.setProperty("--image-max-width", prefs.imageMaxWidth + "px");
    if (prefs.stickerSize) root.style.setProperty("--sticker-size", prefs.stickerSize + "px");
    if (prefs.spaceImageMax) root.style.setProperty("--space-image-max", prefs.spaceImageMax + "px");
  }, [prefs.imageMaxWidth, prefs.stickerSize]);
  useEffect(() => {
    const onChange = (event: Event) => {
      const detail = (event as CustomEvent).detail as Prefs | undefined;
      if (detail) setPrefs(detail);
    };
    window.addEventListener("whale:prefs", onChange);
    return () => window.removeEventListener("whale:prefs", onChange);
  }, []);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [personaFor, setPersonaFor] = useState<string | null>(null);
  const [personaOpen, setPersonaOpen] = useState(false);
  const [spaceOpen, setSpaceOpen] = useState(false);
  const [tab, setTab] = useState<Tab>("chat");
  const [contactId, setContactId] = useState<string | null>(null);
  const [momentId, setMomentId] = useState<string | null>(null);
  const [spacePage, setSpacePage] = useState<"moments" | "album" | "guestbook" | "notify" | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [version, setVersion] = useState("0.2.0");
  const [pinned, setPinned] = useState<string[]>(() => {
    try {
      return JSON.parse(localStorage.getItem("whale.pinned") ?? "[]") as string[];
    } catch {
      return [];
    }
  });
  const [muted, setMuted] = useState<string[]>(() => {
    try {
      return JSON.parse(localStorage.getItem("whale.muted") ?? "[]") as string[];
    } catch {
      return [];
    }
  });
  const [menu, setMenu] = useState<{ x: number; y: number; chatId: string } | null>(null);
  const [myQr, setMyQr] = useState<string | null>(null);
  const [nickname, setNickname] = useState(() => localStorage.getItem("whale.nickname") ?? "我");
  const [signature, setSignature] = useState(() => localStorage.getItem("whale.signature") ?? "");
  const [profileEditing, setProfileEditing] = useState(false);
  const [groupFor, setGroupFor] = useState<string | null>(null);
  const [groupMembers, setGroupMembers] = useState<string[]>([]);
  const [deviceList, setDeviceList] = useState<{ deviceId: string; name: string; pairedAt: number; online: boolean }[]>([]);
  const [trayMuted, setTrayMuted] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [deco, setDeco] = useState<{
    self: DecorationDoc | null;
    peer: DecorationDoc | null;
    byUser: Record<string, DecorationDoc | null>;
  }>({ self: null, peer: null, byUser: {} });
  const [avatars, setAvatars] = useState<Record<string, string>>({});
  const peerUserId = deco.peer?.user_id ?? null;
  const avatarFor = (item: { kind: ConversationInfo["kind"] }) =>
    avatarUrlOf(avatarOwnerOf(item, peerUserId), avatars);
  const [decoCatalog, setDecoCatalog] = useState<DecoCatalog | null>(null);
  const [decoSelection, setDecoSelection] = useState<DecoSelection | null>(null);
  const [flyTarget, setFlyTarget] = useState<{ id: string; from: { x: number; y: number } } | null>(null);
  const pendingFly = useRef<{ x: number; y: number } | null>(null);
  const shrunkRef = useRef<Set<string>>(new Set());
  const reducedMotion = useReducedMotion();
  const [replyTo, setReplyTo] = useState<{ id: string; who: string; text: string } | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  /** 多选删除：进模式后点气泡勾选，底部条一次删掉 */
  const [selecting, setSelecting] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  /** Shift 连选的锚点：上一次点过的那条 */
  const lastPickedRef = useRef<string | null>(null);
  /** 导出聊天记录的小菜单 */
  const [exportOpen, setExportOpen] = useState(false);
  /** 从搜索结果点进来时要定位并闪一下的那条消息 */
  const [focusId, setFocusId] = useState<string | null>(null);
  /** 正在编辑的消息 */
  const [editTarget, setEditTarget] = useState<WhaleMessage | null>(null);
  const [editDraft, setEditDraft] = useState("");
  /** 右键菜单 */
  const [msgMenu, setMsgMenu] = useState<{ message: WhaleMessage; x: number; y: number } | null>(null);
  /** 自绘确认框（原生 confirm 在 Electron 里不一定弹） */
  const [confirmAsk, setConfirmAsk] = useState<{
    title: string;
    text: string;
    okText?: string;
    onOk: () => void;
  } | null>(null);
  const composerMembers = useMemo(() => {
    const list = [
      { id: "pc", label: "电脑" },
      { id: "dsh", label: "大肥鱼" },
    ];
    for (const device of deviceList) {
      list.push({ id: device.deviceId, label: device.name || "手机" });
    }
    // 群聊只提示本群成员
    const current = conversations.find((item) => item.id === active) as
      | { kind?: string; members?: string[] }
      | undefined;
    if (current?.kind === "group" && current.members?.length) {
      return list.filter((item) => current.members!.includes(item.id));
    }
    return list;
  }, [deviceList, conversations, active]);
  const [searchResults, setSearchResults] = useState<WhaleMessage[] | null>(null);
  const [newTitle, setNewTitle] = useState("");
  const [newRole, setNewRole] = useState("");
  const [newKind, setNewKind] = useState<"ai" | "group">("ai");
  const [announceFor, setAnnounceFor] = useState<string | null>(null);
  const [announceDismissed, setAnnounceDismissed] = useState<Record<string, string>>(() => {
    try {
      return JSON.parse(localStorage.getItem("whale.announce.dismissed") ?? "{}") as Record<string, string>;
    } catch {
      return {};
    }
  });
  const [stickerIds, setStickerIds] = useState<Set<string>>(new Set());
  /** 表情包增删后 +1，输入框面板会跟着重拉 */
  const [stickerVersion, setStickerVersion] = useState(0);
  const handleStickersChanged = useCallback(() => {
    setStickerVersion((value) => value + 1);
    // 只加不减：删掉的表情包，历史消息还要照常按表情包渲染
    api
      .stickers()
      .then((list) =>
        setStickerIds((current) => new Set([...current, ...list.map((item) => item.mediaId)])),
      )
      .catch(() => undefined);
  }, []);
  useEffect(() => {
    api
      .stickers()
      .then((list) => setStickerIds(new Set(list.map((item) => item.mediaId))))
      .catch(() => undefined);
  }, []);
  const [announceDraft, setAnnounceDraft] = useState("");

  const activeRef = useRef("chat");
  const toastTimer = useRef<number | null>(null);

  /** 刚删掉一批消息：10 秒内可以在消息列表下方点「撤销」 */
  const [recentDelete, setRecentDelete] = useState<{ ids: string[]; text: string } | null>(null);
  const recentDeleteTimer = useRef<number | null>(null);

  const showToast = useCallback((text: string) => {
    setToast(text);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 2600);
  }, []);

  const showUndoBar = useCallback((ids: string[], text: string) => {
    setRecentDelete({ ids, text });
    if (recentDeleteTimer.current) window.clearTimeout(recentDeleteTimer.current);
    recentDeleteTimer.current = window.setTimeout(() => setRecentDelete(null), 10_000);
  }, []);

  const [tasks, setTasks] = useState<TaskInfo[]>([]);

  const applySnapshot = useCallback((snapshot: State) => {
    setTasks(snapshot.tasks ?? []);
    setHealth(snapshot.health);
    setConversations(snapshot.conversations);
    setPrefs(snapshot.prefs ?? {});
    setPairing(snapshot.pairing);
    setUnreadByChat(snapshot.unreadByChat ?? {});
    setTyping(snapshot.typing);
    const map: Record<string, WhaleMessage> = {};
    for (const message of snapshot.messages) map[message.chatId] = message;
    setLatest(map);
  }, []);

  const loadChat = useCallback(async (chatId: string) => {
    const history = await api.history(chatId, 500);
    setMessages(history.messages);
    if (chatId === "chat") {
      const maxSeq = history.messages.reduce((max, item) => Math.max(max, item.seq), 0);
      if (maxSeq > 0) api.read(maxSeq).catch(() => undefined);
    }
  }, []);

  /**
   * 老版本上传的头像可能是几 MB 的原图（手机端会拉十几 MB，桌面端解码也吃力）。
   * 这里发现超过 512KB 的就地重裁成 256 再回写，一次修好，两端都受益。
   */
  const shrinkLegacyAvatars = useCallback(async (current: Record<string, string>) => {
    for (const [owner, mediaId] of Object.entries(current)) {
      if (shrunkRef.current.has(mediaId)) continue;
      shrunkRef.current.add(mediaId);
      try {
        const response = await fetch(mediaUrl(mediaId));
        if (!response.ok) continue;
        const blob = await response.blob();
        if (blob.size <= 512 * 1024) continue;
        const cropped = await cropSquareJpeg(new Uint8Array(await blob.arrayBuffer()));
        const uploaded = await api.upload(cropped, "avatar.jpg", "image/jpeg");
        const result = await api.setAvatar(owner, uploaded.id);
        setAvatars(result.avatars);
      } catch {
        // 压不动就算了，不影响渲染（渲染端会缩略图兜底）
      }
    }
  }, []);

  /** 拉一次装扮（自己 + 对端）以及目录/选择，供设置页和渲染共用。 */
  const loadDeco = useCallback(async () => {
    try {
      const data = await api.deco();
      const byUser: Record<string, DecorationDoc | null> = {};
      for (const [key, value] of Object.entries(data.byUser ?? {})) {
        byUser[key] = normalizeDecoDoc(value);
      }
      setDeco({
        self: normalizeDecoDoc(data.self),
        peer: normalizeDecoDoc(data.peer),
        byUser,
      });
      setAvatars(data.avatars ?? {});
      void shrinkLegacyAvatars(data.avatars ?? {});
      setDecoCatalog(data.catalog);
      setDecoSelection(data.selection);
    } catch {
      // 装扮拉不到不影响聊天（3.6：装扮加载永不允许阻塞消息渲染）
    }
  }, []);

  useEffect(() => {
    // 截图专用：?shot=pair|deco|group|persona|space 直接落到对应界面
    const shot = new URLSearchParams(location.search).get("shot");
    if (shot === "pair") setDialog("pair");
    if (shot === "deco") { setTab("settings"); setShotTab("deco"); }
    if (shot === "group") void selectChat("group:buERwg");
    if (shot === "space") setTab("moments");
    if (shot === "diary") setTab("diary");
  if (shot === "convsettings") setPersonaFor("ai:default");
    if (shot === "persona") setPersonaOpen(true);
    if (shot === "select") setSelecting(true);
    if (shot === "ai") { setTab("settings"); setShotTab("ai"); }
  }, []);

  useEffect(() => {
    window.whale?.apiToken?.().then((token: string) => setApiToken(token ?? "")).catch(() => undefined);

    window.whale?.info().then((info) => setVersion(info.version)).catch(() => undefined);
  }, []);

  useEffect(() => {
    QRCode.toDataURL("whalechat://me", { margin: 1, width: 220, color: { dark: "#1b1d24", light: "#ffffff" } })
      .then(setMyQr)
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    window.whale?.dshPlugin("status")
      .then((result) => {
        if (result?.status) setDshPlugin(result.status);
      })
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    (async () => {
      // 调试用：浏览器里打开 ?api=http://127.0.0.1:47902 可以连到另一台主机实例
      const override = new URLSearchParams(location.search).get("api");
      let base = override && /^http:\/\/127\.0\.0\.1:\d+$/.test(override) ? override : "http://127.0.0.1:47802";
      if (window.whale && !override) {
        try {
          const info = await window.whale.info();
          base = info.apiBase;
        } catch {
          // 用默认端口
        }
      }
      setApiBase(base);
      try {
        void loadDeco();
        const snapshot = await api.state();
        applySnapshot(snapshot);
        const stored = localStorage.getItem("whale.active") ?? "chat";
        const exists = snapshot.conversations.some((item) => item.id === stored);
        const initial = exists ? stored : "chat";
        setActive(initial);
        activeRef.current = initial;
        const history = await api.history(initial, 500);
        setMessages(history.messages);
        setReady(true);
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : "连不上主机服务");
      }
    })();
  }, [applySnapshot]);

  useEffect(() => {
    if (!ready) return;
    return subscribe((event) => {
      const data = event.data as never;
      switch (event.type) {
        case "message": {
          const message = data as unknown as WhaleMessage;
          setLatest((current) => {
            const previous = current[message.chatId];
            if (previous && previous.seq > message.seq) return current;
            return { ...current, [message.chatId]: message };
          });
          if (message.chatId !== activeRef.current && message.sender !== "pc") {
            setUnreadByChat((current) => ({
              ...current,
              [message.chatId]: (current[message.chatId] ?? 0) + 1,
            }));
            // 窗口不在前台或不是当前会话时，弹系统通知
            const mutedChat = (() => {
              try {
                return (JSON.parse(localStorage.getItem("whale.muted") ?? "[]") as string[]).includes(message.chatId);
              } catch {
                return false;
              }
            })();
            if (!trayMuted && !mutedChat) {
              const titleName = message.sender === "dsh" ? "大肥鱼" : "新消息";
              const body =
                message.type === "text"
                  ? (message.payload.text ?? "").slice(0, 60)
                  : message.type === "voice"
                    ? "[语音]"
                    : message.type === "image"
                      ? "[图片]"
                      : "[新消息]";
              void window.whale?.notify({ title: titleName, body, chatId: message.chatId });
            }
          }
          if (message.chatId === activeRef.current && message.sender === "pc") {
            setFailedSends((current) => current.filter((row) => row.text !== message.payload.text));
            const from = pendingFly.current;
            if (from) {
              pendingFly.current = null;
              setFlyTarget({ id: message.id, from });
              window.setTimeout(() => setFlyTarget(null), 900);
            }
          }
          if (message.chatId === activeRef.current) {
            setMessages((current) => {
              const index = current.findIndex((item) => item.id === message.id);
              const next = index >= 0 ? current.map((item, i) => (i === index ? message : item)) : [...current, message];
              next.sort((a, b) => {
                const sa = a.seq === 0 ? Number.MAX_SAFE_INTEGER : a.seq;
                const sb = b.seq === 0 ? Number.MAX_SAFE_INTEGER : b.seq;
                return sa === sb ? a.ts - b.ts : sa - sb;
              });
              return next;
            });
            if (message.sender === "mobile" && message.chatId === "chat") {
              api.read(message.seq).catch(() => undefined);
            }
          }
          break;
        }
        case "ack": {
          const ack = data as unknown as { messageId: string; status: WhaleMessage["status"] };
          setMessages((current) =>
            current.map((item) => (item.id === ack.messageId ? { ...item, status: ack.status } : item)),
          );
          break;
        }
        case "message-delete": {
          const payload = data as unknown as { id: string };
          setMessages((current) => current.filter((item) => item.id !== payload.id));
          setLatest((current) => {
            // 删掉的正好是预览那条：先把预览摘掉，稍后整份状态会重新拉一次
            const stale = Object.keys(current).find((key) => current[key]?.id === payload.id);
            if (!stale) return current;
            const copy = { ...current };
            delete copy[stale];
            return copy;
          });
          if (deleteTimer.current) window.clearTimeout(deleteTimer.current);
          deleteTimer.current = window.setTimeout(() => {
            void api.state().then(applySnapshot).catch(() => undefined);
          }, 260);
          break;
        }
        case "message-edit": {
          const edited = data as unknown as WhaleMessage;
          setMessages((current) => current.map((item) => (item.id === edited.id ? edited : item)));
          setLatest((current) => (current[edited.chatId]?.id === edited.id ? { ...current, [edited.chatId]: edited } : current));
          break;
        }
        case "conversations":
          setConversations((data as unknown as { conversations: ConversationInfo[] }).conversations ?? []);
          break;
        case "status":
          setHealth(data as unknown as Health);
          break;
        case "peer": {
          const payload = data as unknown as { peer: Health["peer"]; phoneOnline: boolean };
          setHealth((current) =>
            current ? { ...current, phoneOnline: payload.phoneOnline, peer: payload.peer } : current,
          );
          break;
        }
        case "typing":
          setTyping(Boolean((data as unknown as { typing: boolean }).typing));
          break;
        case "deco":
          void loadDeco();
          break;
        case "diary":
          setRefreshKey((value) => value + 1);
          break;
        case "task": {
          const payload = data as unknown as { task?: TaskInfo; removed?: string };
          if (payload.removed) {
            setTasks((current) => current.filter((item) => item.id !== payload.removed));
            break;
          }
          if (payload.task) {
            const task = payload.task;
            setTasks((current) => {
              const next = current.filter((item) => item.id !== task.id);
              next.push(task);
              return next;
            });
          }
          break;
        }
        case "pairing":
          setPairing((data as unknown as { pairing: PairingState | null }).pairing);
          break;
        default:
          break;
      }
    });
  }, [ready, showToast]);

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = (prefs.theme as string) === "dark" ? "dark" : "light";
    if (prefs.accent) root.style.setProperty("--accent", String(prefs.accent));
    if (prefs.bubbleRadius) root.style.setProperty("--bubble-radius", Number(prefs.bubbleRadius) + "px");
    if (prefs.fontSize) root.style.setProperty("--font-size", Number(prefs.fontSize) + "px");
    const motionPref = (prefs as { motion?: string }).motion;
    setMotionPref(motionPref === "reduced" ? "reduced" : motionPref === "full" ? "full" : "auto");
  }, [prefs]);

  useEffect(() => {
    if (!searchQuery.trim()) {
      setSearchResults(null);
      return;
    }
    const timer = window.setTimeout(async () => {
      try {
        const result = await api.search(searchQuery.trim());
        setSearchResults(result.messages);
      } catch (error) {
        setSearchResults([]);
        showToast("搜索失败：" + (error instanceof Error ? error.message : String(error)));
      }
    }, 250);
    return () => window.clearTimeout(timer);
  }, [searchQuery, showToast]);

  const conversation = useMemo(
    () => conversations.find((item) => item.id === active) ?? null,
    [conversations, active],
  );

  const selectChat = async (id: string) => {
    if (id === activeRef.current) return;
    setSelecting(false);
    setSelectedIds(new Set());
    setActive(id);
    activeRef.current = id;
    localStorage.setItem("whale.active", id);
    setUnreadByChat((current) => ({ ...current, [id]: 0 }));
    setSearchQuery("");
    try {
      await loadChat(id);
    } catch (cause) {
      showToast(cause instanceof Error ? cause.message : "加载失败");
    }
  };

  useEffect(() => {
    const offNotify = window.whale?.onNotifyOpen((chatId: string) => {
      setTab("chat");
      void selectChat(chatId);
    });
    const offMuted = window.whale?.onTrayMuted((muted: boolean) => setTrayMuted(muted));
    return () => {
      offNotify?.();
      offMuted?.();
    };
  }, [selectChat]);

  // 多选模式下按 Esc 退出
  useEffect(() => {
    if (!selecting) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setSelecting(false);
        setSelectedIds(new Set());
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selecting]);

  const batchDelete = async () => {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) return;
    // 自绘确认框：Electron 里的原生 confirm 在部分会话里根本不弹，点了像没反应
    setConfirmAsk({
      title: "删除消息",
      text: "删除选中的 " + ids.length + " 条消息？删掉之后聊天记录里就没有了。",
      okText: "删除",
      onOk: () => {
        setConfirmAsk(null);
        void runBatchDelete(ids);
      },
    });
  };

  const runBatchDelete = async (ids: string[]) => {
    try {
      const result = await api.batchDelete(ids);
      setMessages((current) => current.filter((item) => !selectedIds.has(item.id)));
      setSelectedIds(new Set());
      setSelecting(false);
      api.state().then(applySnapshot).catch(() => undefined);
      showUndoBar(ids, "已删除 " + (result.removed ?? ids.length) + " 条消息");
    } catch (cause) {
      showToast(cause instanceof Error ? cause.message : "批量删除失败");
    }
  };

  const exportMarkdown = async () => {
    try {
      const text = chatToMarkdown(conversation, messages);
      const data = new TextEncoder().encode(text);
      const saved = await window.whale?.saveFile({
        name: (conversation?.title ?? "聊天") + "-聊天记录.md",
        data,
      });
      showToast(saved ? "已导出 Markdown" : "已取消");
    } catch (error) {
      showToast(error instanceof Error ? error.message : "导出失败");
    }
  };

  const exportImage = async () => {
    try {
      showToast("正在画长图…");
      const data = await chatToImage(conversation, messages);
      const saved = await window.whale?.saveFile({
        name: (conversation?.title ?? "聊天") + "-聊天记录.png",
        data,
      });
      showToast(saved ? "已导出长图" : "已取消");
    } catch (error) {
      showToast(error instanceof Error ? error.message : "导出长图失败");
    }
  };

  const deleteMessage = async (id: string) => {
    try {
      await api.deleteMessage(id);
      setMessages((current) => current.filter((item) => item.id !== id));
      api.state().then(applySnapshot).catch(() => undefined);
      showUndoBar([id], "已删除这条消息");
    } catch (cause) {
      showToast(cause instanceof Error ? cause.message : "删除失败");
    }
  };

;

  if (error) {
    return (
      <div className="empty" style={{ height: "100vh" }}>
        <div>连不上本机的主机服务</div>
        <div style={{ fontSize: 12, opacity: 0.7 }}>{error}</div>
        <button className="btn" onClick={() => location.reload()}>重试</button>
      </div>
    );
  }

  if (!ready) {
    return <div className="empty" style={{ height: "100vh" }}>正在启动鲸聊…</div>;
  }

  const isAI = conversation?.kind === "ai";
  const subtitle = isAI
    ? conversation?.role || "AI 会话"
    : health?.phoneOnline
      ? (health.peer ?? "手机") + " · 已连接"
      : "手机未连接";

  const unreadTotal = Object.values(unreadByChat).reduce((sum, value) => sum + value, 0);

  return (
    <div className="app-root">
      <Shell
        title="鲸聊"
        subtitle={health?.pluginOnline ? "大肥鱼[AI]" : undefined}
        tab={tab}
        onChange={(next) => {
          setTab(next);
          if (next === "contacts" && !contactId) setContactId(active);
        }}
        health={health}
        unread={unreadTotal}
        version={version}
        onAvatar={() => setTab("profile")}
        onPair={() => setDialog("pair")}
        onSettings={() => setTab("settings")}
        list={
          tab === "chat" ? (
            <ConversationList
              conversations={conversations}
              active={active}
              unreadByChat={unreadByChat}
              latest={latest}
              query={searchQuery}
              onQuery={setSearchQuery}
              onSelect={(id: string) => void selectChat(id)}
              onNew={() => setDialog("new")}
              pinned={pinned}
              onContextMenu={(event, id) => {
                event.preventDefault();
                setMenu({ x: event.clientX, y: event.clientY, chatId: id });
              }}
              avatars={avatars}
              peerUserId={peerUserId}
            />
          ) : tab === "contacts" ? (
            <ContactList
              conversations={conversations}
              selected={contactId}
              onSelect={setContactId}
              avatars={avatars}
              peerUserId={peerUserId}
              onOpenChat={(id: string) => {
                setTab("chat");
                void selectChat(id);
              }}
            />
          ) : tab === "moments" ? (
            <MomentList
              onOpenPage={(page) => setSpacePage(page)}
              selected={momentId}
              onSelect={setMomentId}
              refreshKey={refreshKey}
            />
          ) : tab === "diary" ? (
            <DiaryIndex selected={diaryDate} onSelect={setDiaryDate} refreshKey={refreshKey} />
          ) : (
            <MeEntries
              avatarUrl={avatarUrlOf("pc", avatars)}
              nickname={nickname}
              signature={signature}
              onHelp={() => showToast("有问题就在聊天里说")}
              onSettings={() => setTab("settings")}
              onProfile={() => setTab("profile")}
            />
          )
        }
      >
        {tab === "chat" && (
          <div className="chat-surface">
            <ChatBackground doc={deco.self?.chat_background ?? null} />
            <header className="chat-header">
              <AvatarPhoto
                url={avatarUrlOf(isAI ? "dsh" : peerUserId, avatars) ?? ""}
                className="avatar avatar-photo"
                style={{ width: 40, height: 40 }}
                fallback={
                  <div className={"avatar" + (isAI ? " ai" : "")}>{isAI ? <WhaleLogo size={20} /> : <ChatIcon size={18} />}</div>
                }
              />
              <div>
                <div className="chat-title">{conversation?.title ?? "聊天"}</div>
                <div className="chat-sub">
                  <span>{subtitle}</span>
                  {isAI && (
                    <span
                      className={
                        "pill" + (dshPlugin && !dshPlugin.installed ? " warn" : health?.pluginOnline ? " ok" : " warn")
                      }
                    >
                      {dshPlugin && !dshPlugin.installed
                        ? "未安装插件"
                        : health?.pluginOnline
                          ? "插件在线"
                          : dshPlugin?.enabled
                            ? "插件离线"
                            : "缺 DSH 插件"}
                    </span>
                  )}
                  {!isAI && !health?.phoneOnline && <span className="pill warn">离线</span>}
                </div>
              </div>
              <div className="header-actions">
                {!isAI && (
                  <>
                  </>
                )}
                {isAI && conversation && (
                  <button
              className="icon-btn"
              title={conversation.kind === "ai" ? "本对话设置（人设 / 拟人 / 音色）" : "编辑人设"}
              onClick={() => setPersonaFor(conversation.id)}
            >
              <PencilIcon size={16} />
            </button>
                )}
                {isAI && conversation && (
                  <button
                    className="icon-btn"
                    title="删除这个会话"
                    onClick={async () => {
                      await api.deleteConversation(conversation.id);
                      await selectChat("chat");
                    }}
                  >
                    <TrashIcon size={16} />
                  </button>
                )}
                {conversation?.kind === "group" && (
                  <button
                    className="icon-btn"
                    title="群公告"
                    onClick={() => {
                      setAnnounceDraft((conversation as { announce?: string }).announce ?? "");
                      setAnnounceFor(conversation.id);
                    }}
                  >
                    <PencilIcon size={16} />
                  </button>
                )}
                {conversation?.kind === "group" && (
                  <button
                    className="icon-btn"
                    title="群成员"
                    onClick={async () => {
                      setGroupFor(conversation.id);
                      setGroupMembers(conversation.members ?? []);
                      try {
                        const result = await api.devices();
                        setDeviceList(result.devices);
                      } catch {
                        setDeviceList([]);
                      }
                    }}
                  >
                    <ContactsIcon size={17} />
                  </button>
                )}
                <button
                  className={"icon-btn" + (selecting ? " active" : "")}
                  title={selecting ? "退出多选" : "多选删除消息"}
                  onClick={() => {
                    setSelecting((current) => !current);
                    setSelectedIds(new Set());
                  }}
                >
                  <CheckAllIcon size={17} />
                </button>
                <button className="icon-btn" title="导出聊天记录" onClick={() => setExportOpen(true)}>
                  <DownloadIcon size={17} />
                </button>
                <button className="icon-btn" title="配对手机" onClick={() => setDialog("pair")}><QrIcon size={17} /></button>
                <button className="icon-btn" title="设置" onClick={() => setTab("settings")}><SettingsIcon size={17} /></button>
              </div>
            </header>

            {(() => {
              const current = conversations.find((item) => item.id === active) as { kind?: string; announce?: string } | undefined;
              const text = current?.announce ?? "";
              if (current?.kind !== "group" || !text) return null;
              // 点过「知道了」就不再显示，除非公告内容变了
              if (announceDismissed[active] === text) return null;
              return (
                <div
                  className="group-announce-bar"
                  onClick={() => {
                    setAnnounceDraft(text);
                    setAnnounceFor(active);
                  }}
                  title="点击编辑群公告"
                >
                  <span className="group-announce-tag">公告</span>
                  <span className="group-announce-text">{text}</span>
                  <button
                    className="group-announce-ok"
                    onClick={(event) => {
                      event.stopPropagation();
                      const next = { ...announceDismissed, [active]: text };
                      setAnnounceDismissed(next);
                      try {
                        localStorage.setItem("whale.announce.dismissed", JSON.stringify(next));
                      } catch {
                        // 存不了就本次有效
                      }
                    }}
                  >
                    知道了
                  </button>
                </div>
              );
            })()}
            {conversation?.kind === "ai" && dshPlugin && !dshPlugin.installed && (
              <div className="plugin-banner">
                <span className="plugin-banner-text">要安装插件（DeepSeek Harness）</span>
                <button
                  className="plugin-banner-btn"
                  disabled={pluginInstalling}
                  onClick={async () => {
                    setPluginInstalling(true);
                    try {
                      await window.whale?.dshPlugin("install");
                      const result = await window.whale?.dshPlugin("status");
                      if (result?.status) setDshPlugin(result.status);
                      showToast("插件已安装，重启 DSH Desktop 后生效");
                    } catch (error) {
                      showToast("安装失败：" + (error instanceof Error ? error.message : String(error)));
                    } finally {
                      setPluginInstalling(false);
                    }
                  }}
                >
                  {pluginInstalling ? "安装中…" : "安装"}
                </button>
              </div>
            )}
            <MessageList
              focusId={focusId}
              onFocusDone={() => setFocusId(null)}
              onEdit={(item) => {
                setEditTarget(item);
                setEditDraft(item.payload?.text ?? "");
              }}
              onMenu={(item, at) => setMsgMenu({ message: item, x: at.x, y: at.y })}
              selecting={selecting}
              selected={selectedIds}
              onSelectStart={(id) => {
                setSelecting(true);
                setSelectedIds(new Set([id]));
                lastPickedRef.current = id;
              }}
              onToggleSelect={(id, shift) =>
                setSelectedIds((current) => {
                  const next = new Set(current);
                  const anchor = lastPickedRef.current;
                  if (shift && anchor && anchor !== id) {
                    const from = messages.findIndex((item) => item.id === anchor);
                    const to = messages.findIndex((item) => item.id === id);
                    if (from >= 0 && to >= 0) {
                      const start = Math.min(from, to);
                      const end = Math.max(from, to);
                      for (let index = start; index <= end; index += 1) next.add(messages[index].id);
                      return next;
                    }
                  }
                  if (next.has(id)) next.delete(id);
                  else next.add(id);
                  lastPickedRef.current = id;
                  return next;
                })
              }
            onReply={(item) => setReplyTo({ id: item.id, who: item.sender === "pc" ? "我" : item.sender === "dsh" ? "大肥鱼" : "手机", text: item.payload?.text ?? "[非文本]" })}
              chatId={active}
              deco={deco}
              avatars={avatars}
              dark={(prefs.theme as string) !== "light"}
              flyId={flyTarget?.id ?? null}
              flyFrom={flyTarget?.from ?? null}
              messages={messages}
              typing={typing}
              failed={failedSends.filter((item) => item.chatId === active)}
              group={conversation?.kind === "group"}
              onDelete={(id) => void deleteMessage(id)}
              onRetry={async (item) => {
                try {
                  await api.send(item.text, item.chatId);
                  setFailedSends((current) => current.filter((row) => row.id !== item.id));
                } catch (error) {
                  showToast(error instanceof Error ? error.message : "还是没发出去");
                }
              }}
            />

            {!selecting && recentDelete && (
              <div className="select-bar undo-bar">
                <span className="select-count">{recentDelete.text}</span>
                <button
                  className="btn"
                  onClick={() => {
                    const ids = recentDelete.ids;
                    setRecentDelete(null);
                    void api
                      .undoDelete(ids)
                      .then(async (restored) => {
                        await loadChat(activeRef.current);
                        api.state().then(applySnapshot).catch(() => undefined);
                        showToast(restored.restored > 0 ? "已撤销，消息回来了" : "撤销失败：太晚了");
                      })
                      .catch((error) => showToast(error instanceof Error ? error.message : "撤销失败"));
                  }}
                >
                  撤销
                </button>
                <button className="btn" onClick={() => setRecentDelete(null)}>
                  关闭
                </button>
              </div>
            )}
            {selecting && (
              <div className="select-bar">
                <span className="select-count">
                  已选 {selectedIds.size} 条 · Shift 点选连选一段，Esc 退出
                </span>
                <button
                  className="btn"
                  onClick={() =>
                    setSelectedIds(new Set(messages.map((item) => item.id)))
                  }
                >
                  全选
                </button>
                <button className="btn" onClick={() => setSelectedIds(new Set())}>清空</button>
                <button className="btn danger" disabled={selectedIds.size === 0} onClick={() => void batchDelete()}>
                  删除
                </button>
                <button
                  className="btn"
                  onClick={() => {
                    setSelecting(false);
                    setSelectedIds(new Set());
                  }}
                >
                  取消
                </button>
              </div>
            )}
            <TaskBar tasks={tasks.filter((task) => task.chatId === active)} />
            <Composer
              members={composerMembers}
              chatId={active}
              stickerVersion={stickerVersion}
              onStickersChanged={handleStickersChanged}
              replyTo={replyTo}
              onCancelReply={() => setReplyTo(null)}
              onSent={(from) => {
                if (reducedMotion || !from) return;
                pendingFly.current = from;
              }}
              onToast={showToast}
              onSendFailed={(text) =>
                setFailedSends((current) => [
                  ...current,
                  { id: "f_" + Math.random().toString(36).slice(2), chatId: active, text },
                ])
              }
            />
          </div>
        )}

        {tab === "contacts" && (
          <div className="profile-pane">
            {(() => {
              const target = conversations.find((item) => item.id === contactId);
              if (!target) return <div className="empty-hint">从左侧选择一位联系人</div>;
              const whaleId = "whale_" + target.id.replace(/[^a-z0-9]/gi, "").slice(0, 6);
              return (
                <>
                  <div className="profile-head">
                    <AvatarPhoto
                      url={avatarFor(target) ?? ""}
                      className="avatar big avatar-photo"
                      fallback={
                        <div className={"avatar big" + (target.kind === "ai" ? " ai" : "")}>
                          {target.kind === "ai" ? <WhaleLogo size={26} /> : <ChatIcon size={24} />}
                        </div>
                      }
                    />
                    <div>
                      <div className="profile-name">
                        {target.title}
                        {target.kind === "ai" && <span className="conv-tag">AI</span>}
                      </div>
                      <div className="profile-sub">鲸聊号：{whaleId}</div>
                      <div className="profile-sub">{target.role || "这个局域网里的联系人"}</div>
                    </div>
                  </div>
                  <div className="profile-actions">
                    <button
                      className="btn primary"
                      onClick={() => {
                        setTab("chat");
                        void selectChat(target.id);
                      }}
                    >
                      发消息
                    </button>
                  </div>
                  <div className="profile-rows">
                    <div><span>备注名</span><strong>{target.title}</strong></div>
                    <div><span>来源</span><strong>局域网直连</strong></div>
                    <div><span>类型</span><strong>{target.kind === "ai" ? "AI 会话" : "本机"}</strong></div>
                  </div>
                </>
              );
            })()}
          </div>
        )}

        {tab === "diary" && (
          <DiaryPage
            refreshKey={refreshKey}
            selected={diaryDate}
            onSelect={setDiaryDate}
            onToast={showToast}
          />
        )}

        {tab === "moments" && (
          spacePage ? (
            <div className="space-page">
              <div className="space-page-head">
                <button className="icon-btn" title="返回" onClick={() => setSpacePage(null)}><ChevronLeft size={16} /></button>
                <span>
                  {spacePage === "moments" ? "说说" : spacePage === "album" ? "相册" : spacePage === "guestbook" ? "留言" : "信息"}
                </span>
              </div>
              <div className="space-page-body">
                {spacePage === "notify" ? (
                  <NotifyPanel refreshKey={refreshKey} />
                ) : (
                  <SpaceView
                    prefs={prefs}
                    onPrefs={setPrefs}
                    onToast={showToast}
                    onClose={() => setSpacePage(null)}
                    initialTab={spacePage}
                    chrome={false}
                  />
                )}
              </div>
            </div>
          ) : momentId ? (
            <div className="profile-pane">
              <MomentDetail momentId={momentId} onChanged={() => setRefreshKey((value) => value + 1)} />
            </div>
          ) : (
            <SpaceHome
              onToast={showToast}
              onOpenSettings={() => setTab("settings")}
              prefs={prefs as Record<string, unknown>}
              onPrefs={(next) => setPrefs(next as typeof prefs)}
            />
          )
        )}

        {tab === "profile" && (
          <div className="profile-pane">
            <div className="profile-hero">
              <div className="avatar huge ai"><WhaleLogo size={44} /></div>
              <div className="profile-hero-main">
                <div className="profile-name big">{nickname || "我"}</div>
                <div className="profile-sub">鲸聊号：whale_local</div>
                <div className="profile-sub">{signature || "还没有签名"}</div>
              </div>
              {myQr && (
                <div className="me-qr">
                  <img src={myQr} alt="我的二维码" />
                  <div className="profile-sub" style={{ textAlign: "center" }}>扫我加好友</div>
                </div>
              )}
            </div>

            {profileEditing ? (
              <div className="profile-edit">
                <div className="field">
                  <label>昵称</label>
                  <input value={nickname} onChange={(event) => setNickname(event.target.value)} placeholder="起个名字" />
                </div>
                <div className="field">
                  <label>个性签名</label>
                  <input value={signature} onChange={(event) => setSignature(event.target.value)} placeholder="说一句" />
                </div>
                <div className="row" style={{ gap: 8, marginTop: 8 }}>
                  <button
                    className="btn primary"
                    onClick={() => {
                      localStorage.setItem("whale.nickname", nickname);
                      localStorage.setItem("whale.signature", signature);
                      setProfileEditing(false);
                      showToast("已保存");
                    }}
                  >
                    保存
                  </button>
                  <button className="btn" onClick={() => setProfileEditing(false)}>取消</button>
                </div>
              </div>
            ) : (
              <div className="profile-actions">
                <button className="btn primary" onClick={() => setProfileEditing(true)}>编辑资料</button>
                <button className="btn" onClick={() => setDialog("pair")}>配对手机</button>
                <button className="btn" onClick={() => setTab("settings")}>设置</button>
              </div>
            )}

            <div className="profile-rows">
              <div><span>设备</span><strong>{String(prefs.deviceName ?? "这台电脑")}</strong></div>
              <div><span>手机</span><strong>{health?.phoneOnline ? "已连接" : "未连接"}</strong></div>
            </div>
          </div>
        )}

        {tab === "settings" && (
          <SettingsDialog
            inline
            initialTab={shotTab}
            health={health}
            prefs={prefs}
            onClose={() => setTab("chat")}
            onPrefs={setPrefs}
            onToast={showToast}
            onEditPersona={() => setPersonaOpen(true)}
            onStickersChanged={handleStickersChanged}
          />
        )}

        {tab === "me" && (
          <div className="profile-pane">
            <div className="settings-title">设置</div>
            <div className="settings-group">
              <div className="settings-group-title">通用</div>
              <div className="settings-row" onClick={() => setTab("settings")}>
                <span>外观与主题</span><em>›</em>
              </div>
              <div className="settings-row" onClick={() => setTab("settings")}>
                <span>开机自启 / 托盘</span><em>›</em>
              </div>
              <div className="settings-row" onClick={() => setTab("settings")}>
                <span>通知与免打扰</span><em>›</em>
              </div>
            </div>
            <div className="settings-group">
              <div className="settings-group-title">账号</div>
              <div className="settings-row" onClick={() => setTab("profile")}>
                <span>我的资料</span><em>›</em>
              </div>
              <div className="settings-row" onClick={() => setDialog("pair")}>
                <span>配对手机</span><em>›</em>
              </div>
              <div className="settings-row" onClick={() => setTab("settings")}>
                <span>解除配对</span><em>›</em>
              </div>
            </div>
          </div>
        )}
      </Shell>

      {groupFor && (
        <div className="backdrop" onClick={() => setGroupFor(null)}>
          <div className="dialog" onClick={(event) => event.stopPropagation()}>
            <div className="dialog-head">
              <ContactsIcon size={16} />
              <div className="dialog-title">群成员</div>
              <button className="icon-btn" style={{ marginLeft: "auto" }} onClick={() => setGroupFor(null)}>
                <CloseIcon size={16} />
              </button>
            </div>
            <div className="dialog-body">
              <div className="member-row fixed">
                <span>这台电脑</span>
                <span className="hint">群主</span>
              </div>
              <div className="member-row">
                <span>大肥鱼（AI）</span>
                <button
                  className={"switch" + (groupMembers.includes("dsh") ? " on" : "")}
                  aria-label="大肥鱼"
                  onClick={() =>
                    setGroupMembers((current) =>
                      current.includes("dsh") ? current.filter((id) => id !== "dsh") : [...current, "dsh"],
                    )
                  }
                />
              </div>
              {deviceList.map((device) => (
                <div className="member-row" key={device.deviceId}>
                  <span>
                    {device.name}
                    {device.online ? "" : "（离线）"}
                  </span>
                  <button
                    className={"switch" + (groupMembers.includes(device.deviceId) ? " on" : "")}
                    aria-label={device.name}
                    onClick={() =>
                      setGroupMembers((current) =>
                        current.includes(device.deviceId)
                          ? current.filter((id) => id !== device.deviceId)
                          : [...current, device.deviceId],
                      )
                    }
                  />
                </div>
              ))}
              {deviceList.length === 0 && <div className="hint" style={{ textAlign: "left" }}>还没有配对设备</div>}
            </div>
            <div className="dialog-foot">
              <button className="btn" onClick={() => setGroupFor(null)}>取消</button>
              <button
                className="btn primary"
                onClick={async () => {
                  try {
                    const members = Array.from(new Set(["pc", ...groupMembers.filter((id) => id !== "pc")]));
                    const result = await api.patchConversation(groupFor, { members });
                    setConversations((current) =>
                      current.map((item) => (item.id === result.conversation.id ? result.conversation : item)),
                    );
                    setGroupFor(null);
                    showToast("群成员已更新");
                  } catch (cause) {
                    showToast(cause instanceof Error ? cause.message : "保存失败");
                  }
                }}
              >
                保存
              </button>
            </div>
          </div>
        </div>
      )}

      {menu && (
        <>
          <div className="menu-backdrop" onClick={() => setMenu(null)} onContextMenu={(event) => event.preventDefault()} />
          <div className="context-menu" style={{ left: menu.x, top: menu.y }}>
            <button
              onClick={() => {
                setPinned((current) => {
                  const next = current.includes(menu.chatId)
                    ? current.filter((id) => id !== menu.chatId)
                    : [...current, menu.chatId];
                  localStorage.setItem("whale.pinned", JSON.stringify(next));
                  return next;
                });
                setMenu(null);
              }}
            >
              {pinned.includes(menu.chatId) ? "取消置顶" : "置顶会话"}
            </button>
            <button
              onClick={() => {
                setMuted((current) => {
                  const next = current.includes(menu.chatId)
                    ? current.filter((id) => id !== menu.chatId)
                    : [...current, menu.chatId];
                  localStorage.setItem("whale.muted", JSON.stringify(next));
                  return next;
                });
                setMenu(null);
              }}
            >
              {muted.includes(menu.chatId) ? "取消免打扰" : "消息免打扰"}
            </button>
            <button
              onClick={() => {
                setUnreadByChat((current) => ({ ...current, [menu.chatId]: (current[menu.chatId] ?? 0) + 1 }));
                setMenu(null);
              }}
            >
              标记未读
            </button>
            <button
              className="danger"
              onClick={async () => {
                const id = menu.chatId;
                setMenu(null);
                await api.deleteConversation(id);
                await selectChat("chat");
              }}
            >
              删除会话
            </button>
          </div>
        </>
      )}

      {dialog === "pair" && (
        <PairingDialog
          health={health}
          onClose={() => setDialog(null)}
          onPaired={() => {
            setDialog(null);
            showToast("配对成功");
            api.state().then(applySnapshot).catch(() => undefined);
          }}
        />
      )}

      {dialog === "settings" && (
        <SettingsDialog
          health={health}
          prefs={prefs}
          onClose={() => setDialog(null)}
          onPrefs={setPrefs}
          onToast={showToast}
          onEditPersona={() => setPersonaOpen(true)}
        />
      )}

      {announceFor && (
        <div className="backdrop" onClick={() => setAnnounceFor(null)}>
          <div className="dialog" onClick={(event) => event.stopPropagation()}>
            <div className="dialog-head">
              <PencilIcon size={16} />
              <div className="dialog-title">群公告</div>
              <button className="icon-btn" style={{ marginLeft: "auto" }} onClick={() => setAnnounceFor(null)}>
                <CloseIcon size={16} />
              </button>
            </div>
            <div className="dialog-body">
              <div className="field">
                <label>写点大家都知道的事（留空就是没有公告）</label>
                <textarea
                  value={announceDraft}
                  onChange={(event) => setAnnounceDraft(event.target.value)}
                  placeholder="比如：今晚八点一起看电影"
                  autoFocus
                />
              </div>
            </div>
            <div className="dialog-foot">
              <button className="btn" onClick={() => setAnnounceFor(null)}>取消</button>
              <button
                className="btn primary"
                onClick={async () => {
                  try {
                    const result = await api.updateConversation(announceFor, { announce: announceDraft });
                    const updated = result.conversation;
                    setConversations((current) => current.map((item) => (item.id === updated.id ? updated : item)));
                    showToast(announceDraft.trim() ? "群公告已更新" : "群公告已清空");
                    setAnnounceFor(null);
                  } catch (error) {
                    showToast("保存失败：" + (error instanceof Error ? error.message : String(error)));
                  }
                }}
              >
                保存
              </button>
            </div>
          </div>
        </div>
      )}
      {dialog === "new" && (
        <div className="backdrop" onClick={() => setDialog(null)}>
          <div className="dialog" onClick={(event) => event.stopPropagation()}>
            <div className="dialog-head">
              <div className="dialog-title">新建会话</div>
              <button className="icon-btn" style={{ marginLeft: "auto" }} onClick={() => setDialog(null)}>
                <CloseIcon size={16} />
              </button>
            </div>
            <div className="dialog-body">
              <div className="field">
                <label>类型</label>
                <div className="kind-options">
                  {(
                    [
                      ["ai", "AI 会话", "和一个人格聊天"],
                      ["group", "群聊", "电脑 + 手机 + 大肥鱼一起聊"],
                    ] as [("ai" | "group"), string, string][]
                  ).map(([value, label, hint]) => (
                    <button
                      key={value}
                      className={"kind-option" + (newKind === value ? " on" : "")}
                      onClick={() => setNewKind(value)}
                    >
                      <span className="kind-option-radio" />
                      <span>
                        <span className="kind-option-label">{label}</span>
                        <span className="kind-option-hint">{hint}</span>
                      </span>
                    </button>
                  ))}
                </div>
              </div>
              <div className="field">
                <label>名字</label>
                <input
                  value={newTitle}
                  onChange={(event) => setNewTitle(event.target.value)}
                  placeholder={newKind === "group" ? "比如：家里人" : "比如：女朋友"}
                />
              </div>
              {newKind === "ai" && (
                <div className="field">
                  <label>她是谁 / 怎么说话（任务分配靠这个）</label>
                  <textarea
                    value={newRole}
                    onChange={(event) => setNewRole(event.target.value)}
                    placeholder="比如：三句话以内，口语，别像客服"
                  />
                </div>
              )}
            </div>
            <div className="dialog-foot">
              <button className="btn" onClick={() => setDialog(null)}>取消</button>
              <button
                className="btn primary"
                onClick={async () => {
                  try {
                    const result = await api.createConversation(
                      newTitle || (newKind === "group" ? "群聊" : "AI 会话"),
                      newKind === "group" ? "" : newRole,
                      newKind,
                    );
                    setNewTitle("");
                    setNewRole("");
                    setDialog(null);
                    setConversations((current) => [...current, result.conversation]);
                    await selectChat(result.conversation.id);
                  } catch (cause) {
                    showToast(cause instanceof Error ? cause.message : "创建失败");
                  }
                }}
              >
                创建
              </button>

            </div>
          </div>
        </div>
      )}

      {searchResults !== null && (
        <div className="backdrop" onClick={() => setSearchQuery("")}>
          <div className="dialog wide" onClick={(event) => event.stopPropagation()}>
            <div className="dialog-head">
              <SearchIcon size={16} />
              <div className="dialog-title">搜索「{searchQuery}」</div>
              <button className="icon-btn" style={{ marginLeft: "auto" }} onClick={() => setSearchQuery("")}>
                <CloseIcon size={16} />
              </button>
            </div>
            <div className="dialog-body">
              <div className="search-results">
                {searchResults.length === 0 && <div className="hint">没找到</div>}
                {searchResults.map((message) => (
                  <button
                    key={message.id}
                    className="search-item"
                    onClick={async () => {
                      setSearchQuery("");
                      // 先切会话把消息载进来，再定位，不然列表里还找不到这条
                      if (message.chatId !== activeRef.current) await selectChat(message.chatId);
                      setFocusId(message.id);
                    }}
                  >
                    <div className="who">{message.sender === "mobile" ? "手机" : message.sender === "dsh" ? "AI" : "电脑"}</div>
                    <div>{highlight(previewText(message), searchQuery)}</div>
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {confirmAsk && (
        <div className="backdrop" onClick={() => setConfirmAsk(null)}>
          <div className="dialog" onClick={(event) => event.stopPropagation()}>
            <div className="dialog-head">
              <div className="dialog-title">{confirmAsk.title}</div>
            </div>
            <div className="dialog-body">
              <div style={{ fontSize: 13, lineHeight: 1.7 }}>{confirmAsk.text}</div>
            </div>
            <div className="dialog-foot">
              <button className="btn" onClick={() => setConfirmAsk(null)}>
                取消
              </button>
              <button className="btn danger" onClick={confirmAsk.onOk}>
                {confirmAsk.okText ?? "确定"}
              </button>
            </div>
          </div>
        </div>
      )}

      {exportOpen && (
        <div className="backdrop" onClick={() => setExportOpen(false)}>
          <div className="dialog" onClick={(event) => event.stopPropagation()}>
            <div className="dialog-head">
              <div className="dialog-title">导出聊天记录</div>
            </div>
            <div className="dialog-body">
              <div style={{ fontSize: 13, lineHeight: 1.7, marginBottom: 12 }}>
                「{conversation?.title ?? "聊天"}」共 {messages.length} 条，导出后自己选存哪儿。
              </div>
              <div style={{ display: "flex", gap: 8 }}>
                <button
                  className="btn"
                  onClick={() => {
                    setExportOpen(false);
                    void exportMarkdown();
                  }}
                >
                  导出 Markdown
                </button>
                <button
                  className="btn"
                  onClick={() => {
                    setExportOpen(false);
                    void exportImage();
                  }}
                >
                  导出长图（PNG）
                </button>
              </div>
            </div>
            <div className="dialog-foot">
              <button className="btn" onClick={() => setExportOpen(false)}>
                取消
              </button>
            </div>
          </div>
        </div>
      )}

      {msgMenu && (
        <>
          <div
            className="menu-backdrop"
            onClick={() => setMsgMenu(null)}
            onContextMenu={(event) => {
              event.preventDefault();
              setMsgMenu(null);
            }}
          />
          <div
            className="context-menu"
            style={{ position: "fixed", left: msgMenu.x, top: msgMenu.y, zIndex: 200 }}
          >
            <button
              onClick={() => {
                setReplyTo({
                  id: msgMenu.message.id,
                  who: msgMenu.message.sender === "pc" ? "我" : msgMenu.message.sender === "dsh" ? "大肥鱼" : "手机",
                  text: msgMenu.message.payload?.text ?? "[非文本]",
                });
                setMsgMenu(null);
              }}
            >
              引用回复
            </button>
            {msgMenu.message.sender === "pc" && (msgMenu.message.payload?.text ?? "") !== "" && (
              <button
                onClick={() => {
                  setEditTarget(msgMenu.message);
                  setEditDraft(msgMenu.message.payload?.text ?? "");
                  setMsgMenu(null);
                }}
              >
                编辑
              </button>
            )}
            {(msgMenu.message.payload?.text ?? "") !== "" && (
              <button
                onClick={() => {
                  const text = msgMenu.message.payload?.text ?? "";
                  void navigator.clipboard?.writeText(text);
                  setMsgMenu(null);
                  showToast("已复制");
                }}
              >
                复制文字
              </button>
            )}
            <button
              className="danger"
              onClick={() => {
                const id = msgMenu.message.id;
                setMsgMenu(null);
                void deleteMessage(id);
              }}
            >
              删除
            </button>
          </div>
        </>
      )}

      {editTarget && (
        <div className="backdrop" onClick={() => setEditTarget(null)}>
          <div className="dialog" onClick={(event) => event.stopPropagation()}>
            <div className="dialog-head">
              <div className="dialog-title">编辑消息</div>
            </div>
            <div className="dialog-body">
              <textarea
                value={editDraft}
                autoFocus
                onChange={(event) => setEditDraft(event.target.value)}
                rows={4}
                style={{ width: "100%", resize: "vertical" }}
              />
            </div>
            <div className="dialog-foot">
              <button className="btn" onClick={() => setEditTarget(null)}>
                取消
              </button>
              <button
                className="btn primary"
                onClick={async () => {
                  const body = editDraft.trim();
                  if (!body) {
                    showToast("不能改成空的");
                    return;
                  }
                  try {
                    const result = await api.editMessage(editTarget.id, body);
                    setMessages((current) => current.map((item) => (item.id === result.message.id ? result.message : item)));
                    setEditTarget(null);
                    showToast("已修改");
                  } catch (error) {
                    showToast(error instanceof Error ? error.message : "改不动");
                  }
                }}
              >
                保存
              </button>
            </div>
          </div>
        </div>
      )}

      {personaOpen && <PersonaDialog onClose={() => setPersonaOpen(false)} onToast={showToast} />}

      {personaFor && (
        <ConversationDialog
          conversation={conversations.find((item) => item.id === personaFor) ?? {
            id: personaFor,
            title: "AI 会话",
            kind: "ai",
            role: "",
            updatedAt: 0,
          }}
          onClose={() => setPersonaFor(null)}
          onSaved={(next) =>
            setConversations((current) => current.map((item) => (item.id === next.id ? next : item)))
          }
          onToast={showToast}
          onEditGlobal={() => setPersonaOpen(true)}
        />
      )}
      {pairing && !dialog && health?.phoneOnline ? null : null}
      <ConfirmHost />

      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}