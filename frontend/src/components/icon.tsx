import type { ReactNode, SVGProps } from "react";

export type IconName =
  | "home"
  | "folder"
  | "template"
  | "compass"
  | "settings"
  | "search"
  | "plus"
  | "more"
  | "close"
  | "menu"
  | "chevron-down"
  | "chevron-left"
  | "chevron-right"
  | "grid"
  | "list"
  | "clock"
  | "trash"
  | "pencil"
  | "logout"
  | "user"
  | "eye"
  | "eye-off"
  | "mail"
  | "lock"
  | "google"
  | "check"
  | "alert"
  | "copy"
  | "share"
  | "download"
  | "arrow-left"
  | "arrow-right"
  | "external"
  | "spark"
  | "panel"
  | "send"
  | "cursor"
  | "hand"
  | "box"
  | "link"
  | "type"
  | "note"
  | "group"
  | "comment"
  | "undo"
  | "redo"
  | "zoom-in"
  | "zoom-out"
  | "fit"
  | "database"
  | "server"
  | "shield"
  | "cloud"
  | "globe"
  | "layout"
  | "plug"
  | "layers"
  | "book"
  | "key"
  | "relation"
  | "sliders"
  | "maximize"
  | "minimize"
  | "rotate-ccw"
  | "minus"
  | "source"
  | "design";

const dot = (cx: number, cy: number, r = 0.85) => (
  <circle key={`${cx}-${cy}`} cx={cx} cy={cy} r={r} fill="currentColor" stroke="none" />
);

const ICONS: Record<IconName, ReactNode> = {
  home: <path d="M3.5 9.5 10 4l6.5 5.5M5.2 8.6V16h3.3v-4h3v4h3.3V8.6" />,
  folder: (
    <path d="M3 6.5A1.5 1.5 0 0 1 4.5 5h3.1l1.7 2h6.2A1.5 1.5 0 0 1 17 8.5v6a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 3 14.5z" />
  ),
  template: (
    <>
      <rect x="3" y="4" width="14" height="12" rx="1.5" />
      <path d="M3 8h14M8 8v8" />
    </>
  ),
  compass: (
    <>
      <circle cx="10" cy="10" r="6.5" />
      <path d="m12.9 7.1-1.6 4.2-4.2 1.6 1.6-4.2z" />
    </>
  ),
  settings: (
    <>
      <path d="M3.5 6h13M3.5 14h13" />
      <circle cx="7" cy="6" r="1.8" fill="var(--surface, #0b0b0b)" />
      <circle cx="13" cy="14" r="1.8" fill="var(--surface, #0b0b0b)" />
    </>
  ),
  search: (
    <>
      <circle cx="9" cy="9" r="5" />
      <path d="m13 13 4 4" />
    </>
  ),
  plus: <path d="M10 4.5v11M4.5 10h11" />,
  more: (
    <>
      {dot(4.5, 10, 1.1)}
      {dot(10, 10, 1.1)}
      {dot(15.5, 10, 1.1)}
    </>
  ),
  close: <path d="m5 5 10 10M15 5 5 15" />,
  menu: <path d="M3.5 6h13M3.5 10h13M3.5 14h13" />,
  "chevron-down": <path d="m5.5 8 4.5 4.5L14.5 8" />,
  "chevron-left": <path d="M12 5 7.5 9.5 12 14" />,
  "chevron-right": <path d="m8 5 4.5 4.5L8 14" />,
  grid: (
    <>
      <rect x="3.5" y="3.5" width="5.5" height="5.5" rx="0.8" />
      <rect x="11" y="3.5" width="5.5" height="5.5" rx="0.8" />
      <rect x="3.5" y="11" width="5.5" height="5.5" rx="0.8" />
      <rect x="11" y="11" width="5.5" height="5.5" rx="0.8" />
    </>
  ),
  list: (
    <>
      <path d="M7.5 5.5h9M7.5 10h9M7.5 14.5h9" />
      {dot(4, 5.5, 0.9)}
      {dot(4, 10, 0.9)}
      {dot(4, 14.5, 0.9)}
    </>
  ),
  clock: (
    <>
      <circle cx="10" cy="10" r="6.5" />
      <path d="M10 6.2V10l2.6 1.7" />
    </>
  ),
  trash: (
    <>
      <path d="M4 6h12M8 6V4.2h4V6M6 6l.7 9.8h6.6L14 6M8.5 9v4M11.5 9v4" />
    </>
  ),
  pencil: (
    <>
      <path d="m4 16 .8-3.7L13.4 3.7l2.9 2.9-8.6 8.6zM11.7 5.4l2.9 2.9" />
    </>
  ),
  logout: <path d="M8 4H4.5v12H8M12.5 6.5 16 10l-3.5 3.5M16 10H8" />,
  user: (
    <>
      <circle cx="10" cy="7" r="3" />
      <path d="M4.5 16.5c.7-3 2.7-4.5 5.5-4.5s4.8 1.5 5.5 4.5" />
    </>
  ),
  eye: (
    <>
      <path d="M2.5 10S5.2 5 10 5s7.5 5 7.5 5-2.7 5-7.5 5-7.5-5-7.5-5Z" />
      <circle cx="10" cy="10" r="2.3" />
    </>
  ),
  "eye-off": (
    <>
      <path d="M4.2 6.2C3 7.5 2.5 10 2.5 10s2.7 5 7.5 5c1.3 0 2.4-.3 3.4-.8M8 5.2c.6-.1 1.3-.2 2-.2 4.8 0 7.5 5 7.5 5s-.7 1.3-2 2.6M4 4l12 12M8.4 8.4a2.3 2.3 0 0 0 3.2 3.2" />
    </>
  ),
  mail: (
    <>
      <rect x="3" y="5" width="14" height="10" rx="1.5" />
      <path d="m3.5 6 6.5 5 6.5-5" />
    </>
  ),
  lock: (
    <>
      <rect x="4.5" y="9" width="11" height="7.5" rx="1" />
      <path d="M7 9V6.5a3 3 0 0 1 6 0V9" />
    </>
  ),
  google: <path d="M16 10.1a6 6 0 1 1-1.8-4.3M16 10.1h-6" />,
  check: <path d="m4.5 10.3 3.4 3.4 7.6-8" />,
  alert: (
    <>
      <path d="M10 3.8 17 16H3z" />
      <path d="M10 8v3.4M10 13.7v.2" />
    </>
  ),
  copy: (
    <>
      <rect x="7" y="7" width="9" height="9" rx="1.5" />
      <path d="M13 7V5.5A1.5 1.5 0 0 0 11.5 4h-6A1.5 1.5 0 0 0 4 5.5v6A1.5 1.5 0 0 0 5.5 13H7" />
    </>
  ),
  share: (
    <>
      <circle cx="15" cy="5" r="2" />
      <circle cx="5" cy="10" r="2" />
      <circle cx="15" cy="15" r="2" />
      <path d="m6.8 9 6.4-3M6.8 11l6.4 3" />
    </>
  ),
  download: <path d="M10 3.5v9M6.2 9l3.8 3.8L13.8 9M4 16.5h12" />,
  "arrow-left": <path d="M16 10H4M9 5 4 10l5 5" />,
  "arrow-right": <path d="M4 10h12M11 5l5 5-5 5" />,
  external: <path d="M8 4H4.5v11.5H16V12M11 4h5v5M16 4l-7 7" />,
  spark: (
    <>
      <path d="M10 2.8c.5 4 2.2 5.7 6.2 6.2-4 .5-5.7 2.2-6.2 6.2-.5-4-2.2-5.7-6.2-6.2 4-.5 5.7-2.2 6.2-6.2Z" />
      <path d="M15.8 14.5c.2 1.3.7 1.8 2 2-1.3.2-1.8.7-2 2-.2-1.3-.7-1.8-2-2 1.3-.2 1.8-.7 2-2Z" />
    </>
  ),
  panel: (
    <>
      <rect x="3" y="4" width="14" height="12" rx="1.5" />
      <path d="M12.5 4v12" />
    </>
  ),
  send: (
    <>
      <path d="M3.5 10 16.5 4l-4 12-2.7-4.7z" />
      <path d="M9.8 11.3 16.5 4" />
    </>
  ),
  cursor: <path d="M5 3.5 15.5 10l-4.6 1.2-2 4.6z" />,
  hand: (
    <path d="M6.5 10V5.8a1.2 1.2 0 0 1 2.4 0V9M8.9 9V4.8a1.2 1.2 0 0 1 2.4 0V9M11.3 9V5.8a1.2 1.2 0 0 1 2.4 0v5.4c0 3-1.8 5-4.8 5-2.3 0-3.6-1.2-4.8-3.6L3.7 11a1.2 1.2 0 0 1 2-1.3L6.5 11" />
  ),
  box: (
    <>
      <rect x="3.5" y="3.5" width="13" height="13" rx="1.5" />
      <path d="M10 7v6M7 10h6" />
    </>
  ),
  link: <path d="M8.2 11.8l3.6-3.6M7.1 8.5 5.8 9.8a3 3 0 0 0 4.2 4.2l1.3-1.3M12.9 11.5l1.3-1.3a3 3 0 0 0-4.2-4.2L8.7 7.3" />,
  type: <path d="M4.5 5h11M10 5v11M7.5 16h5" />,
  note: <path d="M5 3.5h10v13H5zM8 7h4M8 10h4M8 13h2" />,
  group: (
    <>
      <path d="M3 7V4.5h3M14 4.5h3V7M17 13v3h-3M6 16H3v-3" />
      <rect x="7" y="8" width="6" height="4.5" rx="0.7" />
    </>
  ),
  comment: <path d="M3.5 4.5h13v8.5h-6l-4 3v-3h-3zM7 8h6M7 10.4h3.5" />,
  undo: <path d="M7 5 3.5 8.5 7 12M4 8.5h7a4.5 4.5 0 0 1 0 9H8" />,
  redo: <path d="m13 5 3.5 3.5L13 12M16 8.5h-7a4.5 4.5 0 0 0 0 9h3" />,
  "zoom-in": (
    <>
      <circle cx="9" cy="9" r="5" />
      <path d="M9 6.8v4.4M6.8 9h4.4M13 13l4 4" />
    </>
  ),
  "zoom-out": (
    <>
      <circle cx="9" cy="9" r="5" />
      <path d="M6.8 9h4.4M13 13l4 4" />
    </>
  ),
  fit: (
    <>
      <path d="M4 7.5V4h3.5M12.5 4H16v3.5M16 12.5V16h-3.5M7.5 16H4v-3.5" />
      <rect x="7.5" y="7.5" width="5" height="5" rx="0.7" />
    </>
  ),
  database: (
    <>
      <ellipse cx="10" cy="5" rx="6" ry="2.3" />
      <path d="M4 5v10c0 1.3 2.7 2.3 6 2.3s6-1 6-2.3V5M4 10c0 1.3 2.7 2.3 6 2.3s6-1 6-2.3" />
    </>
  ),
  server: (
    <>
      <rect x="3.5" y="4" width="13" height="5" rx="1" />
      <rect x="3.5" y="11" width="13" height="5" rx="1" />
      {dot(6.2, 6.5, 0.7)}
      {dot(6.2, 13.5, 0.7)}
    </>
  ),
  shield: (
    <>
      <path d="M10 3 16 5.5v4.8c0 3.4-2.3 5.5-6 6.7-3.7-1.2-6-3.3-6-6.7V5.5z" />
      <path d="m7.3 10 2 2 3.5-4" />
    </>
  ),
  cloud: (
    <path d="M6 15.5h8.2a3 3 0 0 0 .4-6 4.3 4.3 0 0 0-8.2 1.2A2.5 2.5 0 0 0 6 15.5Z" />
  ),
  globe: (
    <>
      <circle cx="10" cy="10" r="6.5" />
      <path d="M3.5 10h13M10 3.5c2 2 3 4.1 3 6.5s-1 4.5-3 6.5c-2-2-3-4.1-3-6.5s1-4.5 3-6.5Z" />
    </>
  ),
  layout: (
    <>
      <rect x="3.5" y="4" width="13" height="12" rx="1.5" />
      <path d="M3.5 8h13M9 8v8" />
    </>
  ),
  plug: <path d="M7 3.5v4M13 3.5v4M5 7.5h10v2a5 5 0 0 1-10 0zM10 14.5v2.5" />,
  layers: (
    <>
      <path d="m10 3.5 6.5 3.5L10 10.5 3.5 7z" />
      <path d="M3.5 10.5 10 14l6.5-3.5M3.5 13.8 10 17.3l6.5-3.5" />
    </>
  ),
  book: (
    <path d="M4 4.5h5a2 2 0 0 1 1 1.8v9.2a1.5 1.5 0 0 0-1.5-1.5H4zM16 4.5h-5a2 2 0 0 0-1 1.8v9.2a1.5 1.5 0 0 1 1.5-1.5H16z" />
  ),
  key: (
    <>
      <circle cx="6.6" cy="13.4" r="2.7" />
      <path d="m8.6 11.4 7.2-7.2M13.2 6.8l2.2 2.2M11 9l1.6 1.6" />
    </>
  ),
  relation: (
    <>
      <circle cx="4.8" cy="10" r="1.7" />
      <circle cx="15.2" cy="5.2" r="1.7" />
      <circle cx="15.2" cy="14.8" r="1.7" />
      <path d="M6.5 10h1.9c2.4 0 1.8-4.8 5-4.8M8.4 10c2.4 0 1.8 4.8 5 4.8" />
    </>
  ),
  sliders: (
    <>
      <path d="M3.8 5.5h12.4M3.8 10h12.4M3.8 14.5h12.4M7.4 3.8v3.4M13 8.3v3.4M9 12.8v3.4" />
    </>
  ),
  maximize: (
    <path d="M11.5 4H16v4.5M16 4l-5 5M8.5 16H4v-4.5M4 16l5-5" />
  ),
  minimize: (
    <path d="M16 9.5h-4.5V5M11.5 9.5l4.5-4.5M4 10.5h4.5V15M8.5 10.5 4 15" />
  ),
  "rotate-ccw": (
    <>
      <path d="M4.2 8.2A6.4 6.4 0 1 1 4 12" />
      <path d="M4.2 4.6v3.9h3.9" />
    </>
  ),
  minus: <path d="M4.5 10h11" />,
  source: (
    <>
      <circle cx="6" cy="5" r="1.7" />
      <circle cx="6" cy="15" r="1.7" />
      <circle cx="14" cy="7.5" r="1.7" />
      <path d="M6 6.7v6.6M14 9.2c0 2.6-2.6 3.4-5.6 3.9" />
    </>
  ),
  design: (
    <>
      <path d="M10 3.2c3.4 1.1 5.7 3.8 6.4 7.4-2.3-.7-4.4-.5-6.4.6-2-1.1-4.1-1.3-6.4-.6.7-3.6 3-6.3 6.4-7.4Z" />
      <circle cx="10" cy="9.6" r="1.5" />
      <path d="M10 11.2v3.6M8.3 16.8h3.4" />
    </>
  ),
};

export function Icon({
  name,
  size = 18,
  ...props
}: { name: IconName; size?: number } & Omit<SVGProps<SVGSVGElement>, "name">) {
  return (
    <svg
      viewBox="0 0 20 20"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      {...props}
    >
      {ICONS[name]}
    </svg>
  );
}
