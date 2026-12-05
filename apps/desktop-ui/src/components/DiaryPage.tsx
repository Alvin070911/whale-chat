import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../api";
import { BookIcon } from "../Icons";

export type Diary = { date: string; text: string; mood: string; createdAt: number; updatedAt: number };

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

/** 左侧索引：只列日期，点一下在右边定位到那天。 */
export function DiaryIndex({
  selected,
  onSelect,
  refreshKey = 0,
}: {
  selected: string | null;
  onSelect: (date: string) => void;
  refreshKey?: number;
}) {
  const [diaries, setDiaries] = useState<Diary[]>([]);

  useEffect(() => {
    let cancelled = false;
    api
      .diaries()
      .then((list) => {
        if (!cancelled) setDiaries(list);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [refreshKey]);

  return (
    <div className="diary-index">
      <div className="diary-index-head">
        <BookIcon size={14} />
        <span>日记本</span>
        <span className="diary-index-count">{diaries.length}</span>
      </div>
      {diaries.length === 0 && <div className="diary-index-empty">还没有日记</div>}
      {diaries.map((item) => (
        <button
          key={item.date}
          className={"diary-index-item" + (selected === item.date ? " on" : "")}
          onClick={() => onSelect(item.date)}
        >
          <span className="diary-index-date">{formatDiaryDate(item.date)}</span>
          <span className="diary-index-week">{weekday(item.date)}</span>
        </button>
      ))}
    </div>
  );
}

/**
 * 日记正文：大肥鱼每天写一篇，按日期倒序。
 * 和「说说」不同——这里是他自己的心情和日常，不是发给别人看的内容。
 */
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
  const [diaries, setDiaries] = useState<Diary[]>([]);
  const [loading, setLoading] = useState(true);
  const cards = useRef<Record<string, HTMLElement | null>>({});

  const load = useCallback(async () => {
    try {
      setDiaries(await api.diaries());
    } catch {
      onToast("日记加载失败");
    } finally {
      setLoading(false);
    }
  }, [onToast]);

  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  useEffect(() => {
    if (!selected) return;
    const node = cards.current[selected];
    if (!node) return;
    node.scrollIntoView({ block: "center", behavior: "smooth" });
    node.classList.remove("focus-flash");
    void node.offsetWidth;
    node.classList.add("focus-flash");
    const timer = window.setTimeout(() => node.classList.remove("focus-flash"), 1800);
    return () => window.clearTimeout(timer);
  }, [selected, diaries]);

  return (
    <div className="diary-page">
      <div className="diary-head">
        <div className="diary-head-left">
          <div className="diary-badge">
            <BookIcon size={18} />
          </div>
          <div>
            <div className="diary-title">大肥鱼的日记</div>
            <div className="diary-sub">每天一篇，写写今天的心情和日常</div>
          </div>
        </div>
        <button className="btn" onClick={() => void load()} title="重新读取">
          刷新
        </button>
      </div>

      {loading ? (
        <div className="diary-empty">正在翻日记本…</div>
      ) : diaries.length === 0 ? (
        <div className="diary-empty">
          <BookIcon size={34} />
          <div>还没有日记</div>
          <div className="diary-empty-hint">每天睡前，大肥鱼会写一篇放进来</div>
        </div>
      ) : (
        <div className="diary-list">
          {diaries.map((item) => (
            <article
              className="diary-card"
              key={item.date}
              onClick={() => onSelect?.(item.date)}
              ref={(node) => {
                cards.current[item.date] = node;
              }}
            >
              <div className="diary-date">
                {formatDiaryDate(item.date)}
                <span className="diary-week">{weekday(item.date)}</span>
                {item.mood ? <span className="diary-mood">{item.mood}</span> : null}
              </div>
              <p className="diary-text">{item.text}</p>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
