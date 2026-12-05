import type { SVGProps } from "react";

/** 由 whale-chat-icons 图标包生成：24×24 网格、线宽 1.5、圆头圆角。 */
type IconProps = SVGProps<SVGSVGElement> & { size?: number };

function base({ size = 18, ...props }: IconProps) {
  return {
    width: size,
    height: size,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.5,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    ...props,
  };
}
export const ChatIcon = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M7 5h10a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H9.5l-4.5 3.8V7a2 2 0 0 1 2-2z" />
    <path d="M8.5 10h7" />
    <path d="M8.5 13.2h4.5" />
  </svg>
);

export const ChevronDown = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M5.5 9.5l6.5 7 6.5-7" />
  </svg>
);

export const ChevronLeft = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M14.5 5.5l-7 6.5 7 6.5" />
  </svg>
);

export const ChevronRight = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M9.5 5.5l7 6.5-7 6.5" />
  </svg>
);

export const CloseIcon = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M6 6l12 12" />
    <path d="M18 6L6 18" />
  </svg>
);

export const ContactsIcon = (p: IconProps) => (
  <svg {...base(p)}>
    <circle cx="9" cy="9.5" r="2.8" />
    <path d="M3.5 20.5c0-3.3 2.5-5.5 5.5-5.5s5.5 2.2 5.5 5.5" />
    <circle cx="16.5" cy="8" r="2.2" />
    <path d="M14.8 14.5c2.5.3 4.2 2 4.5 4.8" />
  </svg>
);

export const DownloadIcon = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M12 4v11" />
    <path d="M7.5 11.5L12 16l4.5-4.5" />
    <path d="M4 20h16" />
  </svg>
);

export const FileIcon = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M14 2.5H6a2 2 0 0 0-2 2v15a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8.5l-6-6z" />
    <path d="M14 2.5V8h6" />
    <path d="M9 13h6" />
    <path d="M9 16.5h4" />
  </svg>
);

export const GlobeIcon = (p: IconProps) => (
  <svg {...base(p)}>
    <circle cx="12" cy="12" r="8" />
    <path d="M5.33 9.33h13.34" />
    <path d="M5.33 14.67h13.34" />
    <path d="M12 4v16" />
    <path d="M12 4c-6 3-6 13 0 16" />
    <path d="M12 4c6 3 6 13 0 16" />
  </svg>
);

export const ImageIcon = (p: IconProps) => (
  <svg {...base(p)}>
    <rect x="3" y="5" width="18" height="14" rx="2" />
    <circle cx="8.5" cy="10" r="1.5" />
    <path d="M21 17l-6-6-10 8" />
  </svg>
);

export const MenuIcon = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M4.5 7h15" />
    <path d="M4.5 12h15" />
    <path d="M4.5 17h15" />
  </svg>
);

export const MicOffIcon = (p: IconProps) => (
  <svg {...base(p)}>
    <rect x="9" y="2.5" width="6" height="10" rx="3" />
    <path d="M5.5 11.5a6.5 6.5 0 0 0 9.5 5.8" />
    <path d="M12 18.5V21" />
    <path d="M3.5 3.5l17 17" />
  </svg>
);

export const MicIcon = (p: IconProps) => (
  <svg {...base(p)}>
    <rect x="9" y="2.5" width="6" height="11" rx="3" />
    <path d="M5.5 11.5a6.5 6.5 0 0 0 13 0" />
    <path d="M12 18v3" />
  </svg>
);

export const MinimizeIcon = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M5 12h14" />
  </svg>
);

export const PaperclipIcon = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M20.5 12.5l-8.5 8.5a5 5 0 0 1-7-7l8.5-8.5a3.5 3.5 0 0 1 5 5l-8.5 8.5a2 2 0 0 1-3-3l8-8" />
  </svg>
);

export const PencilIcon = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M17 3.5l3.5 3.5L9.5 18l-4.5 1 1-4.5L17 3.5z" />
    <path d="M14.5 6.5l3 3" />
  </svg>
);

export const PhoneIcon = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.12.81.37 1.6.72 2.35a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.75.35 1.54.6 2.35.72A2 2 0 0 1 22 16.92z" />
  </svg>
);

export const PlusIcon = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M12 5v14" />
    <path d="M5 12h14" />
  </svg>
);

export const SearchIcon = (p: IconProps) => (
  <svg {...base(p)}>
    <circle cx="11" cy="11" r="7" />
    <path d="M20.5 20.5l-4-4" />
  </svg>
);

export const SendIcon = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M22 2L11 13" />
    <path d="M22 2l-7 20-4-9-9-4 20-7z" />
  </svg>
);

export const SettingsIcon = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M15.3 6.4L14.2 3.8 9.8 3.8 8.8 6.4 6 6 3.8 9.8 5.5 12 3.8 14.2 6 18 8.8 17.6 9.8 20.2 14.2 20.2 15.3 17.6 18 18 20.2 14.2 18.5 12 20.2 9.8 18 6z" />
    <circle cx="12" cy="12" r="3" />
  </svg>
);

export const SmartphoneIcon = (p: IconProps) => (
  <svg {...base(p)}>
    <rect x="7" y="3" width="10" height="18" rx="2" />
    <path d="M11 18.5h2" />
  </svg>
);

export const TrashIcon = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M3.5 6h17" />
    <path d="M8.5 6V4.5A1.5 1.5 0 0 1 10 3h4a1.5 1.5 0 0 1 1.5 1.5V6" />
    <path d="M19 6v13.5a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" />
    <path d="M10 11v6" />
    <path d="M14 11v6" />
  </svg>
);

export const UserIcon = (p: IconProps) => (
  <svg {...base(p)}>
    <circle cx="12" cy="8.5" r="3.2" />
    <path d="M4.5 20.5c0-3.8 3.4-6 7.5-6s7.5 2.2 7.5 6" />
  </svg>
);

export const VideoIcon = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M3 7.5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-9z" />
    <path d="M17 10.5l4-3.5v10l-4-3.5" />
  </svg>
);

export const MaximizeIcon = (p: IconProps) => (
  <svg {...base(p)}><rect x="4.5" y="4.5" width="15" height="15" rx="2" /></svg>
);

export const PhoneOffIcon = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.12.81.37 1.6.72 2.35a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.75.35 1.54.6 2.35.72A2 2 0 0 1 22 16.92z" />
    <path d="m3 3 18 18" />
  </svg>
);

export const LaptopIcon = (p: IconProps) => (
  <svg {...base(p)}>
    <rect x="4" y="5" width="16" height="10.5" rx="1.6" />
    <path d="M2.5 18.5h19" />
  </svg>
);

export const QrIcon = (p: IconProps) => (
  <svg {...base(p)}>
    <rect x="3.5" y="3.5" width="17" height="17" rx="2" />
    <rect x="7" y="7" width="4" height="4" rx="0.5" />
    <rect x="13" y="7" width="4" height="4" rx="0.5" />
    <rect x="7" y="13" width="4" height="4" rx="0.5" />
    <rect x="13" y="13" width="4" height="4" rx="0.5" fill="currentColor" stroke="none" />
  </svg>
);

export const PlayIcon = (p: IconProps) => (
  <svg width={p.size ?? 18} height={p.size ?? 18} viewBox="0 0 24 24" fill="currentColor" stroke="none" {...p}>
    <path d="M8 5.5v13a1 1 0 0 0 1.5.87l11-6.5a1 1 0 0 0 0-1.74l-11-6.5A1 1 0 0 0 8 5.5z" />
  </svg>
);

export const PauseIcon = (p: IconProps) => (
  <svg width={p.size ?? 18} height={p.size ?? 18} viewBox="0 0 24 24" fill="currentColor" stroke="none" {...p}>
    <rect x="7" y="5" width="4" height="14" rx="1" />
    <rect x="13" y="5" width="4" height="14" rx="1" />
  </svg>
);

export const WhaleLogo = (p: IconProps) => (
  <svg width={p.size ?? 24} height={p.size ?? 24} viewBox="0 0 24 24" fill="none" {...p}>
    <path d="M4.6 13.6C4.6 10.2 7.6 8.1 11 8.1c3.6 0 6.5 2.4 6.5 5.5 0 2.7-2.9 4.6-6.5 4.6-3.4 0-6.4-1.7-6.4-4.6Z" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
    <path d="M17.6 11.3 21 9.1v6.4l-3.4-2.2Z" fill="currentColor" />
    <path d="M8.3 12.5a.9.9 0 1 0 .01 0Z" fill="currentColor" />
    <path d="M9.6 7.3c0-1.5.8-2.3 1.7-3" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
  </svg>
);

/* ---------------- 功能图标（手绘，替代 emoji） ---------------- */

export const SmileIcon = (p: IconProps) => (
  <svg {...base(p)}>
    <circle cx="12" cy="12" r="8.3" />
    <path d="M8.9 14.1c.8 1.3 1.9 1.9 3.1 1.9s2.3-.6 3.1-1.9" />
    <path d="M9.5 9.7v.6" />
    <path d="M14.5 9.7v.6" />
  </svg>
);

export const CheckIcon = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M5 12.6l4.4 4.4L19 7.4" />
  </svg>
);

export const DoubleCheckIcon = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M2 12.8l4 4L14.2 8.6" />
    <path d="M9.4 12.8l4 4L21.6 8.6" />
  </svg>
);

export const CheckAllIcon = (p: IconProps) => (
  <svg {...base(p)}>
    <rect x="3.5" y="3.5" width="17" height="17" rx="4.5" />
    <path d="M8 12.3l2.9 2.9L16.2 9.6" />
  </svg>
);

export const HeartIcon = ({ filled = false, ...p }: IconProps & { filled?: boolean }) => (
  <svg {...base(p)} fill={filled ? "currentColor" : "none"} stroke={filled ? "none" : "currentColor"}>
    <path d="M12 20.2c-.6 0-7.6-4.5-7.6-9.5a4.2 4.2 0 0 1 7.6-2.5 4.2 4.2 0 0 1 7.6 2.5c0 5-7 9.5-7.6 9.5z" />
  </svg>
);

export const HomeIcon = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M4 10.4L12 4l8 6.4V19a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 19v-8.6z" />
    <path d="M9.5 20.5v-6h5v6" />
  </svg>
);

export const NoteIcon = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M5 4.5h9.2L19 9.3v10.2a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 5 19.5v-15z" />
    <path d="M14.2 4.5v4.8H19" />
    <path d="M8.5 13.2h7" />
    <path d="M8.5 16.6h4.6" />
  </svg>
);

export const CameraIcon = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M3.5 8.6a2 2 0 0 1 2-2h2l1.2-2h6.6l1.2 2h2a2 2 0 0 1 2 2v8.4a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2V8.6z" />
    <circle cx="12" cy="12.6" r="3.2" />
  </svg>
);

export const StarIcon = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M12 4.3l2.4 4.8 5.3.8-3.8 3.7.9 5.3-4.8-2.5-4.8 2.5.9-5.3L4.3 9.9l5.3-.8L12 4.3z" />
  </svg>
);

export const ChartIcon = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M4 19.5V4.5" />
    <path d="M4 19.5h16" />
    <path d="M8.2 16v-4.4" />
    <path d="M12.4 16V7.8" />
    <path d="M16.6 16v-2.6" />
  </svg>
);

export const WalkIcon = (p: IconProps) => (
  <svg {...base(p)}>
    <circle cx="13.2" cy="4.8" r="1.8" />
    <path d="M12.6 8.4l-2 3.4 2.6 2.1.9 5.6" />
    <path d="M10.6 11.8l-3.4 1.5-1.3 3.4" />
    <path d="M13.2 13.9l3-.7 2.1 3.2" />
  </svg>
);

export const EyeIcon = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M2.6 12S6.2 6 12 6s9.4 6 9.4 6-3.6 6-9.4 6-9.4-6-9.4-6z" />
    <circle cx="12" cy="12" r="2.6" />
  </svg>
);

export const SparkIcon = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M11 4.2l1.5 4.3 4.3 1.5-4.3 1.5L11 15.8 9.5 11.5 5.2 10l4.3-1.5L11 4.2z" />
    <path d="M18 15.4l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8.8-2.2z" />
  </svg>
);

export const ThumbUpIcon = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M6.6 10.6v9.4" />
    <path d="M6.6 20h9.5a2 2 0 0 0 2-1.7l1.1-5.8a2 2 0 0 0-2-2.4h-3.8l.7-3.3A2.2 2.2 0 0 0 12 4.2l-5.4 6.4" />
  </svg>
);
/** 日记本：功能图标，替代 emoji。 */
export const BookIcon = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M5 4.5h9.5a3 3 0 0 1 3 3v12H8a3 3 0 0 1-3-3v-12z" />
    <path d="M5 16.5a3 3 0 0 1 3-3h9.5" />
    <path d="M8.5 8h6" />
    <path d="M8.5 11h4.5" />
  </svg>
);
