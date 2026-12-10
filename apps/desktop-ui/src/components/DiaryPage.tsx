import { useCallback, useEffect, useRef, useState } from "react";
import { api, mediaUrl, type DiaryEntry, type DiaryMedia } from "../api";
import { BookIcon, CloseIcon, FileIcon, ImageIcon, PaperclipIcon, SmileIcon, TrashIcon, WhaleLogo } from "../Icons";
import { StickerView } from "../sticker/StickerView";
import { fetchWithToken } from "../api";

/** 2026-12-05 → 2026年12月5日（日记只标日期，不写几点）。 */
export function formatDiaryDate(date: string): string {
  const [year, month, day] = date.split("-").map(Number);
  if (!year || !month || !day) return date;
  return year + "年" + month + "月" + day + "日";
}

function weekday(date: string): string {
  const [year, month, day] = date.split("-").map(Number);
  const names = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];
  const parsed = new Date(year, (month ?? 1) - 1, day);
  return Number.isNaN(parsed.getTime()) ? "" : names[parsed.getDay()];
}

function today(): string {
  const now = new Date();
  const pad = (value: number) => String(value).padStart(2, "0");
  return now.getFullYear() + "-" + pad(now.getMonth() + 1) + "-" + pad(now.getDate());
}

/** 每天可选的几个心情（存中文短词，插件那边写日记也用同一套字）。 */
export const MOODS: { id: string; emoji: string }[] = [
  { id: "开心", emoji: "😊" },
  { id: "平静", emoji: "😌" },
  { id: "想你", emoji: "🥰" },
  { id: "累", emoji: "😮‍💨" },
  { id: "困", emoji: "🥱" },
  { id: "难过", emoji: "😢" },
  { id: "生气", emoji: "😤" },
  { id: "兴奋", emoji: "🤩" },
];

/** 心情 → emoji；不是预设里的词就给个中性脸。 */
export function moodEmoji(mood?: string): string {
  if (!mood) return "";
  return MOODS.find((item) => item.id === mood)?.emoji ?? "🙂";
}

function bytesLabel(size?: number): string {
  if (!size) return "";
  if (size < 1024) return size + " B";
  if (size < 1048576) return (size / 1024).toFixed(0) + " KB";
  return (size / 1048576).toFixed(1) + " MB";
}

/** 左侧索引：列出有日记的日期，点一下在右边定位。 */
export function DiaryIndex({
  selected,
  onSelect,
  refreshKey = 0,
}: {
  selected: string | null;
  onSelect: (date: string) => void;
  refreshKey?: number;
}) {
  const [entries, setEntries] = useState<DiaryEntry[]>([]);

  useEffect(() => {
    let cancelled = false;
    api
      .diaries()
      .then((list) => {
        if (!cancelled) setEntries(list);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [refreshKey]);

  const dates = new Map<string, number>();
  const dateMood = new Map<string, string>();
  for (const item of entries) {
    dates.set(item.date, (dates.get(item.date) ?? 0) + 1);
    if (item.mood && !dateMood.has(item.date)) dateMood.set(item.date, item.mood);
  }

  return (
    <div className="diary-index">
      <div className="diary-index-head">
        <BookIcon size={14} />
        <span>日记本</span>
        <span className="diary-index-count">{entries.length}</span>
      </div>
      {dates.size === 0 && <div className="diary-index-empty">还没有日记</div>}
      {[...dates.entries()].map(([date, count]) => (
        <button
          key={date}
          className={"diary-index-item" + (selected === date ? " on" : "")}
          onClick={() => onSelect(date)}
        >
          <span className="diary-index-date">
            {dateMood.has(date) && <span className="diary-index-mood">{moodEmoji(dateMood.get(date))}</span>}
            {formatDiaryDate(date)}
          </span>
          <span className="diary-index-week">{count > 1 ? count + " 篇" : weekday(date)}</span>
        </button>
      ))}
    </div>
  );
}

/** 图片附件：加载失败就退回成文件行，别显示破图。 */
function DiaryImage({ mediaId, name, onPreview }: { mediaId: string; name?: string; onPreview: (url: string) => void }) {
  const [failed, setFailed] = useState(false);
  if (failed) {
    return (
      <a className="diary-file" href={mediaUrl(mediaId)} target="_blank" rel="noreferrer">
        <FileIcon size={15} />
        <span className="diary-file-name">{name ?? "图片"}</span>
      </a>
    );
  }
  return (
    <button className="diary-image" onClick={() => onPreview(mediaUrl(mediaId))} title={name ?? "查看"}>
      <img src={mediaUrl(mediaId)} alt={name ?? ""} onError={() => setFailed(true)} />
    </button>
  );
}

/** 一条日记：谁写的、日期、正文、附件。 */
function DiaryCard({
  entry,
  isMine,
  onDelete,
  onPreview,
  onToast,
  cardRef,
}: {
  entry: DiaryEntry;
  isMine: boolean;
  onDelete: () => void;
  onPreview: (url: string) => void;
  onToast: (text: string) => void;
  cardRef?: (node: HTMLElement | null) => void;
}) {
  return (
    <article className={"diary-card" + (isMine ? " mine" : "")} ref={cardRef}>
      <div className="diary-card-head">
        <span className={"diary-author " + (isMine ? "me" : "ai")}>
          {isMine ? "我" : <><WhaleLogo size={12} />大肥鱼</>}
        </span>
        <span className="diary-date-text">{formatDiaryDate(entry.date)}</span>
        <span className="diary-week">{weekday(entry.date)}</span>
        {entry.mood ? (
          <span className="diary-mood-chip" title="当天心情">
            {moodEmoji(entry.mood)} {entry.mood}
          </span>
        ) : null}
        {isMine && (
          <button className="diary-delete" title="删除这条" onClick={onDelete}>
            <TrashIcon size={13} />
          </button>
        )}
      </div>
      {entry.text && <p className="diary-text">{entry.text}</p>}
      {entry.media.length > 0 && (
        <div className="diary-media">
          {entry.media.map((item) =>
            item.kind === "sticker" ? (
              <div className="diary-sticker" key={item.mediaId}>
                <StickerView mediaId={item.mediaId} />
              </div>
            ) : item.kind === "image" || item.kind === "video" ? (
              <DiaryImage key={item.mediaId} mediaId={item.mediaId} name={item.name} onPreview={onPreview} />
            ) : (
              <a
                className="diary-file"
                key={item.mediaId}
                href={mediaUrl(item.mediaId)}
                target="_blank"
                rel="noreferrer"
                onClick={() => onToast("正在打开 " + (item.name ?? "文件"))}
              >
                <FileIcon size={15} />
                <span className="diary-file-name">{item.name ?? "文件"}</span>
                <span className="diary-file-size">{bytesLabel(item.size)}</span>
              </a>
            ),
          )}
        </div>
      )}
    </article>
  );
}

/** 写日记：文字 + 图片 / 表情包 / 文件。 */
function DiaryComposer({
  date,
  onDateChange,
  onPosted,
  onToast,
}: {
  /** 这篇日记写到哪一天 */
  date: string;
  onDateChange: (date: string) => void;
  onPosted: () => void;
  onToast: (text: string) => void;
}) {
  const [text, setText] = useState("");
  /** 当天心情，可空；只记心情不写字也行 */
  const [mood, setMood] = useState("");
  const [media, setMedia] = useState<DiaryMedia[]>([]);
  const [busy, setBusy] = useState(false);
  const [stickerOpen, setStickerOpen] = useState(false);
  const [stickers, setStickers] = useState<{ id: string; name: string; mediaId: string }[]>([]);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const imageRef = useRef<HTMLInputElement | null>(null);

  const uploadFiles = async (files: FileList | null, kind: "image" | "file") => {
    if (!files || files.length === 0) return;
    setBusy(true);
    try {
      for (const file of Array.from(files)) {
        const uploaded = await api.upload(new Uint8Array(await file.arrayBuffer()), file.name, file.type || "application/octet-stream");
        setMedia((current) => [
          ...current,
          { mediaId: uploaded.id, kind, name: file.name, size: uploaded.size },
        ]);
      }
    } catch (error) {
      onToast("上传失败：" + (error instanceof Error ? error.message : String(error)));
    } finally {
      setBusy(false);
    }
  };

  const openStickers = async () => {
    setStickerOpen((value) => !value);
    if (stickers.length === 0) {
      try {
        setStickers(await api.stickers());
      } catch {
        onToast("表情包加载失败");
      }
    }
  };

  const post = async () => {
    if (!text.trim() && media.length === 0 && !mood) return;
    setBusy(true);
    try {
      await api.addDiary({ text: text.trim(), media, author: "pc", date: date || today(), mood });
      setText("");
      setMood("");
      setMedia([]);
      setStickerOpen(false);
      onPosted();
    } catch (error) {
      onToast("写日记失败：" + (error instanceof Error ? error.message : String(error)));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="diary-composer">
      <div className="diary-composer-top">
        <label className="diary-date-pick" title="这篇日记写到哪一天（默认今天，也可以补以前的）">
          <span>写到</span>
          <input
            type="date"
            value={date}
            max={today()}
            onChange={(event) => onDateChange(event.target.value || today())}
          />
          <span className="diary-date-week">{weekday(date)}</span>
        </label>
        <div className="diary-moods" role="group" aria-label="今天的心情">
          {MOODS.map((item) => (
            <button
              key={item.id}
              type="button"
              className={"diary-mood" + (mood === item.id ? " on" : "")}
              title={"今天是" + item.id}
              onClick={() => setMood((current) => (current === item.id ? "" : item.id))}
            >
              <span className="diary-mood-face">{item.emoji}</span>
              {item.id}
            </button>
          ))}
        </div>
      </div>
      <textarea
        value={text}
        onChange={(event) => setText(event.target.value)}
        placeholder="今天心情怎么样？做了什么？随手记一句也行，会记到上面选的那一天。"
        rows={3}
      />
      {media.length > 0 && (
        <div className="diary-drafts">
          {media.map((item) => (
            <span className="diary-draft" key={item.mediaId}>
              {item.kind === "image" ? <ImageIcon size={12} /> : <FileIcon size={12} />}
              <span>{item.name ?? "附件"}</span>
              <button onClick={() => setMedia((current) => current.filter((one) => one.mediaId !== item.mediaId))}>
                <CloseIcon size={11} />
              </button>
            </span>
          ))}
        </div>
      )}
      {stickerOpen && (
        <div className="diary-sticker-panel">
          {stickers.length === 0 && <span className="diary-hint">还没有表情包</span>}
          {stickers.map((item) => (
            <button
              className="diary-sticker-pick"
              key={item.id}
              title={item.name}
              onClick={() => {
                setMedia((current) => [
                  ...current,
                  { mediaId: item.mediaId, kind: "sticker", name: item.name },
                ]);
                setStickerOpen(false);
              }}
            >
              <StickerView mediaId={item.mediaId} />
            </button>
          ))}
        </div>
      )}
      <div className="diary-composer-foot">
        <button className="icon-btn" title="加图片" disabled={busy} onClick={() => imageRef.current?.click()}>
          <ImageIcon size={16} />
        </button>
        <button className="icon-btn" title="加表情包" disabled={busy} onClick={() => void openStickers()}>
          <SmileIcon size={16} />
        </button>
        <button className="icon-btn" title="加文件" disabled={busy} onClick={() => fileRef.current?.click()}>
          <PaperclipIcon size={16} />
        </button>
        <input
          ref={imageRef}
          type="file"
          accept="image/*"
          multiple
          style={{ display: "none" }}
          onChange={(event) => {
            void uploadFiles(event.target.files, "image");
            event.target.value = "";
          }}
        />
        <input
          ref={fileRef}
          type="file"
          multiple
          style={{ display: "none" }}
          onChange={(event) => {
            void uploadFiles(event.target.files, "file");
            event.target.value = "";
          }}
        />
        <span className="diary-composer-hint">
          {formatDiaryDate(date)} · {weekday(date)}
          {mood ? " · 今天" + mood : ""} · 写给自己也给她看
        </span>
        <button
          className="btn primary"
          disabled={busy || (!text.trim() && media.length === 0 && !mood)}
          onClick={() => void post()}
        >
          {busy ? "保存中…" : "写进日记"}
        </button>
      </div>
    </div>
  );
}

/** 日记正文：两个人的日记按日期混排。 */
export default function DiaryPage({
  refreshKey = 0,
  selected,
  onSelect,
  onToast,
}: {
  refreshKey?: number;
  selected?: string | null;
  onSelect?: (date: string) => void;
  onToast: (text: string) => void;
}) {
  const [entries, setEntries] = useState<DiaryEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [refresh, setRefresh] = useState(0);
  const [preview, setPreview] = useState<string | null>(null);
  /** 正在写的那一天：默认今天，点某天的「补一篇」会切过去 */
  const [composeDate, setComposeDate] = useState(today());
  const cards = useRef<Record<string, HTMLElement | null>>({});
  const scroller = useRef<HTMLDivElement | null>(null);

  const load = useCallback(async () => {
    try {
      setEntries(await api.diaries());
    } catch {
      onToast("日记加载失败");
    } finally {
      setLoading(false);
    }
  }, [onToast]);

  useEffect(() => {
    void load();
  }, [load, refreshKey, refresh]);

  useEffect(() => {
    if (!selected) return;
    const node = entries
      .filter((item) => item.date === selected)
      .map((item) => cards.current[item.id])
      .find(Boolean);
    if (!node) return;
    node.scrollIntoView({ block: "center", behavior: "smooth" });
    node.classList.remove("focus-flash");
    void node.offsetWidth;
    node.classList.add("focus-flash");
    const timer = window.setTimeout(() => node.classList.remove("focus-flash"), 1800);
    return () => window.clearTimeout(timer);
  }, [selected, entries]);

  const remove = async (id: string) => {
    try {
      await api.removeDiary(id);
      setRefresh((value) => value + 1);
    } catch {
      onToast("删不掉，等一下再试");
    }
  };

  /** 给某一天补一篇：切日期并把写日记那块滚上来 */
  const writeFor = (date: string) => {
    setComposeDate(date);
    scroller.current?.scrollTo({ top: 0, behavior: "smooth" });
  };

  return (
    <div className="diary-page" ref={scroller}>
      <div className="diary-head">
        <div className="diary-head-left">
          <div className="diary-badge">
            <BookIcon size={18} />
          </div>
          <div>
            <div className="diary-title">日记本</div>
            <div className="diary-sub">每天记心情 + 今天做了什么；她每天写一篇，你随时都能写、补哪天都行，能带图片/表情包/文件</div>
          </div>
        </div>
        <button className="btn" onClick={() => setRefresh((value) => value + 1)} title="重新读取">
          刷新
        </button>
      </div>

      <DiaryComposer
        date={composeDate}
        onDateChange={setComposeDate}
        onPosted={() => setRefresh((value) => value + 1)}
        onToast={onToast}
      />

      {loading ? (
        <div className="diary-empty">正在翻日记本…</div>
      ) : entries.length === 0 ? (
        <div className="diary-empty">
          <BookIcon size={34} />
          <div>还没有日记</div>
          <div className="diary-empty-hint">你可以先写一篇，大肥鱼每天也会写</div>
        </div>
      ) : (
        <div className="diary-list">
          {entries.map((entry, index) => {
            const prev = entries[index - 1];
            const showDay = !prev || prev.date !== entry.date;
            // 这天所有心情（去重，按出现顺序）
            const dayMoods = showDay
              ? [...new Set(entries.filter((item) => item.date === entry.date && item.mood).map((item) => item.mood as string))]
              : [];
            return (
              <div key={entry.id} className="diary-entry">
                {showDay && (
                  <div className="diary-day">
                    <button className="diary-day-label" onClick={() => onSelect?.(entry.date)}>
                      {formatDiaryDate(entry.date)} · {weekday(entry.date)}
                    </button>
                    {dayMoods.length > 0 && (
                      <span className="diary-day-moods">
                        {dayMoods.map((mood) => (
                          <span className="diary-mood-chip" key={mood}>
                            {moodEmoji(mood)} {mood}
                          </span>
                        ))}
                      </span>
                    )}
                    <button className="diary-day-write" title="给这天补一篇" onClick={() => writeFor(entry.date)}>
                      补一篇
                    </button>
                  </div>
                )}
                <DiaryCard
                  entry={entry}
                  isMine={entry.author === "pc"}
                  onDelete={() => void remove(entry.id)}
                  onPreview={(url) => setPreview(url)}
                  onToast={onToast}
                  cardRef={(node) => {
                    cards.current[entry.id] = node;
                  }}
                />
              </div>
            );
          })}
        </div>
      )}

      {preview && (
        <div className="backdrop" onClick={() => setPreview(null)}>
          <img className="preview-image" src={preview} alt="" onClick={(event) => event.stopPropagation()} />
        </div>
      )}
    </div>
  );
}
