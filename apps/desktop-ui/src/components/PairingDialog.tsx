import { useEffect, useRef, useState } from "react";
import QRCode from "qrcode";
import { api } from "../api";
import type { Health } from "../types";
import { CloseIcon, QrIcon } from "../Icons";

export default function PairingDialog({
  health,
  onClose,
  onPaired,
  onToast,
}: {
  health: Health | null;
  onClose: () => void;
  onPaired: () => void;
  onToast?: (text: string) => void;
}) {
  const [code, setCode] = useState<string | null>(null);
  const [qr, setQr] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [left, setLeft] = useState(300);
  const closedRef = useRef(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const session = await api.pairBegin();
        if (cancelled) return;
        setCode(session.code);
        const dataUrl = await QRCode.toDataURL(session.code, {
          width: 440,
          margin: 1,
          errorCorrectionLevel: "M",
          color: { dark: "#0a1020", light: "#ffffff" },
        });
        if (!cancelled) setQr(dataUrl);
        setLeft(Math.max(0, Math.round((session.expiresAt - Date.now()) / 1000)));
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : "生成配对码失败");
      }
    })();
    return () => {
      cancelled = true;
      if (!closedRef.current) api.pairCancel().catch(() => undefined);
    };
  }, []);

  useEffect(() => {
    if (health?.phoneOnline) {
      closedRef.current = true;
      onPaired();
    }
  }, [health?.phoneOnline]);

  useEffect(() => {
    const timer = window.setInterval(() => setLeft((value) => Math.max(0, value - 1)), 1000);
    return () => window.clearInterval(timer);
  }, []);

  return (
    <div className="backdrop" onClick={onClose}>
      <div className="dialog" onClick={(event) => event.stopPropagation()}>
        <div className="dialog-head">
          <QrIcon size={17} />
          <div className="dialog-title">配对手机</div>
          <button className="icon-btn" style={{ marginLeft: "auto" }} onClick={onClose}><CloseIcon size={16} /></button>
        </div>
        <div className="dialog-body">
          {error ? (
            <div className="hint" style={{ color: "var(--danger)" }}>{error}</div>
          ) : qr ? (
            <>
              <div className="qr-box"><img src={qr} alt="配对二维码" /></div>
              <div className="hint">
                用手机上的鲸聊扫这个码<br />
                手机和电脑要在同一个 Wi-Fi 下
              </div>
              <div className="hint">
                有效期还剩 <strong style={{ color: left > 60 ? "var(--text)" : "var(--danger)" }}>{left}</strong> 秒
              </div>
              <div className="hint" style={{ fontSize: 10.5, opacity: 0.75 }}>
                扫不上码就复制配对码，粘到手机的「手动连接」里<br />
                {health?.lanIp ?? "—"} · 端口 {health?.wsPort ?? 47800}
              </div>
              <div className="hint" style={{ fontSize: 10.5, opacity: 0.85, lineHeight: 1.8 }}>
                手机一直「连不上电脑」？{" "}
                <button
                  className="link-like"
                  onClick={async () => {
                    onToast?.("正在修复防火墙…");
                    const result = await window.whale?.openFirewall();
                    if (result?.ok) {
                      onToast?.(result.elevated ? "已修复（管理员权限已确认），手机重新连一次" : "已修复：端口 47800-47802 已放行");
                    } else {
                      onToast?.("没修好：" + (result?.reason ?? "未知错误"));
                    }
                  }}
                >
                  点这里修复
                </button>
                <br />
                同一 Wi-Fi 下还连不上，看看路由器有没有开「AP 隔离」，或把电脑的 Wi-Fi 设成「专用网络」。
              </div>
              <button
                className="btn"
                style={{ alignSelf: "center" }}
                onClick={async () => {
                  if (!code) return;
                  try {
                    await navigator.clipboard.writeText(code);
                  } catch {
                    const input = document.createElement("input");
                    input.value = code;
                    document.body.appendChild(input);
                    input.select();
                    document.execCommand("copy");
                    input.remove();
                  }
                }}
              >
                复制配对码
              </button>
            </>
          ) : (
            <div className="hint">正在生成…</div>
          )}
        </div>
      </div>
    </div>
  );
}
