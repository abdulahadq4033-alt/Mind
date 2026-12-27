import type { SVGProps } from "react";

type IconProps = SVGProps<SVGSVGElement>;

const base = {
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.5,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
  "aria-hidden": true,
  focusable: false,
};

export function ArrowUpRight(props: IconProps) {
  return (
    <svg viewBox="0 0 20 20" width="16" height="16" {...base} {...props}>
      <path d="M5.5 14.5 14.5 5.5M6.5 5.5h8v8" />
    </svg>
  );
}

export function ArrowDown(props: IconProps) {
  return (
    <svg viewBox="0 0 20 20" width="16" height="16" {...base} {...props}>
      <path d="M10 4.5v11M5.5 11l4.5 4.5 4.5-4.5" />
    </svg>
  );
}

export function ArrowRight(props: IconProps) {
  return (
    <svg viewBox="0 0 20 20" width="16" height="16" {...base} {...props}>
      <path d="M4 10h12M11 5l5 5-5 5" />
    </svg>
  );
}

export function ArrowLeft(props: IconProps) {
  return (
    <svg viewBox="0 0 20 20" width="16" height="16" {...base} {...props}>
      <path d="M16 10H4M9 5 4 10l5 5" />
    </svg>
  );
}

export function CloseIcon(props: IconProps) {
  return (
    <svg viewBox="0 0 20 20" width="16" height="16" {...base} {...props}>
      <path d="m5 5 10 10M15 5 5 15" />
    </svg>
  );
}

export function CheckIcon(props: IconProps) {
  return (
    <svg viewBox="0 0 20 20" width="16" height="16" {...base} {...props}>
      <path d="m4.5 10 3.5 3.5 7.5-8" />
    </svg>
  );
}

export function LockIcon(props: IconProps) {
  return (
    <svg viewBox="0 0 20 20" width="14" height="14" {...base} {...props}>
      <rect x="4.5" y="8.5" width="11" height="8" rx="1" />
      <path d="M7 8.5V6a3 3 0 0 1 6 0v2.5" />
    </svg>
  );
}

export function ResetIcon(props: IconProps) {
  return (
    <svg viewBox="0 0 20 20" width="14" height="14" {...base} {...props}>
      <path d="M4 7.5a6.5 6.5 0 1 1 .5 5M4 3.5v4h4" />
    </svg>
  );
}
