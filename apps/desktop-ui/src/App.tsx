import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, setApiBase, subscribe } from "./api";
import type { ConversationInfo, Health, PairingState, Prefs, State, WhaleMessage } from "./types";
import Sidebar from "./components/Sidebar";
import SpaceView from "./components/SpaceView";
import MessageList from "./components/MessageList";
import Composer from "./components/Composer";
import PairingDialog from "./components/PairingDialog";
import SettingsDialog from "./components/SettingsDialog";
import ConversationDialog from "./components/ConversationDialog";
import CallOverlay, { type CallSession } from "./components/CallOverlay";
import { CloseIcon, PhoneIcon, QrIcon, SearchIcon, SettingsIcon, TrashIcon, VideoIcon } from "./Icons";
import { previewText } from "./format";

type Dialog = "pair" | "settings" | "new" | null;

export default function App() {
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [health, setHealth] = useState<Health | null>(null);
  const [conversations, setConversations] = useState<ConversationInfo[]>([]);
  const [messages, setMessages] = useState<WhaleMessage[]>([]);
  const [latest, setLatest] = useState<Record<string, WhaleMessage>>({});
  const [typing, setTyping] = useState(false);
  const [prefs, setPrefs] = useState<Prefs>({});
  const [pairing, setPairing] = useState<PairingState | null>(null);
  const [unreadByChat, setUnreadByChat] = useState<Record<string, number>>({});
  const [failedSends, setFailedSends] = useState<{ id: string; chatId: string; text: string }[]>([]);
  const [dshPlugin, setDshPlugin] = useState<{ installed: boolean; enabled: boolean } | null>(null);
  const [active, setActive] = useState("chat");
  const [dialog, setDialog] = useState<Dialog>(null);
  const [personaFor, setPersonaFor] = useState<string | null>(null);
  const [spaceOpen, setSpaceOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [call, setCall] = useState<CallSession | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<WhaleMessage[] | null>(null);
  const [newTitle, setNewTitle] = useState("");
  const [newRole, setNewRole] = useState("");

  const activeRef = useRef("chat");
  const toastTimer = useRef<number | null>(null);

  const showToast = useCallback((text: string) => {
    setToast(text);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 2600);
  }, []);

  const applySnapshot = useCallback((snapshot: State) => {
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

  useEffect(() => {
    window.whale?.dshPlugin("status")
      .then((result) => {
        if (result?.status) setDshPlugin(result.status);
      })
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    (async () => {
      let base = "http://127.0.0.1:47802";
      if (window.whale) {
        try {
          const info = await window.whale.info();
          base = info.apiBase;
        } catch {
          // 用默认端口
        }
      }
      setApiBase(base);
      try {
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
          }
          if (message.chatId === activeRef.current && message.sender === "pc") {
            setFailedSends((current) => current.filter((row) => row.text !== message.payload.text));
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
        case "pairing":
          setPairing((data as unknown as { pairing: PairingState | null }).pairing);
          break;
        case "call": {
          const frame = data as unknown as {
            callId: string;
            signal: "offer" | "answer" | "ice" | "bye";
            media: string;
            sdp?: string;
            candidate?: string;
          };
          if (frame.signal === "offer") {
            setCall({
              callId: frame.callId,
              media: frame.media === "video" ? "video" : "audio",
              role: "callee",
              offerSdp: frame.sdp,
              candidates: [],
            });
          } else if (frame.signal === "answer") {
            setCall((current) => (current ? { ...current, answerSdp: frame.sdp } : current));
          } else if (frame.signal === "ice") {
            setCall((current) =>
              current && frame.candidate
                ? { ...current, candidates: [...current.candidates, frame.candidate] }
                : current,
            );
          } else if (frame.signal === "bye") {
            setCall(null);
            showToast("对方挂断了");
          }
          break;
        }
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
      } catch {
        setSearchResults([]);
      }
    }, 250);
    return () => window.clearTimeout(timer);
  }, [searchQuery]);

  const conversation = useMemo(
    () => conversations.find((item) => item.id === active) ?? null,
    [conversations, active],
  );

  const selectChat = async (id: string) => {
    if (id === activeRef.current) return;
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

  const deleteMessage = async (id: string) => {
    try {
      await api.deleteMessage(id);
      setMessages((current) => current.filter((item) => item.id !== id));
    } catch (cause) {
      showToast(cause instanceof Error ? cause.message : "删除失败");
    }
  };

  const startCall = (media: "audio" | "video") => {
    if (!health?.phoneOnline) {
      showToast("手机还没连上");
      return;
    }
    setCall({
      callId: "call_" + Math.random().toString(36).slice(2, 10),
      media,
      role: "caller",
      candidates: [],
    });
  };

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

  return (
    <div className="app">
      <Sidebar
        conversations={conversations}
        active={active}
        health={health}
        unreadByChat={unreadByChat}
        latest={latest}
        onSelect={(id) => void selectChat(id)}
        onNew={() => setDialog("new")}
        onSettings={() => setDialog("settings")}
        onPair={() => setDialog("pair")}
        onSearch={setSearchQuery}
        onSpace={() => setSpaceOpen(true)}
      />

      <main className="main">
        {spaceOpen ? (
          <SpaceView prefs={prefs} onPrefs={setPrefs} onToast={showToast} onClose={() => setSpaceOpen(false)} />
        ) : (
        <>
        <header className="chat-header">
          <div className={"avatar" + (isAI ? " ai" : "")}>{isAI ? "🐋" : "💬"}</div>
          <div>
            <div className="chat-title">{conversation?.title ?? "聊天"}</div>
            <div className="chat-sub">
              <span>{subtitle}</span>
              {isAI && (
                <span className={"pill" + (health?.pluginOnline ? " ok" : " warn")}>
                  {health?.pluginOnline ? "插件在线" : dshPlugin?.enabled ? "插件离线" : "缺 DSH 插件"}
                </span>
              )}
              {!isAI && !health?.phoneOnline && <span className="pill warn">离线</span>}
            </div>
          </div>
          <div className="header-actions">
            {!isAI && (
              <>
                <button className="icon-btn" title="语音通话" onClick={() => startCall("audio")}><PhoneIcon size={17} /></button>
                <button className="icon-btn" title="视频通话" onClick={() => startCall("video")}><VideoIcon size={17} /></button>
              </>
            )}
            {isAI && conversation && (
              <button className="icon-btn" title="编辑人设" onClick={() => setPersonaFor(conversation.id)}>✎</button>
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
            <button className="icon-btn" title="配对手机" onClick={() => setDialog("pair")}><QrIcon size={17} /></button>
            <button className="icon-btn" title="设置" onClick={() => setDialog("settings")}><SettingsIcon size={17} /></button>
          </div>
        </header>

        <MessageList
          messages={messages}
          typing={typing}
          failed={failedSends.filter((item) => item.chatId === active)}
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

        <Composer
          chatId={active}
          onSent={() => undefined}
          onToast={showToast}
          onSendFailed={(text) =>
            setFailedSends((current) => [
              ...current,
              { id: "f_" + Math.random().toString(36).slice(2), chatId: active, text },
            ])
          }
        />
        </>
        )}
      </main>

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
        />
      )}

      {dialog === "new" && (
        <div className="backdrop" onClick={() => setDialog(null)}>
          <div className="dialog" onClick={(event) => event.stopPropagation()}>
            <div className="dialog-head">
              <div className="dialog-title">新建 AI 会话</div>
              <button className="icon-btn" style={{ marginLeft: "auto" }} onClick={() => setDialog(null)}>
                <CloseIcon size={16} />
              </button>
            </div>
            <div className="dialog-body">
              <div className="field">
                <label>名字</label>
                <input value={newTitle} onChange={(event) => setNewTitle(event.target.value)} placeholder="比如：女朋友" />
              </div>
              <div className="field">
                <label>她是谁 / 怎么说话（任务分配靠这个）</label>
                <textarea
                  value={newRole}
                  onChange={(event) => setNewRole(event.target.value)}
                  placeholder="比如：三句话以内，口语，别像客服"
                />
              </div>
            </div>
            <div className="dialog-foot">
              <button className="btn" onClick={() => setDialog(null)}>取消</button>
              <button
                className="btn primary"
                onClick={async () => {
                  try {
                    const result = await api.createConversation(newTitle || "AI 会话", newRole);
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
                    onClick={() => {
                      setSearchQuery("");
                      void selectChat(message.chatId);
                    }}
                  >
                    <div className="who">{message.sender === "mobile" ? "手机" : message.sender === "dsh" ? "AI" : "电脑"}</div>
                    <div>{previewText(message)}</div>
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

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
        />
      )}
      {call && <CallOverlay session={call} onEnd={() => setCall(null)} onToast={showToast} />}
      {pairing && !dialog && health?.phoneOnline ? null : null}
      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}
