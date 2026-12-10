import { useEffect, useRef, useState } from "react";
import { api, getApiBase, fetchWithToken } from "../api";
import type { ConversationInfo } from "../types";
import { CloseIcon } from "../Icons";

/** 本对话可以单独覆盖的拟人旋钮（没覆盖的跟随全局设置）。 */
const BEHAVIOR_FIELDS: {
  key: string;
  label: string;
  unit: string;
  scale: number;
  min: number;
  max: number;
  step: number;
  fallback: number;
}[] = [
  { key: "ignoreRate", label: "走神不回", unit: "%", scale: 100, min: 0, max: 0.2, step: 0.01, fallback: 0.05 },
  { key: "observeMinMs", label: "观望最短", unit: "秒", scale: 1 / 1000, min: 0, max: 40, step: 0.5, fallback: 8000 },
  { key: "observeMaxMs", label: "观望最长", unit: "秒", scale: 1 / 1000, min: 0, max: 60, step: 0.5, fallback: 25000 },
  { key: "typoRate", label: "手滑打错", unit: "%", scale: 100, min: 0, max: 0.1, step: 0.01, fallback: 0.03 },
  { key: "recallRate", label: "发完撤回", unit: "%", scale: 100, min: 0, max: 0.1, step: 0.01, fallback: 0.02 },
  { key: "maxChars", label: "单条最多", unit: "字", scale: 1, min: 8, max: 120, step: 1, fallback: 30 },
  { key: "maxBubbles", label: "一轮最多", unit: "条", scale: 1, min: 1, max: 6, step: 1, fallback: 3 },
];

const round2 = (value: number) => Math.round(value * 100) / 100;

type VoiceItem = { id: string; engine: "rvc" | "gpt"; name: string; available: boolean };

/** 编辑某个 AI 会话自己的设置：名字、人设，以及拟人/音色的单独覆盖。 */
export default function ConversationDialog({
  conversation,
  onClose,
  onSaved,
  onToast,
  onEditGlobal,
}: {
  conversation: ConversationInfo;
  onClose: () => void;
  onSaved: (next: ConversationInfo) => void;
  onToast: (text: string) => void;
  onEditGlobal?: () => void;
}) {
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const [title, setTitle] = useState(conversation.title);
  const [role, setRole] = useState(conversation.role ?? "");
  const [behavior, setBehavior] = useState<Record<string, number>>(conversation.behavior ?? {});
  const [voice, setVoice] = useState<{ mode?: "rvc" | "gpt"; id?: string; coverId?: string }>(
    conversation.voice ?? {},
  );
  const [globalBehavior, setGlobalBehavior] = useState<Record<string, number>>({});
  const [globalPersona, setGlobalPersona] = useState("");
  const [busy, setBusy] = useState(false);
  /** 本机声音插件里实际有的音色；null = 还在读，[] = 没检测到 */
  const [voiceItems, setVoiceItems] = useState<VoiceItem[] | null>(null);
  const [voicePluginOnline, setVoicePluginOnline] = useState<boolean | null>(null);

  useEffect(() => {
    // 打开时回到顶部：内容比手机屏幕长，别一进来就停在中间
    bodyRef.current?.scrollTo({ top: 0 });
    fetchWithToken(getApiBase() + "/behavior")
      .then((response) => response.json())
      .then((data: Record<string, number>) => setGlobalBehavior(data ?? {}))
      .catch(() => undefined);
    fetchWithToken(getApiBase() + "/persona")
      .then((response) => response.json())
      .then((data: { markdown?: string }) => setGlobalPersona(data.markdown ?? ""))
      .catch(() => undefined);
    api
      .voiceOptions()
      .then((data) => {
        setVoiceItems(Array.isArray(data.voices) ? data.voices : []);
        setVoicePluginOnline(typeof data.pluginOnline === "boolean" ? data.pluginOnline : null);
      })
      .catch(() => setVoiceItems([]));
  }, []);

  /** 能选的音色：只列本机真有、且权重可用的；当前存的值即使读不到也保留，免得保存时被悄悄丢掉 */
  const voiceChoices = (engine?: "rvc" | "gpt") =>
    (voiceItems ?? []).filter((item) => item.available !== false && (!engine || item.engine === engine));
  const withCurrentVoice = (list: VoiceItem[], current?: string): VoiceItem[] => {
    if (!current || list.some((item) => item.id === current)) return list;
    return [{ id: current, engine: "rvc", name: "当前：" + current + "（未检测到）", available: false }, ...list];
  };

  const globalOf = (key: string, fallback: number) => Number(globalBehavior[key] ?? fallback);

  const save = async () => {
    setBusy(true);
    try {
      const cleanVoice: { mode?: "rvc" | "gpt"; id?: string; coverId?: string } = {};
      if (voice.mode) cleanVoice.mode = voice.mode;
      if (voice.id?.trim()) cleanVoice.id = voice.id.trim();
      if (voice.coverId?.trim()) cleanVoice.coverId = voice.coverId.trim();
      const result = await api.updateConversation(conversation.id, {
        title: title.trim() || "AI 会话",
        role: role.trim(),
        behavior,
        voice: cleanVoice,
      });
      onSaved(result.conversation);
      onToast("本对话设置已保存，下一条消息就按新的来");
      onClose();
    } catch (error) {
      onToast(error instanceof Error ? error.message : "保存失败");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="backdrop" onClick={onClose}>
      <div className="dialog wide" onClick={(event) => event.stopPropagation()} style={{ maxWidth: 760 }}>
        <div className="dialog-head">
          <div className="dialog-title">本对话设置</div>
          <div className="dialog-head-note">只影响这个 AI 对话；没单独设的跟着「设置」里的全局值</div>
          <button className="icon-btn" style={{ marginLeft: "auto" }} onClick={onClose}>
            <CloseIcon size={16} />
          </button>
        </div>

        <div className="dialog-body" ref={bodyRef} style={{ gap: 12 }}>
          <div className="row" style={{ gap: 12, alignItems: "flex-start" }}>
            <div className="field" style={{ width: 200 }}>
              <label>名字</label>
              <input value={title} onChange={(event) => setTitle(event.target.value)} />
            </div>
            <div className="field" style={{ flex: 1 }}>
              <label>本对话人设（留空 = 跟随全局人格）</label>
              <textarea
                value={role}
                onChange={(event) => setRole(event.target.value)}
                style={{ minHeight: 78, fontSize: 12.5 }}
                placeholder={
                  globalPersona.trim()
                    ? "留空就跟随全局人格（" + globalPersona.length + " 字）；只想给这个对话加几条额外设定就写在这"
                    : "比如：住在这台电脑里的鲸鱼，说话短、口语；不许叫「您」，不列点"
                }
              />
              <div className="hint" style={{ textAlign: "left", display: "flex", gap: 10, alignItems: "center" }}>
                <span>写在这里的每轮都会带上，改完下一句就生效</span>
                {onEditGlobal ? (
                  <button className="btn" style={{ padding: "2px 8px", fontSize: 11 }} onClick={onEditGlobal}>
                    改全局人格
                  </button>
                ) : null}
              </div>
            </div>
          </div>

          <div>
            <div className="dress-title">拟人行为</div>
            <div className="hint" style={{ textAlign: "left", marginBottom: 6 }}>
              每个旋钮都能单独给这个对话设值；点「跟随全局」恢复成应用设置里的值
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px 20px" }}>
              {BEHAVIOR_FIELDS.map((field) => {
                const overridden = behavior[field.key] !== undefined;
                const raw = overridden ? behavior[field.key] : globalOf(field.key, field.fallback);
                const shown = round2(raw * field.scale);
                const globalShown = round2(globalOf(field.key, field.fallback) * field.scale);
                return (
                  <div className="field" key={field.key} style={{ gap: 4 }}>
                    <label style={{ display: "flex", justifyContent: "space-between", fontSize: 12 }}>
                      <span>{field.label}</span>
                      <span className="hint">{overridden ? "本对话" : "全局 " + globalShown + " " + field.unit}</span>
                    </label>
                    <div className="row" style={{ gap: 6, alignItems: "center" }}>
                      <input
                        type="number"
                        value={shown}
                        disabled={!overridden}
                        min={field.min}
                        max={field.max}
                        step={field.step}
                        onChange={(event) => {
                          const next = Number(event.target.value);
                          if (!Number.isFinite(next)) return;
                          setBehavior((current) => ({
                            ...current,
                            [field.key]: Math.min(field.max, Math.max(field.min, next / field.scale)),
                          }));
                        }}
                        style={{ padding: "6px 9px", fontSize: 12.5, opacity: overridden ? 1 : 0.55 }}
                      />
                      <button
                        className={"btn" + (overridden ? "" : " primary")}
                        style={{ padding: "5px 9px", fontSize: 11, minWidth: 72 }}
                        onClick={() => {
                          if (overridden) {
                            setBehavior((current) => {
                              const next = { ...current };
                              delete next[field.key];
                              return next;
                            });
                          } else {
                            setBehavior((current) => ({
                              ...current,
                              [field.key]: globalOf(field.key, field.fallback),
                            }));
                          }
                        }}
                      >
                        {overridden ? "跟随全局" : "单独设置"}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div>
            <div className="dress-title">语音</div>
            <div className="row" style={{ gap: 12, alignItems: "flex-start" }}>
              <div className="field" style={{ flex: 1 }}>
                <label>说话模式</label>
                <select
                  value={voice.mode ?? ""}
                  onChange={(event) => {
                    const value = event.target.value;
                    setVoice((current) => {
                      // 切换引擎时把不属于新引擎的音色清掉，避免保存一个用不了的值
                      const nextId = current.id && (value === "" ? true : voiceItems?.find((item) => item.id === current.id)?.engine === value)
                        ? current.id
                        : undefined;
                      return {
                        ...current,
                        mode: value === "" ? undefined : (value as "rvc" | "gpt"),
                        id: nextId,
                      };
                    });
                  }}
                  style={{ padding: "6px 9px", fontSize: 12.5 }}
                >
                  <option value="">跟随全局</option>
                  <option value="gpt">GPT（质量好、慢）</option>
                  <option value="rvc">RVC（快）</option>
                </select>
              </div>
              <div className="field" style={{ flex: 1 }}>
                <label>说话音色</label>
                <select
                  value={voice.id ?? ""}
                  disabled={voiceItems === null || (voiceItems.length === 0 && !voice.id)}
                  onChange={(event) => setVoice((current) => ({ ...current, id: event.target.value || undefined }))}
                  style={{ padding: "6px 9px", fontSize: 12.5 }}
                >
                  <option value="">跟随全局</option>
                  {voiceItems === null && <option value="" disabled>正在读取本机音色…</option>}
                  {voiceItems !== null && voiceChoices(voice.mode).length === 0 && (
                    <option value="" disabled>{voiceItems.length === 0 ? "未检测到声音插件" : "这个模式没有可用音色"}</option>
                  )}
                  {withCurrentVoice(voiceChoices(voice.mode), voice.id).map((item) => (
                    <option key={item.engine + ":" + item.id} value={item.id} disabled={!item.available}>
                      {(voice.mode ? "" : (item.engine === "gpt" ? "GPT · " : "RVC · ")) + item.name}
                      {item.available ? "" : "（不可用）"}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field" style={{ flex: 1 }}>
                <label>翻唱音色</label>
                <select
                  value={voice.coverId ?? ""}
                  disabled={voiceItems === null || (voiceItems.length === 0 && !voice.coverId)}
                  onChange={(event) => setVoice((current) => ({ ...current, coverId: event.target.value || undefined }))}
                  style={{ padding: "6px 9px", fontSize: 12.5 }}
                >
                  <option value="">跟随全局</option>
                  {voiceItems === null && <option value="" disabled>正在读取本机音色…</option>}
                  {voiceItems !== null && voiceChoices("rvc").length === 0 && (
                    <option value="" disabled>{voiceItems.length === 0 ? "未检测到声音插件" : "没有可用的 RVC 音色"}</option>
                  )}
                  {withCurrentVoice(voiceChoices("rvc"), voice.coverId).map((item) => (
                    <option key={item.engine + ":" + item.id} value={item.id} disabled={!item.available}>
                      {item.name}
                      {item.available ? "" : "（不可用）"}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="hint" style={{ textAlign: "left", marginTop: 6, lineHeight: 1.7 }}>
              {voiceItems === null
                ? "正在从本机读取音色…"
                : voiceItems.length === 0
                  ? "没检测到声音插件：先装 dsh-voice-studio 并重启 DSH Desktop，这里才会出现可选音色。音色模型不会上传，装了什么才能选什么。"
                  : (voicePluginOnline === false ? "DSH 插件离线，下面是上次读到的音色。" : "") +
                    "音色列表取自本机 dsh-voice-studio，模型不会上传。"}
            </div>
          </div>
        </div>

        <div className="dialog-foot">
          <button className="btn" onClick={onClose}>
            取消
          </button>
          <button className="btn primary" disabled={busy} onClick={() => void save()}>
            {busy ? "保存中…" : "保存"}
          </button>
        </div>
      </div>
    </div>
  );
}
