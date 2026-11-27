import { useEffect, useState } from "react";

/**
 * 自绘确认框。
 * Electron 里的 window.confirm 在部分会话根本弹不出来，点了像没反应，
 * 所以统一走这个：调用方 await askConfirm(...)，App 里挂一个 <ConfirmHost />。
 */

type Request = {
  id: number;
  text: string;
  okText?: string;
  resolve: (ok: boolean) => void;
};

let pending: Request | null = null;
let notify: ((request: Request | null) => void) | null = null;
let seq = 0;

export function askConfirm(text: string, okText?: string): Promise<boolean> {
  return new Promise((resolve) => {
    const request: Request = { id: ++seq, text, okText, resolve };
    pending = request;
    if (notify) notify(request);
    else resolve(false);
  });
}

export function ConfirmHost() {
  const [request, setRequest] = useState<Request | null>(pending);

  useEffect(() => {
    notify = (next) => setRequest(next);
    return () => {
      notify = null;
    };
  }, []);

  if (!request) return null;

  const close = (ok: boolean) => {
    const target = request;
    setRequest(null);
    pending = null;
    target.resolve(ok);
  };

  return (
    <div className="backdrop" onClick={() => close(false)}>
      <div className="dialog" onClick={(event) => event.stopPropagation()}>
        <div className="dialog-head">
          <div className="dialog-title">确认</div>
        </div>
        <div className="dialog-body">
          <div style={{ fontSize: 13, lineHeight: 1.7 }}>{request.text}</div>
        </div>
        <div className="dialog-foot">
          <button className="btn" onClick={() => close(false)}>
            取消
          </button>
          <button className="btn danger" onClick={() => close(true)}>
            {request.okText ?? "确定"}
          </button>
        </div>
      </div>
    </div>
  );
}
