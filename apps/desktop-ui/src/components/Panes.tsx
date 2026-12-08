import { useEffect, useMemo, useState } from "react";
import { api, mediaUrl } from "../api";
import type { ConversationInfo, SpaceMoment, SpaceNote, SpacePhoto, WhaleMessage } from "../types";
import { HeartIconStateful, PlusIcon, SearchIcon, SettingsIcon } from "../Icons";
import { useSpringScroller } from "../spring";
import { avatarOwnerOf, avatarUrlOf } from "../deco/avatar";
import { AvatarPhoto } from "../deco/AvatarPhoto";
import { ChatIcon, ChevronRight, ContactsIcon, UserIcon, WhaleLogo } from "../Icons";

function timeAgo(ts: number): string {
  const diff = Date.now() - ts;
  if (diff < 60_000) return "刚刚";
  if (diff < 3_600_000) return Math.floor(diff / 60_000) + " 分钟前";
  if (diff < 86_400_000) return Math.floor(diff / 3_600_000) + " 小时前";
  const date = new Date(ts);
  return date.getMonth() + 1 + "月" + date.getDate() + "日";
}

function clock(ts: number): string {
  const date = new Date(ts);
  const now = new Date();
  if (date.toDateString() === now.toDateString()) {
    return String(date.getHours()).padStart(2, "0") + ":" + String(date.getMinutes()).padStart(2, "0");
  }
  return date.getMonth() + 1 + "/" + date.getDate();
}

function preview(message: WhaleMessage | undefined): string {
  if (!message) return "";
  if (message.type === "text") return message.payload.text ?? "";
  if (message.type === "image") return "[图片]";
  if (message.type === "video") return "[视频]";
  if (message.type === "voice") return "[语音]";
  if (message.type === "file") return "[文件]";
  if (message.type === "system") return message.payload.text ?? "";
  return "…";
}

/** 聊天：会话列表。 */
export function ConversationList({
  conversations,
  active,
  unreadByChat,
  latest,
  query,
  onQuery,
  onSelect,
  onNew,
  pinned,
  onContextMenu,
  avatars = {},
  peerUserId = null,
}: {
  conversations: ConversationInfo[];
  avatars?: Record<string, string>;
  peerUserId?: string | null;
  active: string;
  unreadByChat: Record<string, number>;
  latest: Record<string, WhaleMessage>;
  query: string;
  onQuery: (value: string) => void;
  onSelect: (id: string) => void;
  onNew: () => void;
  pinned: string[];
  onContextMenu: (event: React.MouseEvent, id: string) => void;
}) {
  const ordered = [...conversations].sort((a, b) => {
    const ap = pinned.includes(a.id) ? 1 : 0;
    const bp = pinned.includes(b.id) ? 1 : 0;
    if (ap !== bp) return bp - ap;
    const at = latest[a.id]?.ts ?? 0;
    const bt = latest[b.id]?.ts ?? 0;
    return bt - at;
  });
  return (
    <div className="pane">
      <div className="pane-head">
        <div className="pane-title">鲸聊</div>
        <button className="icon-btn" title="新建" onClick={onNew}>
          <PlusIcon size={16} />
        </button>
      </div>
      <div className="pane-search">
        <SearchIcon size={14} />
        <input value={query} onChange={(event) => onQuery(event.target.value)} placeholder="搜索聊天记录" />
      </div>
      <div className="pane-list">
        {ordered.map((item) => {
          const message = latest[item.id];
          const unread = unreadByChat[item.id] ?? 0;
          return (
            <button
              key={item.id}
              className={"conv-row" + (item.id === active ? " on" : "")}
              onClick={() => onSelect(item.id)}
              onContextMenu={(event) => onContextMenu(event, item.id)}
            >
              <AvatarPhoto
                url={avatarUrlOf(avatarOwnerOf(item, peerUserId), avatars) ?? ""}
                className="avatar small avatar-photo"
                fallback={
                  <div className={"avatar small" + (item.kind === "ai" ? " ai" : "")}>
                    {item.kind === "ai" ? <WhaleLogo size={16} /> : item.kind === "group" ? <ContactsIcon size={15} /> : <ChatIcon size={15} />}
                  </div>
                }
              />
              <div className="conv-main">
                <div className="conv-title">
                  {pinned.includes(item.id) && <span className="pin-dot" title="已置顶" />}
                  {item.title}
                  {item.kind === "ai" && <span className="conv-tag">AI</span>}
                </div>
                <div className="conv-preview">{preview(message) || "…"}</div>
              </div>
              <div className="conv-meta">
                <span>{message ? clock(message.ts) : ""}</span>
                {unread > 0 && <span className="conv-badge">{unread > 99 ? "99+" : unread}</span>}
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** 通讯录：按首字母分组。 */
export function ContactList({
  conversations,
  selected,
  onSelect,
  onOpenChat,
  avatars = {},
  peerUserId = null,
}: {
  conversations: ConversationInfo[];
  avatars?: Record<string, string>;
  peerUserId?: string | null;
  selected: string | null;
  onSelect: (id: string) => void;
  onOpenChat: (id: string) => void;
}) {
  const [query, setQuery] = useState("");
  const grouped = useMemo(() => {
    const map = new Map<string, ConversationInfo[]>();
    for (const item of conversations) {
      if (query && !item.title.toLowerCase().includes(query.toLowerCase())) continue;
      const first = item.title.trim().charAt(0).toUpperCase();
      const key = /[A-Z]/.test(first) ? first : "#";
      map.set(key, [...(map.get(key) ?? []), item]);
    }
    return [...map.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [conversations, query]);

  return (
    <div className="pane">
      <div className="pane-head">
        <div className="pane-title">通讯录</div>
        <button className="icon-btn" title="添加">
          <PlusIcon size={16} />
        </button>
      </div>
      <div className="pane-search">
        <SearchIcon size={14} />
        <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="搜索联系人" />
      </div>
      <div className="pane-list">
        {grouped.map(([letter, list]) => (
          <div key={letter}>
            <div className="letter">{letter}</div>
            {list.map((item) => (
              <button
                key={item.id}
                className={"conv-row" + (item.id === selected ? " on" : "")}
                onClick={() => onSelect(item.id)}
                onDoubleClick={() => onOpenChat(item.id)}
              >
                <AvatarPhoto
                  url={avatarUrlOf(avatarOwnerOf(item, peerUserId), avatars) ?? ""}
                  className="avatar small avatar-photo"
                  fallback={
                    <div className={"avatar small" + (item.kind === "ai" ? " ai" : "")}>
                      {item.kind === "ai" ? <WhaleLogo size={16} /> : <ChatIcon size={15} />}
                    </div>
                  }
                />
                <div className="conv-main">
                  <div className="conv-title">
                    {item.title}
                    {item.kind === "ai" && <span className="conv-tag">AI</span>}
                  </div>
                </div>
              </button>
            ))}
          </div>
        ))}
        {grouped.length === 0 && <div className="empty-hint">没有匹配的联系人</div>}
      </div>
    </div>
  );
}

/** 动态：顶部三个按钮 + 信息流。 */
export function MomentList({
  onOpenPage,
  selected,
  onSelect,
  refreshKey,
}: {
  onOpenPage: (page: "moments" | "album" | "guestbook" | "notify") => void;
  selected: string | null;
  onSelect: (id: string) => void;
  refreshKey: number;
}) {
  const [moments, setMoments] = useState<SpaceMoment[]>([]);
  const [notes, setNotes] = useState<SpaceNote[]>([]);
  const [photos, setPhotos] = useState<SpacePhoto[]>([]);
  const spring = useSpringScroller();

  useEffect(() => {
    let alive = true;
    Promise.all([api.moments(), api.guestbook(), api.photos()])
      .then(([m, g, p]) => {
        if (!alive) return;
        setMoments(m.moments);
        setNotes(g.notes);
        setPhotos(p.photos);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [refreshKey]);

  const feed = useMemo(() => {
    const items: { id: string; kind: "moment" | "note" | "photo"; at: number; title: string; text: string; images: string[] }[] = [];
    for (const m of moments) {
      items.push({
        id: m.id,
        kind: "moment",
        at: m.createdAt,
        title: m.author === "dsh" ? "大肥鱼" : "我",
        text: m.text,
        images: m.images,
      });
    }
    for (const n of notes) {
      items.push({ id: n.id, kind: "note", at: n.createdAt, title: n.author === "dsh" ? "大肥鱼" : "我", text: n.text, images: [] });
    }
    for (const p of photos) {
      items.push({ id: p.id, kind: "photo", at: p.createdAt, title: "我", text: "上传了照片", images: [p.mediaId] });
    }
    return items.sort((a, b) => b.at - a.at);
  }, [moments, notes, photos]);

  return (
    <div className="pane">
      <div className="pane-head">
        <button className="pill-btn" onClick={() => onOpenPage("moments")}>说说</button>
        <button className="pill-btn" onClick={() => onOpenPage("album")}>相册</button>
        <button className="pill-btn" onClick={() => onOpenPage("guestbook")}>留言</button>
        <span style={{ flex: 1 }} />
        <button className="pill-btn ghost" onClick={() => onOpenPage("notify")}>信息</button>
      </div>
      <div className="pane-list spring" ref={spring.containerRef}>
        <div className="pane-list-inner" ref={spring.contentRef}>
        {feed.map((item, index) => (
          <button
            key={item.id}
            className={"conv-row column feed-row" + (item.id === selected ? " on" : "")}
            style={{ ["--i" as string]: index }}
            onClick={() => onSelect(item.id)}
          >
            <div className="conv-title">
              {item.title}
              <span className="conv-time">{timeAgo(item.at)}</span>
            </div>
            <div className="conv-preview clamp2">{item.text}</div>
            {item.images.length > 0 && (
              <div className="conv-thumbs">
                {item.images.slice(0, 2).map((id) => (
                  <img key={id} src={mediaUrl(id)} alt="" />
                ))}
              </div>
            )}
          </button>
        ))}
        {feed.length === 0 && <div className="empty-hint">还没有动态</div>}
        </div>
        <div className="scroll-thumb" ref={spring.barRef} />
      </div>
    </div>
  );
}

/** 我的：入口列表。 */
export function MeEntries({
  onHelp,
  onSettings,
  onProfile,
  avatarUrl,
  nickname,
  signature,
}: {
  onHelp: () => void;
  onSettings: () => void;
  onProfile?: () => void;
  /** 自己的头像（设置里传过才有） */
  avatarUrl?: string | null;
  nickname?: string;
  signature?: string;
}) {
  return (
    <div className="pane">
      <div className="pane-head">
        <div className="pane-title">我的</div>
      </div>
      <div className="pane-list">
        <div className="me-hero" onClick={onProfile}>
          <AvatarPhoto
            url={avatarUrl ?? ""}
            className="avatar big avatar-photo"
            fallback={
              <div className="avatar big">
                <UserIcon size={24} />
              </div>
            }
          />
          <div>
            <div className="profile-name">{nickname || "我"}</div>
            <div className="profile-sub">{signature || "在这台电脑上"}</div>
          </div>
        </div>
        {onProfile && (
          <button className="entry-row" onClick={onProfile}>
            我的主页<ChevronRight size={13} />
          </button>
        )}
        <button className="entry-row" onClick={onHelp}>
          帮助与反馈<ChevronRight size={13} />
        </button>
        <button className="entry-row" onClick={onSettings}>
          <SettingsIcon size={15} /> 设置<ChevronRight size={13} />
        </button>
      </div>
    </div>
  );
}
/** 动态详情：全文 + 图片 + 点赞 + 评论 + 发评论。 */
export function MomentDetail({ momentId, onChanged }: { momentId: string; onChanged: () => void }) {
  const [moment, setMoment] = useState<SpaceMoment | null>(null);
  const [comments, setComments] = useState<{ id: string; author: string; text: string; createdAt: number }[]>([]);
  const [draft, setDraft] = useState("");
  const [viewing, setViewing] = useState<string | null>(null);

  const load = useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const [m, n, p] = await Promise.all([api.moments(), api.guestbook(), api.photos()]);
        if (!alive) return;
        const found = m.moments.find((item) => item.id === momentId);
        if (found) {
          setMoment(found);
          setComments(found.comments);
          return;
        }
        const note = n.notes.find((item) => item.id === momentId);
        if (note) {
          setMoment({
            id: note.id,
            author: note.author,
            text: note.text,
            images: [],
            createdAt: note.createdAt,
            likes: [],
            comments: [],
          });
          setComments([]);
          return;
        }
        const photo = p.photos.find((item) => item.id === momentId);
        if (photo) {
          setMoment({
            id: photo.id,
            author: "pc",
            text: "上传了照片",
            images: [photo.mediaId],
            createdAt: photo.createdAt,
            likes: [],
            comments: [],
          });
          setComments([]);
        }
      } catch {
        // 忽略
      }
    })();
    return () => {
      alive = false;
    };
  }, [momentId]);

  if (!moment) {
    return <div className="empty-hint">选一条动态看详情</div>;
  }

  const liked = moment.likes.includes("pc");

  return (
    <div className="moment-detail">
      <div className="moment-detail-head">
        <div className={"avatar" + (moment.author === "dsh" ? " ai" : "")}>{moment.author === "dsh" ? <WhaleLogo size={20} /> : <UserIcon size={18} />}</div>
        <div>
          <div className="profile-name">{moment.author === "dsh" ? "大肥鱼" : "我"}</div>
          <div className="profile-sub">{timeAgo(moment.createdAt)}</div>
        </div>
      </div>
      <div className="moment-detail-text">{moment.text}</div>
      {moment.images.length > 0 && (
        <div className="moment-detail-images">
          {moment.images.map((id) => (
            <img key={id} src={mediaUrl(id)} alt="" onClick={() => setViewing(id)} />
          ))}
        </div>
      )}
      <div className="moment-detail-actions">
        <button
          className={"like-btn" + (liked ? " on" : "")}
          onClick={async () => {
            const result = await api.likeMoment(moment.id);
            const next = result.moments.find((item) => item.id === moment.id);
            if (next) setMoment(next);
            onChanged();
          }}
        >
          <HeartIconStateful size={13} filled={liked} /> {moment.likes.length || ""}
        </button>
        <span className="moment-count">{comments.length} 条评论</span>
      </div>
      <div className="moment-detail-comments">
        {comments.map((comment) => (
          <div className="moment-comment" key={comment.id}>
            <strong>{comment.author === "dsh" ? "大肥鱼" : "我"}</strong>：{comment.text}
          </div>
        ))}
        {comments.length === 0 && <div className="empty-hint" style={{ padding: "12px 0" }}>还没有评论</div>}
      </div>
      <div className="moment-detail-input">
        <input
          className="space-input"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          placeholder="写评论…"
          onKeyDown={async (event) => {
            if (event.key !== "Enter") return;
            const text = draft.trim();
            if (!text) return;
            const result = await api.commentMoment(moment.id, text);
            const next = result.moments.find((item) => item.id === moment.id);
            if (next) {
              setMoment(next);
              setComments(next.comments);
            }
            setDraft("");
            onChanged();
          }}
        />
        <button
          className="btn primary"
          onClick={async () => {
            const text = draft.trim();
            if (!text) return;
            const result = await api.commentMoment(moment.id, text);
            const next = result.moments.find((item) => item.id === moment.id);
            if (next) {
              setMoment(next);
              setComments(next.comments);
            }
            setDraft("");
            onChanged();
          }}
        >
          发送
        </button>
      </div>
      {viewing && (
        <div className="backdrop" onClick={() => setViewing(null)}>
          <img className="lightbox" src={mediaUrl(viewing)} alt="" onClick={(event) => event.stopPropagation()} />
        </div>
      )}
    </div>
  );
}