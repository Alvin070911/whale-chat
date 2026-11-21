import { useEffect, useState, useCallback } from "react";
import { api, getApiBase, mediaUrl , fetchWithToken } from "../api";
import type { Health, Prefs } from "../types";
import { SettingsIcon } from "../Icons";
import { mediaUrlOf, type DecoCatalog, type DecoSelection } from "../deco/model";
import { cropSquareJpeg } from "../deco/avatar";


/** 只填数字：失焦或回车才夹到阈值内，旁边把范围标出来。 */
function NumberField({
  label,
  value,
  min,
  max,
  step = 1,
  unit = "",
  format,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  format?: (value: number) => string;
  onChange: (value: number) => void;
}) {
  const [draft, setDraft] = useState(String(value));
  useEffect(() => setDraft(String(value)), [value]);

  const clamp = (raw: number) => {
    if (!Number.isFinite(raw)) return min;
    const snapped = Math.round(raw / step) * step;
    return Math.min(max, Math.max(min, Number(snapped.toFixed(4))));
  };
  const commit = () => {
    const next = clamp(Number(draft));
    setDraft(String(next));
    if (next !== value) onChange(next);
  };
  const text = (input: number) => (format ? format(input) : input + unit);

  return (
    <div className="field number-field">
      <label>{label}</label>
      <div className="number-row">
        <input
          className="number-input"
          type="number"
          min={min}
          max={max}
          step={step}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onBlur={commit}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              commit();
              event.currentTarget.blur();
            }
          }}
        />
        {unit ? <span className="number-unit">{unit}</span> : null}
        <span className="number-range">
          {text(min)} ~ {text(max)}
        </span>
      </div>
    </div>
  );
}

type Tab = "look" | "deco" | "ai" | "notify" | "conn";

const TABS: { id: Tab; label: string }[] = [
  { id: "look", label: "外观" },
  { id: "deco", label: "装扮" },
  { id: "ai", label: "AI" },
  { id: "notify", label: "通知" },
  { id: "conn", label: "连接与更新" },
];

/** 上传自定义装饰：选图 → 传媒体 → 登记成 catalog 里的条目。 */
function useDecoUpload(reload: () => void) {
  const [busy, setBusy] = useState<string | null>(null);
  const upload = useCallback(
    async (kind: "bubble" | "frame" | "background" | "pendant") => {
      const input = document.createElement("input");
      input.type = "file";
      input.accept = "image/png,image/webp,image/jpeg";
      input.onchange = async () => {
        const file = input.files?.[0];
        if (!file) return;
        setBusy(kind);
        try {
          const api = getApiBase();
          const response = await fetch(api + "/upload?name=" + encodeURIComponent(file.name) + "&mime=" + encodeURIComponent(file.type || "image/png"), {
            method: "POST",
            body: await file.arrayBuffer(),
          });
          if (!response.ok) throw new Error(await response.text());
          const media = (await response.json()) as { id: string };
          const meta =
            kind === "frame"
              ? { outerRatio: 1.35, innerSafeRatio: 0.8, maskShape: "circle" }
              : kind === "bubble"
                ? { slice: 42, borderWidthDp: 14, textColor: "#1B2430" }
                : kind === "pendant"
                  ? { sizeDp: 24, offsetX: -8, offsetY: -10 }
                  : {};
          const created = await fetch(api + "/deco/custom", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ kind, name: file.name.replace(/\.[^.]+$/, "").slice(0, 16), mediaId: media.id, meta }),
          });
          if (!created.ok) throw new Error(await created.text());
          reload();
        } catch (error) {
          window.alert("上传失败：" + (error instanceof Error ? error.message : String(error)));
        } finally {
          setBusy(null);
        }
      };
      input.click();
    },
    [reload],
  );
  return { busy, upload };
}

export default function SettingsDialog({
  health,
  prefs,
  onClose,
  initialTab,
  onEditPersona,
  onPrefs,
  onToast,
  inline = false,
}: {
  health: Health | null;
  prefs: Prefs;
  onClose: () => void;
  onEditPersona?: () => void;
  onPrefs: (prefs: Prefs) => void;
  onToast: (text: string) => void;
  /** 作为整页使用时不套弹窗外壳 */
  inline?: boolean;
  initialTab?: Tab;
}) {
  const ai = (prefs.ai ?? {}) as { maxBubbles?: number; bubbleDelayMs?: number; showReasoning?: boolean };
  const quiet = (prefs.quiet ?? {}) as { from?: string; to?: string };

  const [tab, setTab] = useState<Tab>(initialTab ?? "look");
  useEffect(() => {
    api
      .devices()
      .then((result) => setDevices(result.devices))
      .catch(() => undefined);
  }, []);
  const [deviceName, setDeviceName] = useState(String(prefs.deviceName ?? "这台电脑"));
  const [theme, setTheme] = useState<"dark" | "light">((prefs.theme as "dark" | "light") ?? "light");
  const [accent, setAccent] = useState(String(prefs.accent ?? "#fb7299"));
  const [radius, setRadius] = useState(Number(prefs.bubbleRadius ?? 18));
  const [fontSize, setFontSize] = useState(Number(prefs.fontSize ?? 14.5));
  const [imageMaxWidth, setImageMaxWidth] = useState(Number(prefs.imageMaxWidth ?? 720));
  const [stickerSize, setStickerSize] = useState(Number(prefs.stickerSize ?? 64));
  const [spaceImageMax, setSpaceImageMax] = useState(Number(prefs.spaceImageMax ?? 320));
  const [maxBubbles, setMaxBubbles] = useState(Number(ai.maxBubbles ?? 12));
  const [delay, setDelay] = useState(Number(ai.bubbleDelayMs ?? 900));
  const [reasoning, setReasoning] = useState(ai.showReasoning !== false);
  const [quietFrom, setQuietFrom] = useState(String(quiet.from ?? ""));
  const [quietTo, setQuietTo] = useState(String(quiet.to ?? ""));
  const [autoStart, setAutoStart] = useState(false);
  const [feed, setFeed] = useState(
    String(prefs.updateFeed ?? "https://github.com/Alvin070911/whale-chat/releases/latest/download/latest.json"),
  );
  const [busy, setBusy] = useState(false);
  const [catalog, setCatalog] = useState<DecoCatalog | null>(null);
  const [selection, setSelection] = useState<DecoSelection | null>(null);
  const [aiSelection, setAiSelection] = useState<DecoSelection | null>(null);
  const [decoTarget, setDecoTarget] = useState<"pc" | "dsh">("pc");
  // 行为层滑块（存 prefs.ai.behavior，插件通过 GET /behavior 读）
  const [stickers, setStickers] = useState<{ id: string; name: string; mediaId: string }[]>([]);
  const [behavior, setBehavior] = useState<Record<string, number>>({
    ignoreRate: 0.05,
    observeMinMs: 8000,
    observeMaxMs: 25000,
    typoRate: 0.03,
    recallRate: 0.02,
    proactiveMaxPerDay: 2,
    proactiveMinGapMs: 3600000,
    proactiveIdleMs: 2700000,
    maxChars: 30,
  });
  const [avatars, setAvatars] = useState<Record<string, string>>({});
  const [motion, setMotionState] = useState<"auto" | "full" | "reduced">(
    ((prefs as { motion?: string }).motion as "auto" | "full" | "reduced") ?? "auto",
  );
  const [decoOn, setDecoOn] = useState((prefs as { decoEnabled?: boolean }).decoEnabled !== false);
  const [devices, setDevices] = useState<{ deviceId: string; name: string; pairedAt: number; online: boolean }[]>([]);
  const [logLines, setLogLines] = useState<string[]>([]);
  const [logOpen, setLogOpen] = useState(false);
  const [updating, setUpdating] = useState(false);
  const [dshPlugin, setDshPlugin] = useState<{ installed: boolean; enabled: boolean; error?: string } | null>(null);
  const [storage, setStorage] = useState<{ mediaCount: number; dirBytes: number; dbBytes: number; orphanCount: number; orphanBytes: number } | null>(null);

  const reloadDeco = useCallback(() => {
    api
      .deco()
      .then((data) => {
        setCatalog(data.catalog);
        setSelection(data.selection);
        setAiSelection(data.aiSelection ?? data.selection);
        setAvatars(data.avatars ?? {});
      })
      .catch(() => undefined);
  }, []);

  const loadStickers = useCallback(() => {
    return fetchWithToken(getApiBase() + "/stickers")
      .then((response) => response.json())
      .then((data: { stickers?: { id: string; name: string; mediaId: string }[] }) => setStickers(data.stickers ?? []))
      .catch(() => undefined);
  }, []);

  const reloadBehavior = useCallback(() => {
    fetchWithToken(getApiBase() + "/behavior")
      .then((response) => response.json())
      .then((data: Record<string, number>) => setBehavior((current) => ({ ...current, ...data })))
      .catch(() => undefined);
  }, []);

  const reloadStorage = useCallback(() => {
    api.storageStats().then(setStorage).catch(() => setStorage(null));
  }, []);

  useEffect(() => {
    reloadDeco();
    reloadStorage();
    reloadBehavior();
    void loadStickers();
    window.whale?.loginItemState().then(setAutoStart).catch(() => undefined);
    window.whale?.dshPlugin("status")
      .then((result) => {
        if (result?.status) setDshPlugin(result.status);
        else setDshPlugin({ installed: false, enabled: false, error: result?.reason ?? "检测失败" });
      })
      .catch(() => setDshPlugin({ installed: false, enabled: false, error: "检测失败" }));
  }, [reloadDeco]);

  const { upload: doUpload, busy: uploadBusy } = useDecoUpload(reloadDeco);

  /** 当前正在编辑谁的装扮：自己（pc）还是大肥鱼（dsh）。 */
  const activeSelection = decoTarget === "pc" ? selection : aiSelection;

  /** 删掉一个自定义装饰（内置的不能删）。 */
  const removeCustom = async (id: string) => {
    if (!window.confirm("删除这个自定义装饰？（已经选了它的会话会回到默认样式）")) return;
    try {
      const response = await fetchWithToken(getApiBase() + "/deco/custom?id=" + encodeURIComponent(id), { method: "DELETE" });
      if (!response.ok) throw new Error(await response.text());
      reloadDeco();
      onToast("已删除");
    } catch (error) {
      onToast("删除失败：" + (error instanceof Error ? error.message : String(error)));
    }
  };

  const patchDeco = async (patch: Partial<DecoSelection>) => {
    if (!activeSelection) return;
    const next = { ...activeSelection, ...patch };
    if (decoTarget === "pc") setSelection(next);
    else setAiSelection(next);
    try {
      await api.setDeco(next, decoTarget);
    } catch (error) {
      onToast(error instanceof Error ? error.message : "装扮没保存上");
    }
  };

  /** 换头像：选一张本地图 → 上传 → 记到对应的 owner 上。 */
  const pickAvatar = async (owner: string) => {
    const picked = await window.whale?.openFiles();
    const file = picked?.[0];
    if (!file) return;
    try {
      const mime = /.png$/i.test(file.name)
        ? "image/png"
        : /.webp$/i.test(file.name)
          ? "image/webp"
          : "image/jpeg";
      const uploaded = await api.upload(new Uint8Array(file.data), file.name, mime);
      const result = await api.setAvatar(owner, uploaded.id);
      setAvatars(result.avatars);
      onToast(owner === "dsh" ? "大肥鱼的头像换好了" : "头像换好了");
    } catch (error) {
      onToast(error instanceof Error ? error.message : "头像没换成");
    }
  };

  const resetAvatar = async (owner: string) => {
    try {
      const result = await api.setAvatar(owner, "");
      setAvatars(result.avatars);
      onToast("已恢复默认头像");
    } catch (error) {
      onToast(error instanceof Error ? error.message : "恢复失败");
    }
  };

  const save = async () => {
    setBusy(true);
    try {
      const result = await api.savePrefs({
        deviceName: deviceName.trim() || "这台电脑",
        theme,
        accent,
        bubbleRadius: radius,
        fontSize,
        imageMaxWidth,
        stickerSize,
        spaceImageMax,
        ai: { maxBubbles, bubbleDelayMs: delay, showReasoning: reasoning, behavior },
        quiet: { from: quietFrom, to: quietTo },
        updateFeed: feed.trim(),
        motion,
        decoEnabled: decoOn,
      } as Prefs);
      const root = document.documentElement;
      root.style.setProperty("--image-max-width", (result?.prefs?.imageMaxWidth ?? imageMaxWidth) + "px");
      root.style.setProperty("--sticker-size", (result?.prefs?.stickerSize ?? stickerSize) + "px");
      root.style.setProperty("--space-image-max", (result?.prefs?.spaceImageMax ?? spaceImageMax) + "px");
      window.dispatchEvent(new CustomEvent("whale:prefs", { detail: result?.prefs }));
      if (window.whale) await window.whale.setLoginItem(autoStart);
      // 行为层单独写一份，插件直接读这个，不用重启
      await fetchWithToken(getApiBase() + "/behavior", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(behavior),
      }).catch(() => undefined);
      onPrefs(result.prefs);
      onToast("设置已保存");
      onClose();
    } catch (error) {
      onToast(error instanceof Error ? error.message : "保存失败");
    } finally {
      setBusy(false);
    }
  };

  const body = (
      <>
      <div className="dialog wide" onClick={(event) => event.stopPropagation()}>
        <div className="dialog-head">
          <SettingsIcon size={17} />
          <div className="dialog-title">设置</div>
          <div className="dialog-head-note">改完点「保存」，用「返回」回到聊天</div>
        </div>

        <div className="row" style={{ padding: "10px 20px 0", gap: 6 }}>
          {TABS.map((item) => (
            <button
              key={item.id}
              className={"btn" + (tab === item.id ? " primary" : "")}
              style={{ padding: "5px 12px", fontSize: 12 }}
              onClick={() => setTab(item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="dialog-body">
          {tab === "look" && (
            <>
              <div className="row between">
                <div>
                  <div style={{ fontSize: 13 }}>界面主题</div>
                  <div className="hint" style={{ textAlign: "left", marginTop: 2 }}>B 站白 / 深色</div>
                </div>
                <div className="row">
                  <button className={"btn" + (theme === "light" ? " primary" : "")} onClick={() => setTheme("light")}>浅色</button>
                  <button className={"btn" + (theme === "dark" ? " primary" : "")} onClick={() => setTheme("dark")}>深色</button>
                </div>
              </div>
              <div className="row between">
                <div style={{ fontSize: 13 }}>强调色</div>
                <input
                  type="color"
                  value={accent}
                  onChange={(event) => setAccent(event.target.value)}
                  style={{ width: 52, height: 32, borderRadius: 8, border: "1px solid var(--line)", background: "var(--surface)" }}
                />
              </div>
              <div className="field">
                <label>气泡圆角：{radius}px</label>
                <NumberField label="气泡圆角" value={radius} min={0} max={40} step={1} unit="px" onChange={setRadius} />
              </div>
              <div className="field">
                <label>字号：{fontSize}px</label>
                <NumberField label="字号" value={fontSize} min={11} max={20} step={0.5} unit="px" onChange={setFontSize} />
              </div>
              <div className="field">
                <label>图片最大宽度：{imageMaxWidth}px</label>
                <NumberField label="图片最大宽度" value={imageMaxWidth} min={160} max={1600} step={20} unit="px" onChange={setImageMaxWidth} />
              </div>
              <div className="field">
                <label>空间图片最大宽度：{spaceImageMax}px</label>
                <NumberField label="空间图片最大宽度" value={spaceImageMax} min={120} max={800} step={20} unit="px" onChange={setSpaceImageMax} />
              </div>
              <div className="field">
                <label>表情包大小：{stickerSize}px</label>
                <NumberField label="表情包大小" value={stickerSize} min={32} max={256} step={8} unit="px" onChange={setStickerSize} />
              </div>
            </>
          )}

          {tab === "deco" && (
            <>
              <div className="row between">
                <div>
                  <div style={{ fontSize: 13 }}>显示装扮</div>
                  <div className="hint" style={{ textAlign: "left", marginTop: 2 }}>
                    关掉后两端都回到原生样式（协议 enable_decoration）
                  </div>
                </div>
                <button
                  className={"switch" + (decoOn ? " on" : "")}
                  onClick={() => setDecoOn(!decoOn)}
                  aria-label="显示装扮"
                />
              </div>

              <div className="dress-title">头像</div>
              <div className="avatar-row">
                {([
                  ["pc", "我", "laptop"],
                  ["dsh", "大肥鱼", "whale"],
                ] as const).map(([owner, label]) => (
                  <div className="avatar-card" key={owner}>
                    <div className="avatar-preview">
                      {avatars[owner] ? (
                        <img src={mediaUrl(avatars[owner])} alt="" />
                      ) : (
                        <span className="avatar-fallback">{owner === "dsh" ? "🐳" : "💻"}</span>
                      )}
                    </div>
                    <div className="avatar-name">{label}</div>
                    <div className="row">
                      <button className="btn" onClick={() => void pickAvatar(owner)}>换头像</button>
                      {avatars[owner] && (
                        <button className="btn" onClick={() => void resetAvatar(owner)}>默认</button>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              <div className="row between" style={{ marginTop: 10 }}>
                <div>
                  <div style={{ fontSize: 13 }}>编辑谁的装扮</div>
                  <div className="hint" style={{ textAlign: "left", marginTop: 2 }}>
                    大肥鱼也有自己的一套，不会再借用手机或电脑的
                  </div>
                </div>
                <div className="row">
                  <button
                    className={"btn" + (decoTarget === "pc" ? " primary" : "")}
                    onClick={() => setDecoTarget("pc")}
                  >
                    我
                  </button>
                  <button
                    className={"btn" + (decoTarget === "dsh" ? " primary" : "")}
                    onClick={() => setDecoTarget("dsh")}
                  >
                    大肥鱼
                  </button>
                </div>
              </div>

              <div className="dress-title">头像框</div>
              <div className="deco-actions">
                <button className="deco-action" onClick={() => doUpload("frame")}>
                  上传头像框
                </button>
                <a className="deco-action" href={getApiBase() + "/deco/template/frame"} download>
                  模型下载
                </a>
              </div>

              <div className="deco-grid">
                <button
                  className={"deco-card" + (activeSelection?.frame === null ? " on" : "")}
                  onClick={() => void patchDeco({ frame: null })}
                >
                  <span className="deco-thumb" />
                  <span className="deco-name">不戴</span>
                </button>
                {(catalog?.frames ?? []).map((item) => (
                  <button
                    key={item.id}
                    className={"deco-card" + (activeSelection?.frame === item.id ? " on" : "")}
                    onClick={() => void patchDeco({ frame: item.id })}
                    onContextMenu={(event) => {
                      if (!item.id.startsWith("custom_")) return;
                      event.preventDefault();
                      void removeCustom(item.id);
                    }}
                  >
                    <span className="deco-thumb">
                      {item.doc.layers.map((layer) => (
                        <img key={layer.role} src={mediaUrlOf(layer.media.url, getApiBase())} alt="" />
                      ))}
                    </span>
                    <span className="deco-name">{item.name}</span>
                  </button>
                ))}
              </div>

              <div className="dress-title">聊天气泡</div>
              <div className="deco-actions">
                <button className="deco-action" onClick={() => doUpload("bubble")}>
                  上传气泡
                </button>
                <a className="deco-action" href={getApiBase() + "/deco/template/bubble"} download>
                  模型下载
                </a>
              </div>

              <div className="deco-grid">
                <button
                  className={"deco-card" + (activeSelection?.bubble === null ? " on" : "")}
                  onClick={() => void patchDeco({ bubble: null })}
                >
                  <span className="deco-bub" style={{ background: "var(--surface2, #1b2334)", borderRadius: 10 }} />
                  <span className="deco-name">默认</span>
                </button>
                {(catalog?.bubbles ?? []).map((item) => (
                  <button
                    key={item.id}
                    className={"deco-card" + (activeSelection?.bubble === item.id ? " on" : "")}
                    onClick={() => void patchDeco({ bubble: item.id })}
                    onContextMenu={(event) => {
                      if (!item.id.startsWith("custom_")) return;
                      event.preventDefault();
                      void removeCustom(item.id);
                    }}
                  >
                    <span
                      className="deco-bub"
                      style={{
                        borderWidth: 5,
                        borderStyle: "solid",
                        borderColor: "transparent",
                        borderImageSource: "url(" + mediaUrlOf(item.doc.outgoing.bg_url_web, getApiBase()) + ")",
                        borderImageSlice: item.doc.outgoing.slice + " fill",
                        borderImageWidth: "5px",
                        borderImageRepeat: "stretch",
                      }}
                    />
                    <span className="deco-name">{item.name}</span>
                  </button>
                ))}
              </div>

              <div className="dress-title">挂件（最多 3 个）</div>
              <div className="deco-actions">
                <button className="deco-action" onClick={() => doUpload("pendant")}>
                  上传挂件
                </button>
                <a className="deco-action" href={getApiBase() + "/deco/template/pendant"} download>
                  模型下载
                </a>
              </div>
              <div className="deco-grid">
                {(catalog?.pendants ?? []).map((item) => {
                  const on = (activeSelection?.pendants ?? []).includes(item.id);
                  return (
                    <button
                      key={item.id}
                      className={"deco-card" + (on ? " on" : "")}
                      onContextMenu={(event) => {
                        if (!item.id.startsWith("custom_")) return;
                        event.preventDefault();
                        void removeCustom(item.id);
                      }}
                      onClick={() => {
                        const current = activeSelection?.pendants ?? [];
                        const next = on ? current.filter((id) => id !== item.id) : [...current, item.id].slice(0, 3);
                        void patchDeco({ pendants: next });
                      }}
                    >
                      <img src={mediaUrlOf(item.doc.media.url, getApiBase())} alt="" style={{ width: 34, height: 34 }} />
                      <span className="deco-name">{item.name}</span>
                    </button>
                  );
                })}
              </div>

              <div className="dress-title">表情包（AI 按名字发）</div>
              <div className="deco-actions">
                <button
                  className="deco-action"
                  onClick={async () => {
                    const input = document.createElement("input");
                    input.type = "file";
                    input.accept = "image/png,image/gif,image/webp";
                    input.onchange = async () => {
                      const file = input.files?.[0];
                      if (!file) return;
                      const name = window.prompt("给这张表情包起个名字（AI 会用它调用）", file.name.replace(/\.[^.]+$/, ""));
                      if (!name) return;
                      try {
                        const api = getApiBase();
                        const uploaded = await fetch(api + "/upload?name=" + encodeURIComponent(file.name) + "&mime=" + encodeURIComponent(file.type || "image/png"), {
                          method: "POST",
                          body: await file.arrayBuffer(),
                        }).then((r) => r.json());
                        const created = await fetch(api + "/stickers", {
                          method: "POST",
                          headers: { "content-type": "application/json" },
                          body: JSON.stringify({ name, mediaId: uploaded.id }),
                        });
                        if (!created.ok) throw new Error(await created.text());
                        onToast("表情包已添加：" + name);
                        void loadStickers();
                      } catch (error) {
                        onToast("添加失败：" + (error instanceof Error ? error.message : String(error)));
                      }
                    };
                    input.click();
                  }}
                >
                  上传表情包
                </button>
              </div>
              <div className="deco-grid">
                {stickers.map((item) => (
                  <button
                    key={item.id}
                    className="deco-card"
                    title="右键删除"
                    onContextMenu={async (event) => {
                      event.preventDefault();
                      if (!window.confirm("删除表情包「" + item.name + "」？")) return;
                      await fetchWithToken(getApiBase() + "/stickers?id=" + encodeURIComponent(item.id), { method: "DELETE" });
                      void loadStickers();
                    }}
                    onClick={() => undefined}
                  >
                    <span className="deco-thumb">
                      <img src={mediaUrl(item.mediaId)} alt="" />
                    </span>
                    <span className="deco-name">{item.name}</span>
                  </button>
                ))}
                {stickers.length === 0 && <div className="hint">还没有表情包</div>}
              </div>

              <div className="dress-title">聊天背景</div>
              <div className="deco-actions">
                <button className="deco-action" onClick={() => doUpload("background")}>
                  上传背景
                </button>
                <a className="deco-action" href={getApiBase() + "/deco/template/background"} download>
                  模型下载
                </a>
              </div>

              <div className="deco-grid">
                <button
                  className={"deco-card" + (activeSelection?.background === null ? " on" : "")}
                  onClick={() => void patchDeco({ background: null })}
                >
                  <span className="deco-bub" style={{ background: "var(--surface2, #1b2334)", borderRadius: 8 }} />
                  <span className="deco-name">无</span>
                </button>
                {(catalog?.backgrounds ?? [])
                  .filter((item) => item.id !== "bg_none")
                  .map((item) => (
                    <button
                      key={item.id}
                      className={"deco-card" + (activeSelection?.background === item.id ? " on" : "")}
                      onClick={() => void patchDeco({ background: item.id })}
                      onContextMenu={(event) => {
                        if (!item.id.startsWith("custom_")) return;
                        event.preventDefault();
                        void removeCustom(item.id);
                      }}
                    >
                      <span
                        className="deco-bub"
                        style={{
                          borderRadius: 8,
                          background: "linear-gradient(120deg," + item.colors.join(",") + ")",
                        }}
                      />
                      <span className="deco-name">{item.name}</span>
                    </button>
                  ))}
              </div>

              <div className="dress-title">动效</div>
              <div className="row between">
                <div>
                  <div style={{ fontSize: 13 }}>动效强度</div>
                  <div className="hint" style={{ textAlign: "left", marginTop: 2 }}>
                    跟随系统时读的是 Windows「减少动画」开关；自己上传的装饰可以右键删除
                  </div>
                </div>
                <div className="row">
                  {(["auto", "full", "reduced"] as const).map((id) => (
                    <button
                      key={id}
                      className={"btn" + (motion === id ? " primary" : "")}
                      onClick={() => setMotionState(id)}
                    >
                      {id === "auto" ? "跟随系统" : id === "full" ? "全开" : "减弱"}
                    </button>
                  ))}
                </div>
              </div>
            </>
          )}

          {tab === "ai" && (
            <>
              <div className="dress-title">拟人（行为层）</div>
              <div className="hint" style={{ textAlign: "left", marginBottom: 8 }}>
                制造"不完美"：会走神、会犹豫、会手滑、会撤回。改完点保存，插件 10 秒内生效。
              </div>
              <NumberField
                label="走神不回"
                value={behavior.ignoreRate ?? 0.05}
                min={0}
                max={0.2}
                step={0.01}
                format={(v) => Math.round(v * 100) + "%"}
                onChange={(v) => setBehavior((current) => ({ ...current, ignoreRate: v }))}
              />
              <NumberField
                label="观望最短"
                value={(behavior.observeMinMs ?? 8000) / 1000}
                min={0}
                max={40}
                step={0.5}
                unit="秒"
                onChange={(v) => setBehavior((current) => ({ ...current, observeMinMs: v * 1000 }))}
              />
              <NumberField
                label="观望最长"
                value={(behavior.observeMaxMs ?? 25000) / 1000}
                min={0}
                max={60}
                step={0.5}
                unit="秒"
                onChange={(v) => setBehavior((current) => ({ ...current, observeMaxMs: v * 1000 }))}
              />
              <NumberField
                label="手滑打错字"
                value={behavior.typoRate ?? 0.03}
                min={0}
                max={0.1}
                step={0.01}
                format={(v) => Math.round(v * 100) + "%"}
                onChange={(v) => setBehavior((current) => ({ ...current, typoRate: v }))}
              />
              <NumberField
                label="发完撤回"
                value={behavior.recallRate ?? 0.02}
                min={0}
                max={0.1}
                step={0.01}
                format={(v) => Math.round(v * 100) + "%"}
                onChange={(v) => setBehavior((current) => ({ ...current, recallRate: v }))}
              />
              <NumberField
                label="主动开口 / 天"
                value={behavior.proactiveMaxPerDay ?? 2}
                min={0}
                max={6}
                step={1}
                format={(v) => (v === 0 ? "关闭" : v + " 次")}
                onChange={(v) => setBehavior((current) => ({ ...current, proactiveMaxPerDay: v }))}
              />
              <NumberField
                label="两次主动间隔"
                value={Math.round((behavior.proactiveMinGapMs ?? 3600000) / 60000)}
                min={10}
                max={180}
                step={5}
                unit="分钟"
                onChange={(v) => setBehavior((current) => ({ ...current, proactiveMinGapMs: v * 60000 }))}
              />
              <NumberField
                label="安静多久才主动"
                value={Math.round((behavior.proactiveIdleMs ?? 2700000) / 60000)}
                min={10}
                max={180}
                step={5}
                unit="分钟"
                onChange={(v) => setBehavior((current) => ({ ...current, proactiveIdleMs: v * 60000 }))}
              />
              <NumberField
                label="单条字数上限"
                value={behavior.maxChars ?? 30}
                min={10}
                max={80}
                step={5}
                unit="字"
                onChange={(v) => setBehavior((current) => ({ ...current, maxChars: v }))}
              />

              <div className="dress-title">人格</div>
              <div className="row between">
                <div>
                  <div style={{ fontSize: 13 }}>大肥鱼的性格和说话方式</div>
                  <div className="hint" style={{ textAlign: "left", marginTop: 2 }}>
                    分七段编辑，也可以导入 .md；改完对新会话立刻生效
                  </div>
                </div>
                <div className="row">
                  <a className="deco-action" href={getApiBase() + "/persona/template"} download>
                    下载参考模板
                  </a>
                  <button className="btn" onClick={() => onEditPersona?.()}>
                    编辑人格
                  </button>
                </div>
              </div>
              <div className="field">
                <NumberField label="一次最多几条消息" value={maxBubbles} min={1} max={12} step={1} unit=" 条" onChange={setMaxBubbles} />
                <div className="hint" style={{ textAlign: "left" }}>
                  AI 每换一行就是一条消息；超过这个数会合并
                </div>
              </div>
              <div className="field">
                <NumberField label="每条之间停顿" value={delay} min={100} max={5000} step={100} unit=" ms" onChange={setDelay} />
                <div className="hint" style={{ textAlign: "left" }}>实际间隔会在这个值附近随机浮动</div>
              </div>
              <div className="row between">
                <div>
                  <div style={{ fontSize: 13 }}>显示思考过程</div>
                  <div className="hint" style={{ textAlign: "left", marginTop: 2 }}>关掉之后 AI 回复不带 reasoning</div>
                </div>
                <button className={"switch" + (reasoning ? " on" : "")} onClick={() => setReasoning(!reasoning)} aria-label="显示思考过程" />
              </div>
              <div className="field">
                <label>DSH 插件（聊天直接跑在 DSH 里）</label>
                <div className="row between">
                  <span style={{ fontSize: 12.5, color: dshPlugin?.enabled ? "#37d67a" : "var(--muted)" }}>
                    {dshPlugin === null
                      ? "检查中…"
                      : dshPlugin.error
                        ? "检测不到：" + dshPlugin.error
                        : health?.pluginOnline
                          ? "已安装 · 在线"
                          : dshPlugin.enabled
                            ? "已安装（等 DSH 重启 / 插件未连上）"
                          : dshPlugin.installed
                            ? "已拷贝，未启用"
                            : "未安装"}
                  </span>
                  <div className="row">
                    <button
                      className="btn"
                      onClick={async () => {
                        const result = await window.whale?.dshPlugin("install");
                        if (result?.ok) {
                          onToast("插件已装好，重启 DSH Desktop 生效");
                          const next = await window.whale?.dshPlugin("status");
                          if (next?.status) setDshPlugin(next.status);
                        } else {
                          onToast("安装失败：" + (result?.reason ?? ""));
                        }
                      }}
                    >
                      安装
                    </button>
                    <button
                      className="btn"
                      onClick={async () => {
                        const result = await window.whale?.dshPlugin("remove");
                        if (result?.ok) {
                          onToast("插件已卸载");
                          const next = await window.whale?.dshPlugin("status");
                          if (next?.status) setDshPlugin(next.status);
                        }
                      }}
                    >
                      卸载
                    </button>
                  </div>
                </div>
                <div className="hint" style={{ textAlign: "left" }}>
                  现在 AI 只走这条路：插件跑在 DSH 本体里，手里有全部工具（画图、语音、浏览器、文件）。
                  主机不再另起 headless 进程，没装插件时 AI 会话不会回复。
                </div>
              </div>

            </>
          )}

          {tab === "notify" && (
            <>
              <div className="row between">
                <div>
                  <div style={{ fontSize: 13 }}>免打扰时段</div>
                  <div className="hint" style={{ textAlign: "left", marginTop: 2 }}>这段时间手机不弹通知（留空表示不启用）</div>
                </div>
              </div>
              <div className="row">
                <input
                  value={quietFrom}
                  onChange={(event) => setQuietFrom(event.target.value)}
                  placeholder="23:00"
                  style={{ width: 90, background: "var(--surface)", border: "1px solid var(--line)", borderRadius: 10, padding: "8px 10px" }}
                />
                <span style={{ color: "var(--muted)" }}>—</span>
                <input
                  value={quietTo}
                  onChange={(event) => setQuietTo(event.target.value)}
                  placeholder="08:00"
                  style={{ width: 90, background: "var(--surface)", border: "1px solid var(--line)", borderRadius: 10, padding: "8px 10px" }}
                />
              </div>
              <div className="hint" style={{ textAlign: "left" }}>
                这个时段只有手机端生效：不弹通知，消息照收
              </div>
            </>
          )}

          {tab === "conn" && (
            <>
              <div className="dress-title">数据</div>
              <div className="row" style={{ gap: 8, marginBottom: 14 }}>
                <button
                  className="btn"
                  onClick={async () => {
                    const response = await fetchWithToken(getApiBase() + "/export?format=json");
                    const buffer = new Uint8Array(await response.arrayBuffer());
                    const saved = await window.whale?.saveFile({ name: "鲸聊记录.json", data: buffer });
                    onToast(saved ? "已导出 JSON" : "已取消");
                  }}
                >
                  导出 JSON
                </button>
                <button
                  className="btn"
                  onClick={async () => {
                    const response = await fetchWithToken(getApiBase() + "/export?format=txt");
                    const buffer = new Uint8Array(await response.arrayBuffer());
                    const saved = await window.whale?.saveFile({ name: "鲸聊记录.txt", data: buffer });
                    onToast(saved ? "已导出 TXT" : "已取消");
                  }}
                >
                  导出 TXT
                </button>
                <button
                  className="btn"
                  onClick={async () => {
                    try {
                      const [state, devices, logs] = await Promise.all([
                        api.state(),
                        api.devices(),
                        api.logs(400),
                      ]);
                      const report = [
                        "=== 鲸聊诊断 ===",
                        "时间: " + new Date().toLocaleString("zh-CN"),
                        "版本: " + ((await window.whale?.info())?.version ?? "unknown"),
                        "平台: " + navigator.platform,
                        "",
                        "--- 状态 ---",
                        JSON.stringify(state, null, 2),
                        "",
                        "--- 设备 ---",
                        JSON.stringify(devices, null, 2),
                        "",
                        "--- 日志 (" + logs.lines.length + " 行, " + logs.path + ") ---",
                        logs.lines.join("\n"),
                      ].join("\n");
                      const buffer = new TextEncoder().encode(report);
                      const saved = await window.whale?.saveFile({ name: "鲸聊诊断.txt", data: buffer });
                      onToast(saved ? "诊断包已导出" : "已取消");
                    } catch (error) {
                      onToast(error instanceof Error ? error.message : "导出失败");
                    }
                  }}
                >
                  导出诊断
                </button>
                <button
                  className="btn"
                  onClick={async () => {
                    const logs = await api.logs(80);
                    setLogLines(logs.lines);
                    setLogOpen(true);
                  }}
                >
                  查看日志
                </button>
              </div>
              <div className="field">
                <label>这台电脑的名字（手机看到的）</label>
                <input value={deviceName} onChange={(event) => setDeviceName(event.target.value)} />
              </div>
              <div className="row between">
                <div>
                  <div style={{ fontSize: 13 }}>开机自启</div>
                  <div className="hint" style={{ textAlign: "left", marginTop: 2 }}>登录 Windows 后自动打开（最小化到托盘）</div>
                </div>
                <button className={"switch" + (autoStart ? " on" : "")} onClick={() => setAutoStart(!autoStart)} aria-label="开机自启" />
              </div>
              <div className="field">
                <label>自动更新（latest.json 地址）</label>
                <div className="row">
                  <input
                    value={feed}
                    onChange={(event) => setFeed(event.target.value)}
                    placeholder="https://…/whalechat/latest.json"
                    style={{ flex: 1 }}
                  />
                  <button
                    className="btn"
                    disabled={updating}
                    onClick={async () => {
                      if (!window.whale) {
                        onToast("浏览器里没有更新能力");
                        return;
                      }
                      setUpdating(true);
                      try {
                        const result = await window.whale.checkUpdate(feed.trim());
                        if (!result.ok) onToast("更新失败：" + (result.reason ?? ""));
                        else if (result.upToDate) onToast("已经是最新版本 " + (result.version ?? ""));
                        else if (result.updated) onToast("正在安装 " + (result.version ?? "") + "…");
                      } finally {
                        setUpdating(false);
                      }
                    }}
                  >
                    {updating ? "检查中…" : "检查更新"}
                  </button>
                </div>
              </div>
              <div className="field">
                <label>数据目录</label>
                <input readOnly value={health?.dataDir ?? ""} style={{ fontSize: 11.5, color: "var(--muted)" }} />
              </div>

              <div className="row between" style={{ marginTop: 4 }}>
                <div>
                  <div style={{ fontSize: 13 }}>手机发不出图片/语音</div>
                  <div className="hint" style={{ textAlign: "left", marginTop: 2 }}>
                    通常是 Windows 防火墙挡住了 47801 端口
                  </div>
                </div>
                <button
                  className="btn"
                  onClick={async () => {
                    const result = await window.whale?.openFirewall();
                    onToast(result?.ok ? (result.elevated ? "已请求管理员权限，确认后生效" : "已开放端口 47800-47802") : "没加上：" + (result?.reason ?? "未知错误"));
                  }}
                >
                  开放端口
                </button>
              </div>

              <div className="dress-title" style={{ marginTop: 6 }}>已配对设备</div>
              <div className="device-list">
                {devices.length === 0 && <div className="hint" style={{ textAlign: "left" }}>还没有设备</div>}
                {devices.map((device) => (
                  <div className="device-row" key={device.deviceId}>
                    <span className={"device-dot" + (device.online ? " on" : "")} />
                    <div className="device-main">
                      <div>{device.name}</div>
                      <div className="hint" style={{ textAlign: "left" }}>
                        {device.online ? "在线" : "离线"} · 配对于 {new Date(device.pairedAt).toLocaleDateString("zh-CN")}
                      </div>
                    </div>
                    <button
                      className="btn danger"
                      onClick={async () => {
                        await api.unpairDevice(device.deviceId);
                        setDevices((current) => current.filter((item) => item.deviceId !== device.deviceId));
                        onToast("已解除：" + device.name);
                      }}
                    >
                      解除
                    </button>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>

        {logOpen && (
          <div className="log-panel">
            <div className="row between" style={{ marginBottom: 6 }}>
              <strong style={{ fontSize: 12.5 }}>最近日志（{logLines.length} 行）</strong>
              <button className="btn" onClick={() => setLogOpen(false)}>关闭</button>
            </div>
            <pre className="log-body">{logLines.join("\n") || "（空）"}</pre>
          </div>
        )}

        {tab === "conn" && (
          <>
            <div className="dress-title">聊天记录</div>
            <div className="row between">
              <div>
                <div style={{ fontSize: 13 }}>导出备份</div>
                <div className="hint" style={{ textAlign: "left", marginTop: 2 }}>
                  JSON 适合换机迁移，HTML 适合直接打开看
                </div>
              </div>
              <div className="row">
                <button
                  className="btn"
                  onClick={() => window.open(getApiBase() + "/export?format=json", "_blank")}
                >
                  导出 JSON
                </button>
                <button
                  className="btn"
                  onClick={() => window.open(getApiBase() + "/export?format=html", "_blank")}
                >
                  导出 HTML
                </button>
                <button
                  className="btn"
                  onClick={() => {
                    const input = document.createElement("input");
                    input.type = "file";
                    input.accept = ".json,application/json";
                    input.onchange = async () => {
                      const file = input.files?.[0];
                      if (!file) return;
                      if (!window.confirm("导入 " + file.name + "？已存在的消息会自动跳过。")) return;
                      try {
                        const response = await fetchWithToken(getApiBase() + "/import", {
                          method: "POST",
                          headers: { "content-type": "application/json" },
                          body: await file.text(),
                        });
                        const result = (await response.json()) as {
                          conversations?: number;
                          messages?: number;
                          skipped?: number;
                          error?: string;
                        };
                        if (result.error) throw new Error(result.error);
                        onToast(
                          "导入完成：会话 +" + (result.conversations ?? 0) + "，消息 +" + (result.messages ?? 0) +
                            "，跳过 " + (result.skipped ?? 0),
                        );
                      } catch (error) {
                        onToast("导入失败：" + (error instanceof Error ? error.message : String(error)));
                      }
                    };
                    input.click();
                  }}
                >
                  导入 JSON
                </button>
              </div>
            </div>

            <div className="dress-title">存储</div>
            <div className="row between" style={{ alignItems: "flex-start" }}>
              <div>
                <div style={{ fontSize: 13 }}>
                  {storage
                    ? `媒体 ${storage.mediaCount} 个 · 占用 ${(storage.dirBytes / 1048576).toFixed(1)} MB`
                    : "统计中…"}
                </div>
                <div className="hint" style={{ textAlign: "left", marginTop: 2 }}>
                  {storage && storage.orphanCount > 0
                    ? `其中 ${storage.orphanCount} 个（${(storage.orphanBytes / 1048576).toFixed(1)} MB）已经没有消息引用，可以清掉`
                    : "数据库 " + (storage ? (storage.dbBytes / 1048576).toFixed(1) : "0") + " MB"}
                </div>
              </div>
              <div className="row">
                <button className="btn" onClick={reloadStorage}>
                  刷新
                </button>
                <button
                  className="btn"
                  disabled={!storage || storage.orphanCount === 0}
                  onClick={async () => {
                    if (!window.confirm("清掉没有被任何消息引用的媒体文件？删除后聊天里的图片/视频会变成占位。")) return;
                    try {
                      const result = await api.cleanStorage();
                      onToast(`清掉 ${result.removed} 个，释放 ${(result.freedBytes / 1048576).toFixed(1)} MB`);
                      reloadStorage();
                    } catch (error) {
                      onToast("清理失败：" + (error instanceof Error ? error.message : String(error)));
                    }
                  }}
                >
                  清理孤儿媒体
                </button>
              </div>
            </div>
          </>
        )}

        <div className="dialog-foot">
          <button className="btn" onClick={onClose}>{inline ? "返回" : "取消"}</button>
          <button className="btn primary" disabled={busy} onClick={() => void save()}>保存</button>
        </div>
      </div>
      </>
  );

  // 设置就是一整页，不用弹窗、也没有右上角的叉
  return <div className="settings-page">{body}</div>;
}