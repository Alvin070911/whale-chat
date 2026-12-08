import { useEffect, useState } from "react";
import type { TaskInfo } from "../types";
import { SparkIcon } from "../Icons";

function clock(seconds: number): string {
  const value = Math.max(0, Math.round(seconds));
  const minutes = Math.floor(value / 60);
  return minutes > 0 ? minutes + ":" + String(value % 60).padStart(2, "0") : value + " 秒";
}

/**
 * 输入框上面的任务条：翻唱（分离 → 换声 → 混音）这种几分钟起步的活，
 * 插件把阶段和百分比报给主机，这里显示进度和已用时间。
 */
export function TaskBar({ tasks }: { tasks: TaskInfo[] }) {
  const [now, setNow] = useState(() => Date.now());
  const running = tasks.some((task) => task.status === "running");
  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [running]);
  if (tasks.length === 0) return null;
  return (
    <div className="task-bar">
      {tasks.map((task) => {
        const seconds = Math.max(0, (now - task.startedAt) / 1000);
        const done = task.status === "done";
        const failed = task.status === "failed";
        const percent = Math.max(0, Math.min(100, task.percent));
        const known = task.percent >= 0;
        return (
          <div className={"task-row" + (done ? " done" : "") + (failed ? " failed" : "")} key={task.id}>
            <span className="task-icon">
              <SparkIcon size={14} />
            </span>
            <div className="task-main">
              <div className="task-head">
                <span className="task-label">
                  {task.kind === "cover" && !task.label.startsWith("翻唱") ? "翻唱 · " : ""}
                  {task.label}
                </span>
                <span className="task-time">{done ? "完成" : failed ? "失败" : "已用 " + clock(seconds)}</span>
              </div>
              <div className={"task-track" + (known ? "" : " indet") + (done ? " full" : "")}>
                <span className="task-fill" style={known ? { width: percent + "%" } : undefined} />
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
