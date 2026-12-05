import { useCallback, useEffect, useRef, useState } from "react";
import type { Health } from "../types";
import {
  BookIcon,
  ChatIcon,
  CloseIcon,
  ContactsIcon,
  GlobeIcon,
  MaximizeIcon,
  MenuIcon,
  MinimizeIcon,
  SettingsIcon,
  SmartphoneIcon,
  UserIcon,
  WhaleLogo,
} from "../Icons";

export type Tab = "chat" | "contacts" | "moments" | "diary" | "me" | "profile" | "settings";

const TABS: { id: Tab; Icon: (props: { size?: number }) => JSX.Element; label: string }[] = [
  { id: "chat", Icon: ChatIcon, label: "聊天" },
  { id: "contacts", Icon: ContactsIcon, label: "通讯" },
  { id: "moments", Icon: GlobeIcon, label: "动态" },
  { id: "diary", Icon: BookIcon, label: "日记" },
  { id: "me", Icon: UserIcon, label: "我的" },
];

/** 自绘标题栏：可拖动，右侧三个窗口按钮。 */
export function TitleBar({
  title,
  subtitle,
  onToggleList,
}: {
  title: string;
  subtitle?: string;
  onToggleList?: () => void;
}) {
  return (
    <div className="titlebar">
      {onToggleList && (
        <button className="win-btn side" onClick={onToggleList} title="收起/展开列表">
          <MenuIcon size={14} />
        </button>
      )}
      <div className="titlebar-drag">
        <div className="titlebar-logo"><WhaleLogo size={16} /></div>
        <div className="titlebar-title">
          鲸聊
          {subtitle ? <span className="titlebar-sub"> · {subtitle}</span> : null}
        </div>
      </div>
      <div className="titlebar-buttons">
        <button className="win-btn" onClick={() => void window.whale?.winMinimize()} title="最小化"><MinimizeIcon size={12} /></button>
        <button className="win-btn" onClick={() => void window.whale?.winToggleMaximize()} title="最大化"><MaximizeIcon size={12} /></button>
        <button className="win-btn close" onClick={() => void window.whale?.winClose()} title="关闭"><CloseIcon size={13} /></button>
      </div>
    </div>
  );
}

export function NavRail({
  tab,
  onChange,
  health,
  unread,
  onAvatar,
  onPair,
  onSettings,
}: {
  tab: Tab;
  onChange: (tab: Tab) => void;
  health: Health | null;
  unread: number;
  onAvatar: () => void;
  onPair: () => void;
  onSettings: () => void;
}) {
  const foundIndex = TABS.findIndex((item) => item.id === tab);
  const activeIndex = foundIndex < 0 ? 0 : foundIndex;
  const showIndicator = foundIndex >= 0;

  return (
    <nav className="rail">
      <button className="rail-avatar" onClick={onAvatar} title="我的主页">
        <WhaleLogo size={26} />
      </button>
      <div className="rail-tabs">
        {/* 临界阻尼弹簧滑动的高亮条 */}
        <span
          className="rail-indicator"
          style={{
            transform: "translate3d(0," + activeIndex * 54 + "px,0)",
            opacity: showIndicator ? 1 : 0,
          }}
        />
        {TABS.map((item) => (
          <button
            key={item.id}
            className={"rail-tab" + (tab === item.id ? " on" : "")}
            onClick={() => onChange(item.id)}
            title={item.label}
          >
            <span className="rail-icon"><item.Icon size={18} /></span>
            <span className="rail-label">{item.label}</span>
            {item.id === "chat" && unread > 0 && <span className="rail-badge">{unread > 99 ? "99+" : unread}</span>}
          </button>
        ))}
      </div>
      <div className="rail-bottom">
        <button
          className={"rail-tab small" + (health?.phoneOnline ? " online" : "")}
          onClick={onPair}
          title={health?.phoneOnline ? "手机已连接" : "配对手机"}
        >
          <span className="rail-icon"><SmartphoneIcon size={18} /></span>
          <span className="rail-label">设备</span>
        </button>
        <button className="rail-tab small" onClick={onSettings} title="设置">
          <SettingsIcon size={18} />
          <span className="rail-label">设置</span>
        </button>
      </div>
    </nav>
  );
}

export function StatusBar({
  health,
  unread,
  version,
}: {
  health: Health | null;
  unread: number;
  version: string;
}) {
  const online = health?.ok ?? false;
  const quality = health?.phoneOnline ? "网络良好" : "手机未连接";
  return (
    <footer className="statusbar">
      <span className={"dot" + (online ? " on" : "")} />
      <span>{online ? "本机服务在线" : "服务未连接"}</span>
      <span className="sep">·</span>
      <span>{quality}</span>
      {unread > 0 && (
        <>
          <span className="sep">·</span>
          <span>未读 {unread} 条</span>
        </>
      )}
      <span className="statusbar-spacer" />
      <span className="statusbar-version">v{version}</span>
    </footer>
  );
}

/** 三栏骨架：导航条 + 列表栏（可拖宽）+ 主内容区。 */
export function Shell({
  title,
  subtitle,
  tab,
  onChange,
  health,
  unread,
  version,
  onAvatar,
  onPair,
  onSettings,
  list,
  children,
}: {
  title: string;
  subtitle?: string;
  tab: Tab;
  onChange: (tab: Tab) => void;
  health: Health | null;
  unread: number;
  version: string;
  onAvatar: () => void;
  onPair: () => void;
  onSettings: () => void;
  list: React.ReactNode;
  children: React.ReactNode;
}) {
  const [width, setWidth] = useState(() => Number(localStorage.getItem("whale.listWidth") ?? 280));
  const [narrow, setNarrow] = useState(() => window.innerWidth < 960);
  const [collapsed, setCollapsed] = useState(false);
  const dragging = useRef(false);

  useEffect(() => {
    const onResize = () => {
      const isNarrow = window.innerWidth < 960;
      setNarrow(isNarrow);
      if (!isNarrow) setCollapsed(false);
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  // 动态是整页（QQ 空间那套），不显示左侧会话栏
  const listVisible = !(narrow && collapsed) && tab !== "moments";

  useEffect(() => {
    localStorage.setItem("whale.listWidth", String(width));
  }, [width]);

  const onDown = useCallback(() => {
    dragging.current = true;
    document.body.style.cursor = "col-resize";
  }, []);

  useEffect(() => {
    const move = (event: MouseEvent) => {
      if (!dragging.current) return;
      setWidth(Math.min(460, Math.max(200, event.clientX - 68)));
    };
    const up = () => {
      dragging.current = false;
      document.body.style.cursor = "";
    };
    window.addEventListener("mousemove", move);
    window.addEventListener("mouseup", up);
    return () => {
      window.removeEventListener("mousemove", move);
      window.removeEventListener("mouseup", up);
    };
  }, []);

  return (
    <div className="shell">
      <TitleBar
        title={title}
        subtitle={subtitle}
        onToggleList={narrow ? () => setCollapsed((value) => !value) : undefined}
      />
      <div className="shell-body">
        <NavRail
          tab={tab}
          onChange={onChange}
          health={health}
          unread={unread}
          onAvatar={onAvatar}
          onPair={onPair}
          onSettings={onSettings}
        />
        {listVisible && (
          <>
            <aside className="listpane" style={{ width }}>
              {list}
            </aside>
            <div className="splitter" onMouseDown={onDown} />
          </>
        )}
        <main className="mainpane">{children}</main>
      </div>
      <StatusBar health={health} unread={unread} version={version} />
    </div>
  );
}