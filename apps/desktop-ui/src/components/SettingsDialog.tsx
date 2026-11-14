import { useEffect, useState } from "react";
import { api } from "../api";
import type { Health, Prefs } from "../types";
import { CloseIcon, SettingsIcon } from "../Icons";

export default function SettingsDialog({
  health,
  prefs,
  onClose,
  onPrefs,
  onToast,
}: {
  health: Health | null;
  prefs: Prefs;
  onClose: () => void;
  onPrefs: (prefs: Prefs) => void;
  onToast: (text: string) => void;
}) {
  const [deviceName, setDeviceName] = useState(String(prefs.deviceName ?? "这台电脑"));
  const [theme, setTheme] = useState<"dark" | "light">((prefs.theme as "dark" | "light") ?? "light");
  const [accent, setAccent] = useState(String(prefs.accent ?? "#fb7299"));
  const [radius, setRadius] = useState(Number(prefs.bubbleRadius ?? 18));
  const [fontSize, setFontSize] = useState(Number(prefs.fontSize ?? 14.5));
  const [bridgeHint, setBridgeHint] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [autoStart, setAutoStart] = useState(false);
  const [feed, setFeed] = useState(String(prefs.updateFeed ?? ""));
  const [updating, setUpdating] = useState(false);

  useEffect(() => {
    window.whale?.loginItemState().then(setAutoStart).catch(() => undefined);
  }, []);

  useEffect(() => {
    setBridgeHint(health?.bridgeHint ?? null);
  }, [health?.bridgeHint]);

  const save = async () => {
    setBusy(true);
    try {
      const result = await api.savePrefs({
        deviceName: deviceName.trim() || "这台电脑",
        theme,
        accent,
        bubbleRadius: radius,
        fontSize,
        updateFeed: feed.trim(),
      });
      if (window.whale) await window.whale.setLoginItem(autoStart);
      onPrefs(result.prefs);
      onToast("设置已保存");
      onClose();
    } catch (error) {
      onToast(error instanceof Error ? error.message : "保存失败");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="backdrop" onClick={onClose}>
      <div className="dialog wide" onClick={(event) => event.stopPropagation()}>
        <div className="dialog-head">
          <SettingsIcon size={17} />
          <div className="dialog-title">设置</div>
          <button className="icon-btn" style={{ marginLeft: "auto" }} onClick={onClose}><CloseIcon size={16} /></button>
        </div>

        <div className="dialog-body">
          <div className="field">
            <label>这台电脑的名字（手机看到的）</label>
            <input value={deviceName} onChange={(event) => setDeviceName(event.target.value)} />
          </div>

          <div className="row between">
            <div>
              <div style={{ fontSize: 13 }}>界面主题</div>
              <div className="hint" style={{ textAlign: "left", marginTop: 2 }}>深色海洋 / 浅色</div>
            </div>
            <div className="row">
              <button
                className={"btn" + (theme === "dark" ? " primary" : "")}
                onClick={() => setTheme("dark")}
              >
                深色
              </button>
              <button
                className={"btn" + (theme === "light" ? " primary" : "")}
                onClick={() => setTheme("light")}
              >
                浅色
              </button>
            </div>
          </div>

          <div className="row between">
            <div>
              <div style={{ fontSize: 13 }}>强调色</div>
              <div className="hint" style={{ textAlign: "left", marginTop: 2 }}>按钮和气泡的颜色</div>
            </div>
            <input
              type="color"
              value={accent}
              onChange={(event) => setAccent(event.target.value)}
              style={{ width: 52, height: 32, borderRadius: 8, border: "1px solid var(--line)", background: "var(--surface)" }}
            />
          </div>

          <div className="field">
            <label>气泡圆角：{radius}px</label>
            <input type="range" min={6} max={26} value={radius} onChange={(event) => setRadius(Number(event.target.value))} />
          </div>

          <div className="field">
            <label>字号：{fontSize}px</label>
            <input
              type="range"
              min={13}
              max={17}
              step={0.5}
              value={fontSize}
              onChange={(event) => setFontSize(Number(event.target.value))}
            />
          </div>

          <div className="field">
            <label>DSH 桥（AI 回复）</label>
            <div className="row between">
              <span style={{ fontSize: 12.5, color: health?.bridgeRunning ? "#57d98f" : "var(--muted)" }}>
                {health?.bridgeRunning ? "运行中" : "未运行"}
                {bridgeHint ? " · " + bridgeHint : ""}
              </span>
              <button
                className="btn"
                onClick={async () => {
                  try {
                    const result = await api.restartBridge();
                    setBridgeHint(result.hint);
                    onToast(result.running ? "桥已重启" : "桥没起来：" + (result.hint ?? ""));
                  } catch (error) {
                    onToast(error instanceof Error ? error.message : "重启失败");
                  }
                }}
              >
                重启
              </button>
            </div>
          </div>

          <div className="field">
            <label>数据目录</label>
            <input readOnly value={health?.dataDir ?? ""} style={{ fontSize: 11.5, color: "var(--muted)" }} />
          </div>

          <div className="row between">
            <div>
              <div style={{ fontSize: 13 }}>开机自启</div>
              <div className="hint" style={{ textAlign: "left", marginTop: 2 }}>登录 Windows 后自动打开（最小化到托盘）</div>
            </div>
            <button
              className={"switch" + (autoStart ? " on" : "")}
              onClick={() => setAutoStart(!autoStart)}
              aria-label="开机自启"
            />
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

          <div className="row between">
            <div>
              <div style={{ fontSize: 13 }}>解除手机配对</div>
              <div className="hint" style={{ textAlign: "left", marginTop: 2 }}>解除后手机要重新扫码</div>
            </div>
            <button
              className="btn danger"
              onClick={async () => {
                await api.unpair();
                onToast("已解除配对");
                onClose();
              }}
            >
              解除
            </button>
          </div>

          {health?.peer ? (
            <div className="hint" style={{ textAlign: "left" }}>
              当前配对的设备：<strong>{health.peer}</strong>
            </div>
          ) : null}
        </div>

        <div className="dialog-foot">
          <button className="btn" onClick={onClose}>取消</button>
          <button className="btn primary" disabled={busy} onClick={() => void save()}>保存</button>
        </div>
      </div>
    </div>
  );
}
