import type { SVGProps } from "react";

type IconProps = SVGProps<SVGSVGElement> & { size?: number };

function base({ size = 18, ...props }: IconProps) {
  return {
    width: size,
    height: size,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.7,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    ...props,
  };
}

export const SendIcon = (p: IconProps) => (
  <svg {...base(p)}><path d="M4.5 12 20 5l-3.2 14.2-4.6-4.4-3.1 3.1-.4-4.6z" /><path d="m10.8 13.3 5.7-5.6" /></svg>
);
export const PaperclipIcon = (p: IconProps) => (
  <svg {...base(p)}><path d="M20 11.5 12 19.4a5 5 0 0 1-7.1-7L13 4.3a3.3 3.3 0 0 1 4.7 4.7l-8.2 8a1.7 1.7 0 0 1-2.4-2.4l7.6-7.4" /></svg>
);
export const SearchIcon = (p: IconProps) => (
  <svg {...base(p)}><circle cx="11" cy="11" r="6.5" /><path d="m16 16 4 4" /></svg>
);
export const PlusIcon = (p: IconProps) => (
  <svg {...base(p)}><path d="M12 5v14M5 12h14" /></svg>
);
export const SettingsIcon = (p: IconProps) => (
  <svg {...base(p)}><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-2.9 1.2 2 2 0 1 1-4 0 1.7 1.7 0 0 0-2.9-1.2l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1A1.7 1.7 0 0 0 2.6 15a2 2 0 1 1 0-4 1.7 1.7 0 0 0 1.2-2.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1A1.7 1.7 0 0 0 9 4.6a2 2 0 1 1 4 0 1.7 1.7 0 0 0 2.9 1.2l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1A1.7 1.7 0 0 0 19.4 15z" /></svg>
);
export const PhoneIcon = (p: IconProps) => (
  <svg {...base(p)}><path d="M6.5 3.5h2.2l1.4 3.6-1.8 1.3a11 11 0 0 0 5.3 5.3l1.3-1.8 3.6 1.4v2.2a2 2 0 0 1-2.2 2 15.5 15.5 0 0 1-13.9-13.9 2 2 0 0 1 2-2.1z" /></svg>
);
export const VideoIcon = (p: IconProps) => (
  <svg {...base(p)}><rect x="2.5" y="6" width="13" height="12" rx="3" /><path d="m16 11 5-3v8l-5-3z" /></svg>
);
export const ChevronRight = (p: IconProps) => (
  <svg {...base(p)}><path d="m9 6 6 6-6 6" /></svg>
);
export const ChevronDown = (p: IconProps) => (
  <svg {...base(p)}><path d="m6 9 6 6 6-6" /></svg>
);
export const CloseIcon = (p: IconProps) => (
  <svg {...base(p)}><path d="M6 6l12 12M18 6 6 18" /></svg>
);
export const DownloadIcon = (p: IconProps) => (
  <svg {...base(p)}><path d="M12 4v10" /><path d="m8 10.5 4 4 4-4" /><path d="M5 19h14" /></svg>
);
export const PlayIcon = (p: IconProps) => (
  <svg {...base(p)}><path d="M8 5.5 18 12 8 18.5z" fill="currentColor" stroke="none" /></svg>
);
export const PauseIcon = (p: IconProps) => (
  <svg {...base(p)}><rect x="7" y="5" width="3.4" height="14" rx="1.2" fill="currentColor" stroke="none" /><rect x="13.6" y="5" width="3.4" height="14" rx="1.2" fill="currentColor" stroke="none" /></svg>
);
export const MicIcon = (p: IconProps) => (
  <svg {...base(p)}><rect x="9" y="3" width="6" height="10" rx="3" /><path d="M5.5 11a6.5 6.5 0 0 0 13 0" /><path d="M12 17.5V21" /></svg>
);
export const MicOffIcon = (p: IconProps) => (
  <svg {...base(p)}><path d="M9 9V6a3 3 0 0 1 5.6-1.5" /><path d="M15 10.5V13a3 3 0 0 1-4.6 2.5" /><path d="M5.5 11a6.5 6.5 0 0 0 10 5.5" /><path d="M12 17.5V21" /><path d="m4 4 16 16" /></svg>
);
export const PhoneOffIcon = (p: IconProps) => (
  <svg {...base(p)}><path d="M6.5 3.5h2.2l1.4 3.6-1.8 1.3a11 11 0 0 0 5.3 5.3l1.3-1.8 3.6 1.4v2.2a2 2 0 0 1-2.2 2 15.5 15.5 0 0 1-13.9-13.9 2 2 0 0 1 2-2.1z" /><path d="m3 3 18 18" /></svg>
);
export const TrashIcon = (p: IconProps) => (
  <svg {...base(p)}><path d="M4 7h16" /><path d="M9 7V4.8h6V7" /><path d="M6.5 7l.8 12.2h9.4L17.5 7" /></svg>
);
export const QrIcon = (p: IconProps) => (
  <svg {...base(p)}><rect x="3.5" y="3.5" width="6" height="6" rx="1.4" /><rect x="14.5" y="3.5" width="6" height="6" rx="1.4" /><rect x="3.5" y="14.5" width="6" height="6" rx="1.4" /><path d="M14.5 14.5h3v3h-3zM20.5 17.5v3h-3" /></svg>
);
export const WhaleIcon = (p: IconProps) => (
  <svg {...base(p)} stroke="none" fill="currentColor"><path d="M3 13.5c2.2 0 3.2-1.6 4.4-3.4C9 7.6 11.2 5 14.6 5c3.4 0 6.4 2.6 6.4 6.2 0 3.9-3.2 7-7.2 7H3z" opacity="0.9" /><circle cx="16.6" cy="10.2" r="1" fill="#0a1020" /><path d="M3 13.5c0 2 1.4 3.4 3.4 4.2" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" fill="none" /></svg>
);
