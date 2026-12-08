import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, mediaUrl } from "../api";
import { StickerView } from "../sticker/StickerView";
import type { SpaceMoment } from "../types";
import {
  CameraIcon,
  CloseIcon,
  ChartIcon,
  ChatIcon,
  ContactsIcon,
  EyeIcon,
  HomeIcon,
  ImageIcon,
  NoteIcon,
  PaperclipIcon,
  SearchIcon,
  SettingsIcon,
  SmileIcon,
  StarIcon,
  ThumbUpIcon,
  TrashIcon,
  WalkIcon,
  WhaleLogo,
} from "../Icons";

/**
 * 空间主页（模仿 QQ 空间那套）：
 * 顶部搜索栏 + 封面 + 头像昵称签名，下面是三栏——左侧导航、中间动态流、右侧小组件。
 */
export default function SpaceHome({
  onToast,
  onOpenSettings,
  prefs,
  onPrefs,
}: {
  onToast: (text: string) => void;
  onOpenSettings?: () => void;
  prefs?: Record<string, unknown>;
  onPrefs?: (next: Record<string, unknown>) => void;
}) {
  const [moments, setMoments] = useState<SpaceMoment[]>([]);
  const [draft, setDraft] = useState("");
  const [pending, setPending] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [nav, setNav] = useState("home");
  const [commentFor, setCommentFor] = useState("");
  const [commentText, setCommentText] = useState("");
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const composerRef = useRef<HTMLTextAreaElement | null>(null);
  const [viewing, setViewing] = useState<string | null>(null);
  const [stickerOpen, setStickerOpen] = useState(false);
  const [composerTab, setComposerTab] = useState<"emoji" | "sticker">("emoji");
  const [stickerList, setStickerList] = useState<{ id: string; name: string; mediaId: string }[]>([]);
  const [photoList, setPhotoList] = useState<{ id: string; mediaId: string; caption: string }[]>([]);
  const [noteList, setNoteList] = useState<{ id: string; author: string; text: string; createdAt: number; replyTo?: string }[]>([]);
  const [noteDraft, setNoteDraft] = useState("");
  /** 正在回复哪条留言（null = 发新留言） */
  const [noteReply, setNoteReply] = useState<{ id: string; author: string; text: string } | null>(null);
  const [visits, setVisits] = useState<{ visitor: string; at: number }[]>([]);
  const [query, setQuery] = useState("");

  // 发表框跟着内容长高：写多少行长多少行，加图片也会撑开
  useEffect(() => {
    const el = composerRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = Math.min(el.scrollHeight, 320) + "px";
  }, [draft, pending.length]);

  const load = useCallback(async () => {
    try {
      const result = await api.moments();
      setMoments(result.moments);
    } catch {
      // 拉不到先空着
    }
  }, []);

  useEffect(() => {
    void load();
    api.recordVisit("pc").then((r) => setVisits(r.visits ?? [])).catch(() => undefined);
  }, [load]);

  useEffect(() => {
    api.stickers().then(setStickerList).catch(() => undefined);
    api.photos().then((r) => setPhotoList(r.photos ?? [])).catch(() => undefined);
  }, []);

  // 进留言板就重新拉一次，别拿着打开页面时的旧列表
  const loadNotes = useCallback(async () => {
    try {
      const result = await api.guestbook();
      setNoteList(result.notes ?? []);
    } catch {
      // 拉不到先空着
    }
  }, []);

  useEffect(() => {
    void loadNotes();
  }, [loadNotes, nav]);

  const stickerIds = useMemo(() => new Set(stickerList.map((item) => item.mediaId)), [stickerList]);

  const keyword = query.trim().toLowerCase();
  const filteredMoments = useMemo(() => {
    if (!keyword) return moments;
    return moments.filter(
      (item) =>
        item.text.toLowerCase().includes(keyword) ||
        item.comments.some((comment) => comment.text.toLowerCase().includes(keyword)),
    );
  }, [moments, keyword]);

  const filteredNotes = useMemo(() => {
    if (!keyword) return noteList;
    return noteList.filter((note) => note.text.toLowerCase().includes(keyword));
  }, [noteList, keyword]);

  const recentActors = useMemo(() => {
    const map = new Map<string, number>();
    for (const moment of moments) {
      for (const who of moment.likes) map.set(who, (map.get(who) ?? 0) + 1);
      for (const comment of moment.comments) map.set(comment.author, (map.get(comment.author) ?? 0) + 1);
    }
    return [...map.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4);
  }, [moments]);

  const dayLabelOf = (ts: number) => {
    const start = new Date(ts).setHours(0, 0, 0, 0);
    const today = new Date().setHours(0, 0, 0, 0);
    if (start === today) return "今天";
    if (start === today - 86400000) return "昨天";
    return new Date(ts).toLocaleDateString();
  };

  const stats = useMemo(() => {
    const today = new Date().setHours(0, 0, 0, 0);
    return {
      total: moments.length,
      today: moments.filter((item) => item.createdAt >= today).length,
      likes: moments.reduce((sum, item) => sum + item.likes.length, 0),
      comments: moments.reduce((sum, item) => sum + item.comments.length, 0),
    };
  }, [moments]);

  const attach = async () => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "image/*";
    input.multiple = true;
    input.onchange = async () => {
      const files = Array.from(input.files ?? []);
      for (const file of files.slice(0, 9 - pending.length)) {
        try {
          const bytes = new Uint8Array(await file.arrayBuffer());
          const media = await api.upload(bytes, file.name, file.type || "image/jpeg");
          setPending((current) => [...current, media.id]);
        } catch (error) {
          onToast("上传失败：" + (error instanceof Error ? error.message : String(error)));
        }
      }
    };
    input.click();
  };

  const publish = async () => {
    if (!draft.trim() && pending.length === 0) return;
    setBusy(true);
    try {
      await api.postMoment(draft.trim(), pending);
      setDraft("");
      setPending([]);
      await load();
      onToast("已发表");
    } catch (error) {
      onToast("发表失败：" + (error instanceof Error ? error.message : String(error)));
    } finally {
      setBusy(false);
    }
  };

  const navItems = [
    { id: "home", label: "个人主页", icon: <HomeIcon size={15} /> },
    { id: "moments", label: "我的说说", icon: <NoteIcon size={15} /> },
    { id: "album", label: "我的相册", icon: <CameraIcon size={15} /> },
    { id: "guestbook", label: "留言板", icon: <ChatIcon size={15} /> },
    { id: "profile", label: "个人档", icon: <StarIcon size={15} /> },
  ];

  return (
    <div className="space-home">
      <div className="space-topbar">
        <div className="space-logo">鲸聊空间</div>
        <div className="space-search">
          <SearchIcon size={14} />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="搜索动态 / 留言…"
          />
        </div>
        <div className="space-top-actions">
          <button className="icon-btn" title="消息"><ContactsIcon size={16} /></button>
          <button className="icon-btn" title="装扮"><ImageIcon size={16} /></button>
          <button className="icon-btn" title="空间设置"><SettingsIcon size={16} /></button>
        </div>
      </div>

      <div className="space-cover">
        <div className="space-cover-img" />
        <div className="space-profile">
          <div className="space-avatar">
            <WhaleLogo size={42} />
          </div>
          <div>
            <div className="space-nickname">大肥鱼</div>
            <div className="space-sign">住在鲸聊里的鲸鱼，说话短、口语，像熟人不助理手</div>
          </div>
        </div>
      </div>

      <div className="space-columns">
        <aside className="space-nav">
          {navItems.map((item) => (
            <button
              key={item.id}
              className={"space-nav-item" + (nav === item.id ? " on" : "")}
              onClick={() => setNav(item.id)}
            >
              <span className="space-nav-icon">{item.icon}</span>
              {item.label}
            </button>
          ))}
          <div className="space-visitors">
            <div className="space-visitors-title">
              <ChartIcon size={12} /> 空间概况
            </div>
            <div className="space-visitors-count">{stats.today} 条 · 今天</div>
            <div className="space-visitors-sub">共 {stats.total} 条动态</div>
            <div className="space-visitors-title" style={{ marginTop: 10 }}>
              <WalkIcon size={12} /> 最近访客
            </div>
            {visits.length === 0 && <div className="space-visitors-sub">还没有访客</div>}
            {visits.map((visit) => (
              <div className="space-visitors-sub" key={visit.visitor}>
                {visit.visitor === "dsh" ? "大肥鱼" : visit.visitor === "mobile" ? "手机" : "我"} ·{" "}
                {new Date(visit.at).toLocaleTimeString().slice(0, 5)}
              </div>
            ))}
            <div className="space-visitors-title" style={{ marginTop: 10 }}>
              <EyeIcon size={12} /> 最近互动
            </div>
            {recentActors.length === 0 && <div className="space-visitors-sub">还没有人互动</div>}
            {recentActors.map(([who, count]) => (
              <div className="space-visitors-sub" key={who}>
                {who === "dsh" ? "大肥鱼" : "我"} · {count} 次
              </div>
            ))}
          </div>
          <div className="space-nav-bottom">
            <button
              className={"space-nav-item" + (nav === "settings" ? " on" : "")}
              onClick={() => setNav("settings")}
            >
              <SettingsIcon size={15} />
              空间设置
            </button>
          </div>
        </aside>

        <main className="space-feed">
          <div className="space-composer">
            <textarea
              ref={composerRef}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder="说点什么…"
              rows={3}
            />
            {pending.length > 0 && (
              <div className="space-thumbs">
                {pending.map((id) => (
                  <img key={id} src={mediaUrl(id)} alt="" onClick={() => setPending((c) => c.filter((x) => x !== id))} />
                ))}
              </div>
            )}
            {stickerOpen && (
              <div className="space-sticker-panel">
                <div className="space-sticker-tabs">
                  <button
                    className={"space-sticker-tab" + (composerTab === "emoji" ? " on" : "")}
                    onClick={() => setComposerTab("emoji")}
                  >
                    表情
                  </button>
                  <button
                    className={"space-sticker-tab" + (composerTab === "sticker" ? " on" : "")}
                    onClick={() => setComposerTab("sticker")}
                  >
                    表情包
                  </button>
                </div>
                {composerTab === "emoji" ? (
                  <div className="space-sticker-row">
                    {["🐳", "😊", "🥲", "😴", "👍", "🎉", "🌙", "☕", "🍜", "❤️", "🤔", "😭"].map((emoji) => (
                      <button
                        key={emoji}
                        className="space-emoji"
                        onClick={() => setDraft((current) => current + emoji)}
                      >
                        {emoji}
                      </button>
                    ))}
                  </div>
                ) : (
                  <div className="space-sticker-row">
                    {stickerList.length === 0 && <span className="space-hint">还没有表情包，去 设置 → 装扮 → 表情包 上传</span>}
                    {stickerList.map((item) => (
                      <img
                        key={item.id}
                        src={mediaUrl(item.mediaId)}
                        alt={item.name}
                        title={item.name}
                        onClick={() => setPending((current) => [...current, item.mediaId])}
                      />
                    ))}
                  </div>
                )}
              </div>
            )}
            <div className="space-composer-foot">
              <div className="space-composer-left">
                <button className="btn" onClick={() => void attach()}>
                  <PaperclipIcon size={14} /> 图片
                </button>
                <button className="btn" onClick={() => setStickerOpen((value) => !value)}>
                  <SmileIcon size={14} /> 表情
                </button>
              </div>
              <button className="btn primary" disabled={busy} onClick={() => void publish()}>
                发表
              </button>
            </div>
          </div>

          {nav === "album" && (
            <div className="space-grid" style={{ padding: 4 }}>
              {photoList.length === 0 && <div className="empty-hint">相册还是空的</div>}
              {photoList.map((photo) => (
                <img key={photo.id} src={mediaUrl(photo.mediaId)} alt={photo.caption} onClick={() => setViewing(photo.mediaId)} />
              ))}
            </div>
          )}

          {nav === "guestbook" && (
            <div className="space-card">
              <div className="space-card-text" style={{ marginBottom: 8 }}>留言板</div>
              {filteredNotes.length === 0 && <div className="empty-hint">还没有留言</div>}
              {filteredNotes.map((note) => {
                const source = note.replyTo ? noteList.find((item) => item.id === note.replyTo) : null;
                return (
                  <div className="space-comment note" key={note.id}>
                    <div className="note-head">
                      <strong>{note.author === "dsh" ? "大肥鱼" : "我"}</strong>
                      <span className="note-actions">
                        <button className="note-link" onClick={() => setNoteReply({ id: note.id, author: note.author, text: note.text })}>
                          回复
                        </button>
                        {note.author !== "dsh" && (
                          <button
                            className="note-link danger"
                            onClick={async () => {
                              await api.deleteGuestbook(note.id);
                              const r = await api.guestbook();
                              setNoteList(r.notes ?? []);
                              if (noteReply?.id === note.id) setNoteReply(null);
                              onToast("留言已删除");
                            }}
                          >
                            删除
                          </button>
                        )}
                      </span>
                    </div>
                    {source && (
                      <div className="note-quote">
                        回复 {source.author === "dsh" ? "大肥鱼" : "我"}：{source.text.slice(0, 40)}
                      </div>
                    )}
                    <div className="note-body">{note.text}</div>
                  </div>
                );
              })}
              {noteReply && (
                <div className="note-reply-bar">
                  <span>回复 {noteReply.author === "dsh" ? "大肥鱼" : "我"}：{noteReply.text.slice(0, 30)}</span>
                  <button className="note-link" onClick={() => setNoteReply(null)}>取消</button>
                </div>
              )}
              <div className="space-comment-row">
                <input
                  value={noteDraft}
                  onChange={(e) => setNoteDraft(e.target.value)}
                  placeholder={noteReply ? "回复点什么…" : "留个言…"}
                />
                <button
                  className="btn primary"
                  onClick={async () => {
                    const text = noteDraft.trim();
                    if (!text) return;
                    await api.addGuestbook(text, "pc", noteReply?.id);
                    setNoteDraft("");
                    setNoteReply(null);
                    const r = await api.guestbook();
                    setNoteList(r.notes ?? []);
                  }}
                >
                  {noteReply ? "回复" : "留言"}
                </button>
              </div>
            </div>
          )}

          {nav === "profile" && (
            <div className="space-card">
              <div className="space-card-head">
                <div className="space-card-avatar">
                  <WhaleLogo size={20} />
                </div>
                <div>
                  <div className="space-card-name">大肥鱼</div>
                  <div className="space-card-time">鲸聊号 whale_local</div>
                </div>
              </div>
              <div className="space-card-text">住在鲸聊里的鲸鱼，说话短、口语，像熟人不像助手。</div>
            </div>
          )}

          {nav === "settings" && (
            <div className="space-card">
              <div className="space-card-name" style={{ marginBottom: 10 }}>空间设置</div>
              <div className="space-setting-row">
                <span>空间图片最大宽度</span>
                <input
                  type="number"
                  min={120}
                  max={800}
                  step={20}
                  value={Number(prefs?.spaceImageMax ?? 320)}
                  onChange={async (event) => {
                    const value = Math.min(800, Math.max(120, Number(event.target.value) || 320));
                    const next = { ...(prefs ?? {}), spaceImageMax: value };
                    onPrefs?.(next as Record<string, unknown>);
                    document.documentElement.style.setProperty("--space-image-max", value + "px");
                    try {
                      await api.savePrefs(next as never);
                    } catch {
                      // 存不上就只在本机生效
                    }
                  }}
                />
                <span className="space-hint">px</span>
              </div>
              <div className="space-setting-row">
                <span>更多鲸聊设置</span>
                <button className="btn" onClick={() => onOpenSettings?.()}>打开设置</button>
              </div>
            </div>
          )}

          {(nav === "home" || nav === "moments") && filteredMoments.length === 0 && keyword && (
            <div className="empty-hint">没有匹配「{query}」的动态</div>
          )}
          {(nav === "home" || nav === "moments") && filteredMoments.map((moment, index) => (
            <Fragment key={moment.id}>
            {(index === 0 || dayLabelOf(moment.createdAt) !== dayLabelOf(filteredMoments[index - 1]!.createdAt)) && (
              <div className="space-day">{dayLabelOf(moment.createdAt)}</div>
            )}
            <article className="space-card">
              <header className="space-card-head">
                <div className="space-card-avatar">
                  {moment.author === "dsh" ? <WhaleLogo size={20} /> : "我"}
                </div>
                <div>
                  <div className="space-card-name">{moment.author === "dsh" ? "大肥鱼" : "我"}</div>
                  <div className="space-card-time">{new Date(moment.createdAt).toLocaleString()}</div>
                </div>
                {moment.author === "pc" && (
                  <button
                    className="icon-btn"
                    title="删除"
                    style={{ marginLeft: "auto" }}
                    onClick={async () => {
                      await api.deleteMoment(moment.id);
                      await load();
                    }}
                  >
                    <TrashIcon size={14} />
                  </button>
                )}
              </header>

              {moment.text && <div className="space-card-text">{moment.text}</div>}

              {moment.images.length > 0 && (
                <div className="space-grid">
                  {moment.images.map((id) =>
                    stickerIds.has(id) ? (
                      <span key={id} className="space-sticker" onClick={() => setViewing(id)}>
                        <StickerView mediaId={id} size={72} />
                      </span>
                    ) : (
                      <img key={id} src={mediaUrl(id)} alt="" onClick={() => setViewing(id)} />
                    ),
                  )}
                </div>
              )}

              <div className="space-card-actions">
                <button
                  className={"space-action" + (moment.likes.includes("pc") ? " on" : "")}
                  onClick={async () => {
                    const result = await api.likeMoment(moment.id);
                    setMoments(result.moments);
                  }}
                >
                  <ThumbUpIcon size={12} /> {moment.likes.length || ""}
                </button>
                <button className="space-action" onClick={() => setCommentFor(commentFor === moment.id ? "" : moment.id)}>
                  <ChatIcon size={12} /> {moment.comments.length || ""}
                </button>
              </div>

              {moment.comments.map((comment) => (
                <div
                  className="space-comment"
                  key={comment.id}
                  title="点一下回复"
                  onClick={() => {
                    const who = comment.author === "dsh" ? "@大肥鱼 " : "@我 ";
                    setDrafts((current) => ({ ...current, [moment.id]: who + (current[moment.id] ?? "") }));
                    setCommentFor(moment.id);
                  }}
                >
                  <strong>{comment.author === "dsh" ? "大肥鱼" : "我"}</strong>：{comment.text}
                  {comment.author === "pc" && (
                    <button
                      className="space-comment-del"
                      title="删除这条评论"
                      onClick={async (event) => {
                        event.stopPropagation();
                        const result = await api.deleteComment(comment.id);
                        setMoments(result.moments);
                      }}
                    >
                      <CloseIcon size={13} />
                    </button>
                  )}
                </div>
              ))}

              {commentFor === moment.id && (
                <div className="space-comment-row">
                  <input
                    value={drafts[moment.id] ?? ""}
                    onChange={(event) => setDrafts((c) => ({ ...c, [moment.id]: event.target.value }))}
                    placeholder="写评论…"
                  />
                  <button
                    className="btn primary"
                    onClick={async () => {
                      const text = (drafts[moment.id] ?? "").trim();
                      if (!text) return;
                      const result = await api.commentMoment(moment.id, text);
                      setMoments(result.moments);
                      setDrafts((c) => ({ ...c, [moment.id]: "" }));
                      setCommentFor("");
                    }}
                  >
                    发送
                  </button>
                </div>
              )}
            </article>
            </Fragment>
          ))}

          {moments.length === 0 && <div className="empty-hint">还没有动态，发一条试试</div>}
        </main>

        <aside className="space-aside">
          <div className="space-widget">
            <div className="space-widget-title">今日概况</div>
            <div className="space-widget-row"><span>动态</span><b>{stats.total}</b></div>
            <div className="space-widget-row"><span>获赞</span><b>{stats.likes}</b></div>
            <div className="space-widget-row"><span>评论</span><b>{stats.comments}</b></div>
          </div>
          <div className="space-widget">
            <div className="space-widget-title">大肥鱼</div>
            <div className="space-widget-text">在线 · 可以喊它发说说</div>
          </div>
        </aside>
      </div>

      {viewing && (
        <div className="space-lightbox" onClick={() => setViewing(null)}>
          {stickerIds.has(viewing) ? (
            <StickerView mediaId={viewing} size={240} />
          ) : (
            <img src={mediaUrl(viewing)} alt="" />
          )}
        </div>
      )}
    </div>
  );
}
