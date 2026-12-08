import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, mediaUrl } from "../api";
import type { Prefs, SpaceMoment, SpaceNote, SpacePhoto } from "../types";
import { CloseIcon, HeartIconStateful, PaperclipIcon, PlusIcon, TrashIcon, UserIcon, WhaleLogo } from "../Icons";

type Tab = "moments" | "album" | "guestbook" | "dress";
type FeedKind = "moment" | "photo" | "note";

const TABS: { id: Tab; label: string }[] = [
  { id: "moments", label: "动态" },
  { id: "album", label: "相册" },
  { id: "guestbook", label: "留言" },
  { id: "dress", label: "装扮" },
];

const THEMES: { id: string; name: string; bg: string; accent: string }[] = [
  { id: "bili", name: "B站粉", bg: "linear-gradient(160deg,#fff5f8,#e8f7fd)", accent: "#fb7299" },
  { id: "sky", name: "晴空蓝", bg: "linear-gradient(160deg,#eef7ff,#e6f0ff)", accent: "#00a1d6" },
  { id: "matcha", name: "抹茶", bg: "linear-gradient(160deg,#f2f9ee,#e9f5e4)", accent: "#6fbf73" },
  { id: "sakura", name: "夜樱", bg: "linear-gradient(160deg,#fdeef4,#f6e8f5)", accent: "#e06c9f" },
  { id: "night", name: "深夜", bg: "linear-gradient(160deg,#1b1d24,#23252e)", accent: "#7aa2ff" },
];

function timeAgo(ts: number): string {
  const diff = Date.now() - ts;
  if (diff < 60_000) return "刚刚";
  if (diff < 3_600_000) return Math.floor(diff / 60_000) + " 分钟前";
  if (diff < 86_400_000) return Math.floor(diff / 3_600_000) + " 小时前";
  const date = new Date(ts);
  return date.getMonth() + 1 + "月" + date.getDate() + "日";
}

export default function SpaceView({
  prefs,
  onPrefs,
  onToast,
  onClose,
  initialTab = "moments",
  chrome = true,
}: {
  prefs: Prefs;
  onPrefs: (prefs: Prefs) => void;
  onToast: (text: string) => void;
  onClose: () => void;
  initialTab?: Tab;
  chrome?: boolean;
}) {
  const [tab, setTab] = useState<Tab>(initialTab);
  const [moments, setMoments] = useState<SpaceMoment[]>([]);
  const [photos, setPhotos] = useState<SpacePhoto[]>([]);
  const [notes, setNotes] = useState<SpaceNote[]>([]);
  const [draft, setDraft] = useState("");
  const [pendingImages, setPendingImages] = useState<string[]>([]);
  const [commentDraft, setCommentDraft] = useState<Record<string, string>>({});
  const [noteDraft, setNoteDraft] = useState("");
  const [viewing, setViewing] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [filters, setFilters] = useState<Record<FeedKind, boolean>>({ moment: true, photo: true, note: true });

  /** 把说说、相册更新、留言揉成一条时间线。 */
  const feed = useMemo(() => {
    type Item =
      | { kind: "moment"; at: number; moment: SpaceMoment }
      | { kind: "photo"; at: number; photo: SpacePhoto }
      | { kind: "note"; at: number; note: SpaceNote };
    const items: Item[] = [];
    if (filters.moment) for (const moment of moments) items.push({ kind: "moment", at: moment.createdAt, moment });
    if (filters.photo) for (const photo of photos) items.push({ kind: "photo", at: photo.createdAt, photo });
    if (filters.note) for (const note of notes) items.push({ kind: "note", at: note.createdAt, note });
    return items.sort((a, b) => b.at - a.at);
  }, [moments, photos, notes, filters]);

  const load = useCallback(async () => {
    try {
      const [m, p, g] = await Promise.all([api.moments(), api.photos(), api.guestbook()]);
      setMoments(m.moments);
      setPhotos(p.photos);
      setNotes(g.notes);
    } catch (error) {
      onToast(error instanceof Error ? error.message : "空间加载失败");
    }
  }, [onToast]);

  useEffect(() => {
    void load();
  }, [load]);

  const attach = async () => {
    const files = (await window.whale?.openFiles()) ?? [];
    for (const file of files) {
      if (!/^image\//.test(file.name.toLowerCase()) && !/\.(png|jpe?g|gif|webp|bmp)$/i.test(file.name)) continue;
      const mime = /\.(png)$/i.test(file.name) ? "image/png" : "image/jpeg";
      const record = await api.upload(file.data, file.name, mime);
      setPendingImages((current) => [...current, record.id]);
    }
  };

  const publish = async () => {
    if (busy) return;
    if (!draft.trim() && pendingImages.length === 0) return;
    setBusy(true);
    try {
      await api.postMoment(draft.trim(), pendingImages);
      setDraft("");
      setPendingImages([]);
      await load();
      onToast("发好了");
    } catch (error) {
      onToast(error instanceof Error ? error.message : "发送失败");
    } finally {
      setBusy(false);
    }
  };

  const addToAlbum = async () => {
    const files = (await window.whale?.openFiles()) ?? [];
    for (const file of files) {
      const mime = /\.(png)$/i.test(file.name) ? "image/png" : "image/jpeg";
      const record = await api.upload(file.data, file.name, mime);
      await api.addPhoto(record.id, "", "默认");
    }
    await load();
    onToast("已放进相册");
  };

  const dress = (prefs.decor ?? {}) as { theme?: string; wallpaper?: string; bubble?: string; ring?: boolean };

  return (
    <div className="space">
      {chrome && (
        <div className="space-head">
          <button className="icon-btn" title="回到聊天" onClick={onClose}>
            <CloseIcon size={16} />
          </button>
          <div className="space-title">我的空间</div>
          <div className="row" style={{ gap: 6 }}>
            {TABS.map((item) => (
              <button
                key={item.id}
                className={"btn" + (tab === item.id ? " primary" : "")}
                style={{ padding: "5px 14px", fontSize: 12.5 }}
                onClick={() => setTab(item.id)}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="space-body">
        {tab === "moments" && (
          <>
            <div className="composer-card">
              <textarea
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                placeholder="说点什么…"
                rows={3}
              />
              {pendingImages.length > 0 && (
                <div className="space-thumbs">
                  {pendingImages.map((id) => (
                    <img key={id} src={mediaUrl(id)} alt="" onClick={() => setViewing(id)} />
                  ))}
                </div>
              )}
              <div className="row between" style={{ marginTop: 8 }}>
                <button className="btn" onClick={() => void attach()}>
                  <PaperclipIcon size={14} /> 图片
                </button>
                <button className="btn primary" disabled={busy} onClick={() => void publish()}>
                  发表
                </button>
              </div>
            </div>

            <div className="feed-filters">
              {[
                { id: "moment", label: "说说" },
                { id: "photo", label: "相册更新" },
                { id: "note", label: "留言" },
              ].map((item) => (
                <button
                  key={item.id}
                  className={"feed-chip" + (filters[item.id as FeedKind] ? " on" : "")}
                  onClick={() => setFilters((current) => ({ ...current, [item.id]: !current[item.id as FeedKind] }))}
                >
                  {item.label}
                </button>
              ))}
            </div>

            {feed.map((item) => {
              if (item.kind === "photo") {
                const photo = item.photo;
                return (
                  <div className="moment" key={photo.id}>
                    <div className="moment-head">
                      <div className="avatar tiny">我</div>
                      <div style={{ flex: 1 }}>
                        <div className="moment-name">我</div>
                        <div className="moment-time">上传了照片 · {timeAgo(photo.createdAt)}</div>
                      </div>
                    </div>
                    <div className="moment-images single">
                      <img src={mediaUrl(photo.mediaId)} alt="" onClick={() => setViewing(photo.mediaId)} />
                    </div>
                  </div>
                );
              }
              if (item.kind === "note") {
                const note = item.note;
                return (
                  <div className="moment" key={note.id}>
                    <div className="moment-head">
                      <div className={"avatar tiny " + (note.author === "dsh" ? "ai" : "")}>
                        {note.author === "dsh" ? <WhaleLogo size={14} /> : <UserIcon size={13} />}
                      </div>
                      <div style={{ flex: 1 }}>
                        <div className="moment-name">{note.author === "dsh" ? "大肥鱼" : "我"}</div>
                        <div className="moment-time">在留言板留言 · {timeAgo(note.createdAt)}</div>
                      </div>
                    </div>
                    <div className="moment-text">{note.text}</div>
                  </div>
                );
              }
              const moment = item.moment;
              return (
                <div className="moment" key={moment.id}>
                  <div className="moment-head">
                    <div className={"avatar tiny " + (moment.author === "dsh" ? "ai" : "")}>
                      {moment.author === "dsh" ? <WhaleLogo size={14} /> : <UserIcon size={13} />}
                    </div>
                    <div style={{ flex: 1 }}>
                      <div className="moment-name">{moment.author === "dsh" ? "大肥鱼" : "我"}</div>
                      <div className="moment-time">{timeAgo(moment.createdAt)}</div>
                    </div>
                    <button
                      className="icon-btn"
                      title="删除"
                      onClick={async () => {
                        await api.deleteMoment(moment.id);
                        await load();
                      }}
                    >
                      <TrashIcon size={14} />
                    </button>
                  </div>
                  {moment.text && <div className="moment-text">{moment.text}</div>}
                  {moment.images.length > 0 && (
                    <div className={"moment-images" + (moment.images.length === 1 ? " single" : "")}>
                      {moment.images.map((id) => (
                        <img key={id} src={mediaUrl(id)} alt="" onClick={() => setViewing(id)} />
                      ))}
                    </div>
                  )}
                  <div className="moment-foot">
                    <button
                      className={"like-btn" + (moment.likes.includes("pc") ? " on" : "")}
                      onClick={async () => {
                        const result = await api.likeMoment(moment.id);
                        setMoments(result.moments);
                      }}
                    >
                      <HeartIconStateful size={13} filled={moment.likes.includes("pc")} /> {moment.likes.length || ""}
                    </button>
                    <span className="moment-count">
                      {moment.comments.length ? moment.comments.length + " 条评论" : ""}
                    </span>
                  </div>
                  {moment.comments.map((comment) => (
                    <div className="moment-comment" key={comment.id}>
                      <strong>{comment.author === "dsh" ? "大肥鱼" : "我"}</strong>：{comment.text}
                    </div>
                  ))}
                  <div className="row" style={{ marginTop: 6 }}>
                    <input
                      className="space-input"
                      value={commentDraft[moment.id] ?? ""}
                      placeholder="评论…"
                      onChange={(event) =>
                        setCommentDraft((current) => ({ ...current, [moment.id]: event.target.value }))
                      }
                      onKeyDown={async (event) => {
                        if (event.key !== "Enter") return;
                        const text = (commentDraft[moment.id] ?? "").trim();
                        if (!text) return;
                        const result = await api.commentMoment(moment.id, text);
                        setMoments(result.moments);
                        setCommentDraft((current) => ({ ...current, [moment.id]: "" }));
                      }}
                    />
                  </div>
                </div>
              );
            })}
            {feed.length === 0 && <div className="empty-hint">这里还空着，发第一条试试</div>}
          </>
        )}
        {tab === "album" && (
          <>
            <div className="row between" style={{ marginBottom: 10 }}>
              <div className="hint" style={{ textAlign: "left" }}>{photos.length} 张照片</div>
              <button className="btn primary" onClick={() => void addToAlbum()}>
                <PlusIcon size={14} /> 添加照片
              </button>
            </div>
            <div className="album-grid">
              {photos.map((photo) => (
                <div className="album-item" key={photo.id}>
                  <img src={mediaUrl(photo.mediaId)} alt="" onClick={() => setViewing(photo.mediaId)} />
                  <button
                    className="icon-btn album-del"
                    onClick={async () => {
                      await api.deletePhoto(photo.id);
                      await load();
                    }}
                  >
                    <CloseIcon size={12} />
                  </button>
                </div>
              ))}
            </div>
            {photos.length === 0 && <div className="empty-hint">相册还是空的</div>}
          </>
        )}

        {tab === "guestbook" && (
          <>
            <div className="composer-card">
              <textarea
                value={noteDraft}
                onChange={(event) => setNoteDraft(event.target.value)}
                placeholder="在留言板上写点什么…"
                rows={2}
              />
              <div className="row between" style={{ marginTop: 8 }}>
                <span className="hint" style={{ textAlign: "left" }}>大肥鱼也会来看</span>
                <button
                  className="btn primary"
                  onClick={async () => {
                    if (!noteDraft.trim()) return;
                    await api.addGuestbook(noteDraft.trim());
                    setNoteDraft("");
                    await load();
                  }}
                >
                  留言
                </button>
              </div>
            </div>
            {notes.map((note) => (
              <div className="note" key={note.id}>
                <div className={"avatar tiny " + (note.author === "dsh" ? "ai" : "")}>
                  {note.author === "dsh" ? <WhaleLogo size={14} /> : <UserIcon size={13} />}
                </div>
                <div style={{ flex: 1 }}>
                  <div className="note-text">{note.text}</div>
                  <div className="moment-time">
                    {note.author === "dsh" ? "大肥鱼" : "我"} · {timeAgo(note.createdAt)}
                  </div>
                </div>
                <button
                  className="icon-btn"
                  onClick={async () => {
                    await api.deleteGuestbook(note.id);
                    await load();
                  }}
                >
                  <TrashIcon size={13} />
                </button>
              </div>
            ))}
            {notes.length === 0 && <div className="empty-hint">留言板还是空的</div>}
          </>
        )}

        {tab === "dress" && (
          <>
            <div className="dress-title">主题</div>
            <div className="dress-grid">
              {THEMES.map((theme) => (
                <button
                  key={theme.id}
                  className={"theme-card" + ((dress.theme ?? "bili") === theme.id ? " on" : "")}
                  style={{ background: theme.bg }}
                  onClick={async () => {
                    const result = await api.savePrefs({
                      accent: theme.accent,
                      theme: theme.id === "night" ? "dark" : "light",
                      decor: { ...dress, theme: theme.id },
                    } as Prefs);
                    onPrefs(result.prefs);
                  }}
                >
                  <span style={{ color: theme.accent }}>{theme.name}</span>
                </button>
              ))}
            </div>

            <div className="dress-title" style={{ marginTop: 18 }}>气泡</div>
            <div className="row" style={{ gap: 8 }}>
              {[
                { id: "round", label: "圆润" },
                { id: "square", label: "方正" },
                { id: "glass", label: "通透" },
              ].map((item) => (
                <button
                  key={item.id}
                  className={"btn" + ((dress.bubble ?? "round") === item.id ? " primary" : "")}
                  onClick={async () => {
                    const result = await api.savePrefs({
                      decor: { ...dress, bubble: item.id },
                      bubbleRadius: item.id === "square" ? 8 : item.id === "glass" ? 18 : 22,
                    } as Prefs);
                    onPrefs(result.prefs);
                  }}
                >
                  {item.label}
                </button>
              ))}
            </div>

            <div className="dress-title" style={{ marginTop: 18 }}>头像光环</div>
            <div className="row">
              <button
                className={"switch" + (dress.ring !== false ? " on" : "")}
                onClick={async () => {
                  const result = await api.savePrefs({ decor: { ...dress, ring: dress.ring === false } } as Prefs);
                  onPrefs(result.prefs);
                }}
                aria-label="头像光环"
              />
              <span className="hint" style={{ marginLeft: 10 }}>给头像加一圈渐变光</span>
            </div>
          </>
        )}
      </div>

      {viewing && (
        <div className="backdrop" onClick={() => setViewing(null)}>
          <img className="lightbox" src={mediaUrl(viewing)} alt="" onClick={(event) => event.stopPropagation()} />
        </div>
      )}
    </div>
  );
}

/** 信息：谁赞了你、谁评论了你。 */
export function NotifyPanel({ refreshKey }: { refreshKey: number }) {
  const [alerts, setAlerts] = useState<{ id: string; text: string; at: number }[]>([]);

  useEffect(() => {
    api.moments()
      .then((result) => {
        const list: { id: string; text: string; at: number }[] = [];
        for (const moment of result.moments) {
          if (moment.author !== "pc") continue;
          for (const comment of moment.comments) {
            if (comment.author === "dsh") {
              list.push({ id: comment.id, text: "大肥鱼评论了你：" + comment.text, at: comment.createdAt });
            }
          }
          if (moment.likes.includes("dsh")) {
            list.push({ id: "like-" + moment.id, text: "大肥鱼赞了你的说说：" + moment.text.slice(0, 24), at: moment.createdAt });
          }
        }
        setAlerts(list.sort((a, b) => b.at - a.at));
      })
      .catch(() => undefined);
  }, [refreshKey]);

  if (alerts.length === 0) return <div className="empty-hint">还没有新的互动</div>;
  return (
    <div className="notify-list">
      {alerts.map((item) => (
        <div className="note" key={item.id}>
          <div className="avatar tiny ai"><WhaleLogo size={13} /></div>
          <div style={{ flex: 1 }}>
            <div className="note-text">{item.text}</div>
            <div className="moment-time">{timeAgo(item.at)}</div>
          </div>
        </div>
      ))}
    </div>
  );
}
