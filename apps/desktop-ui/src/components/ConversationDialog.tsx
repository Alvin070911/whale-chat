import { useState } from "react";
import { api } from "../api";
import type { ConversationInfo } from "../types";
import { CloseIcon } from "../Icons";

/** 编辑某个 AI 会话的人设：名字 + 她是谁 / 怎么说话。 */
export default function ConversationDialog({
  conversation,
  onClose,
  onSaved,
  onToast,
}: {
  conversation: ConversationInfo;
  onClose: () => void;
  onSaved: (next: ConversationInfo) => void;
  onToast: (text: string) => void;
}) {
  const [title, setTitle] = useState(conversation.title);
  const [role, setRole] = useState(conversation.role ?? "");
  const [busy, setBusy] = useState(false);

  const save = async () => {
    setBusy(true);
    try {
      const result = await api.updateConversation(conversation.id, {
        title: title.trim() || "AI 会话",
        role: role.trim(),
      });
      onSaved(result.conversation);
      onToast("人设已更新");
      onClose();
    } catch (error) {
      onToast(error instanceof Error ? error.message : "保存失败");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="backdrop" onClick={onClose}>
      <div className="dialog" onClick={(event) => event.stopPropagation()}>
        <div className="dialog-head">
          <div className="dialog-title">人设</div>
          <button className="icon-btn" style={{ marginLeft: "auto" }} onClick={onClose}><CloseIcon size={16} /></button>
        </div>
        <div className="dialog-body">
          <div className="field">
            <label>名字</label>
            <input value={title} onChange={(event) => setTitle(event.target.value)} />
          </div>
          <div className="field">
            <label>她是谁 / 怎么说话</label>
            <textarea
              value={role}
              onChange={(event) => setRole(event.target.value)}
              style={{ minHeight: 140 }}
              placeholder="比如：住在鲸聊里的鲸鱼，说话短、口语，像熟人不像助手；不许叫「您」，不列点，不说「作为 AI」"
            />
            <div className="hint" style={{ textAlign: "left" }}>
              这段会拼进每条消息的 prompt，改完下一条就生效
            </div>
          </div>
        </div>
        <div className="dialog-foot">
          <button className="btn" onClick={onClose}>取消</button>
          <button className="btn primary" disabled={busy} onClick={() => void save()}>保存</button>
        </div>
      </div>
    </div>
  );
}
