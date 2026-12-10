import { useEffect, useState } from "react";
import { api } from "../api";
import type { ConversationInfo, Health } from "../types";
import { ChatIcon, CloseIcon } from "../Icons";

/**
 * 普通会话（电脑 ↔ 手机）自己的设置：名字、置顶、免打扰，以及看已配对设备。
 * 以前右上角齿轮直接跳到全局设置页，容易被误以为是「这个对话的设置」。
 */
export default function ChatSettingsDialog({
  conversation,
  health,
  pinned,
  muted,
  onClose,
  onSaved,
  onToast,
}: {
  conversation: ConversationInfo;
  health: Health | null;
  pinned: boolean;
  muted: boolean;
  onClose: () => void;
  onSaved: (next: { title: string; pinned: boolean; muted: boolean }) => void;
  onToast: (text: string) => void;
}) {
  const [title, setTitle] = useState(conversation.title);
  const [pin, setPin] = useState(pinned);
  const [mute, setMute] = useState(muted);
  const [busy, setBusy] = useState(false);
  const [devices, setDevices] = useState<{ deviceId: string; name: string; pairedAt: number; online: boolean }[]>([]);

  useEffect(() => {
    api
      .devices()
      .then((result) => setDevices(result.devices ?? []))
      .catch(() => undefined);
  }, [health?.phoneOnline]);

  const save = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const cleaned = title.trim() || "聊天";
      if (cleaned !== conversation.title) {
        await api.updateConversation(conversation.id, { title: cleaned });
      }
      onSaved({ title: cleaned, pinned: pin, muted: mute });
      onClose();
    } catch (error) {
      onToast("保存失败：" + (error instanceof Error ? error.message : String(error)));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="backdrop" onClick={onClose}>
      <div className="dialog" onClick={(event) => event.stopPropagation()}>
        <div className="dialog-head">
          <ChatIcon size={16} />
          <div className="dialog-title">聊天设置</div>
          <button className="icon-btn" style={{ marginLeft: "auto" }} onClick={onClose}>
            <CloseIcon size={16} />
          </button>
        </div>
        <div className="dialog-body">
          <div className="field">
            <label>会话名字</label>
            <input
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              placeholder="比如：家里那台手机"
              autoFocus
            />
          </div>

          <div className="row between">
            <div>
              <div style={{ fontSize: 13 }}>置顶会话</div>
              <div className="hint" style={{ textAlign: "left", marginTop: 2 }}>排在会话列表最上面</div>
            </div>
            <button className={"switch" + (pin ? " on" : "")} aria-label="置顶会话" onClick={() => setPin(!pin)} />
          </div>

          <div className="row between">
            <div>
              <div style={{ fontSize: 13 }}>消息免打扰</div>
              <div className="hint" style={{ textAlign: "left", marginTop: 2 }}>不弹系统通知，未读角标还在</div>
            </div>
            <button className={"switch" + (mute ? " on" : "")} aria-label="消息免打扰" onClick={() => setMute(!mute)} />
          </div>

          <div className="field">
            <label>这条对话</label>
            <div className="hint" style={{ textAlign: "left", lineHeight: 1.8 }}>
              「电脑 ↔ 手机」的固定通道，不能删除。想换手机就重新配对，记录都会留在电脑上。
            </div>
          </div>

          <div className="field">
            <label>已配对设备</label>
            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              {devices.length === 0 && <div className="hint" style={{ textAlign: "left" }}>还没有配对设备</div>}
              {devices.map((device) => (
                <div className="row between" key={device.deviceId}>
                  <span style={{ fontSize: 12.5 }}>{device.name || "手机"}</span>
                  <span className="hint">
                    {device.online ? "在线" : "离线"} · {new Date(device.pairedAt).toLocaleDateString("zh-CN")} 配对
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
        <div className="dialog-foot">
          <button className="btn" onClick={onClose}>取消</button>
          <button className="btn primary" disabled={busy} onClick={() => void save()}>
            {busy ? "保存中…" : "保存"}
          </button>
        </div>
      </div>
    </div>
  );
}
