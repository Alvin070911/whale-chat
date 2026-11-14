import { useMemo } from "react";
import type { ConversationInfo, Health, WhaleMessage } from "../types";
import { shortTime, previewText } from "../format";
import { PlusIcon, QrIcon, SearchIcon, SettingsIcon, WhaleIcon } from "../Icons";

interface Props {
  conversations: ConversationInfo[];
  active: string;
  health: Health | null;
  unreadByChat: Record<string, number>;
  latest: Record<string, WhaleMessage>;
  onSelect: (id: string) => void;
  onNew: () => void;
  onSettings: () => void;
  onPair: () => void;
  onSearch: (query: string) => void;
  onSpace: () => void;
}

export default function Sidebar(props: Props) {
  const { conversations, active, health, unreadByChat, latest } = props;

  const sorted = useMemo(() => {
    return [...conversations].sort((a, b) => {
      if (a.kind !== b.kind) return a.kind === "chat" ? -1 : 1;
      return b.updatedAt - a.updatedAt;
    });
  }, [conversations]);

  return (
    <aside className="sidebar">
      <div className="brand">
        <div className="brand-mark"><WhaleIcon size={19} /></div>
        <div>
          <div className="brand-title">鲸聊</div>
          <div className="brand-sub">局域网 · 加密直连</div>
        </div>
      </div>

      <div className="side-search">
        <SearchIcon size={15} />
        <input
          placeholder="搜索聊天记录"
          onChange={(event) => props.onSearch(event.target.value)}
        />
      </div>

      <div className="side-section">
        <span>会话</span>
        <button className="side-add" title="新建 AI 会话" onClick={props.onNew}><PlusIcon size={14} /></button>
      </div>

      <div className="conversation-list">
        {sorted.map((conversation) => {
          const message = latest[conversation.id];
          const unread = unreadByChat[conversation.id] ?? 0;
          const isAI = conversation.kind === "ai";
          return (
            <button
              key={conversation.id}
              className={"conv" + (conversation.id === active ? " active" : "")}
              onClick={() => props.onSelect(conversation.id)}
            >
              <div className={"avatar" + (isAI ? " ai" : "")}>{isAI ? "🐋" : "💬"}</div>
              <div className="conv-body">
                <div className="conv-top">
                  <span className="conv-title">{conversation.title}</span>
                  <span className="conv-time">{shortTime(message?.ts ?? conversation.updatedAt)}</span>
                </div>
                <div className="conv-preview">
                  {message ? previewText(message) : isAI ? conversation.role || "AI 对话" : "还没开始聊"}
                </div>
              </div>
              {unread > 0 && <span className="badge">{unread > 99 ? "99+" : unread}</span>}
            </button>
          );
        })}
      </div>

      <div className="side-footer">
        <span className={"status-dot" + (health?.phoneOnline ? " on" : "")} />
        <span className="side-footer-text">
          {health?.phoneOnline ? (health.peer ?? "手机") + " 在线" : "手机未连接"}
        </span>
        <button className="icon-btn" title="配对手机" onClick={props.onPair}><QrIcon size={16} /></button>
        <button className="icon-btn" title="我的空间" onClick={props.onSpace}>🌏</button>
        <button className="icon-btn" title="设置" onClick={props.onSettings}><SettingsIcon size={16} /></button>
      </div>
    </aside>
  );
}
