"use client";

import { motion, useReducedMotion } from "motion/react";
import type { CSSProperties, ReactNode } from "react";

export const EASE_OUT = [0.16, 1, 0.3, 1] as const;

export function cx(...parts: Array<string | false | null | undefined>) {
  return parts.filter(Boolean).join(" ");
}

export function PixelMark({ className = "" }: { className?: string }) {
  const cells = [1, 1, 1, 1, 1, 1, 1, 1, 1];
  return (
    <span className={cx("pixel-mark", className)} aria-hidden="true">
      {cells.map((_, index) => (
        <span key={index} className={index === 1 || index === 7 ? "is-empty" : ""} />
      ))}
    </span>
  );
}

export function Chapter({
  index,
  label,
  note,
}: {
  index: string;
  label: string;
  note: string;
}) {
  return (
    <div className="chapter">
      <span className="chapter-index">{index}</span>
      <span className="chapter-tick" aria-hidden="true" />
      <span className="chapter-label">{label}</span>
      <span className="chapter-note">{note}</span>
    </div>
  );
}

export function Reveal({
  children,
  className,
  delay = 0,
  y = 22,
  amount = 0.25,
  once = true,
}: {
  children: ReactNode;
  className?: string;
  delay?: number;
  y?: number;
  amount?: number;
  once?: boolean;
}) {
  const reduce = useReducedMotion();
  return (
    <motion.div
      className={className}
      initial={reduce ? false : { opacity: 0, y }}
      whileInView={reduce ? undefined : { opacity: 1, y: 0 }}
      viewport={{ once, amount, margin: "0px 0px -8% 0px" }}
      transition={{ duration: 0.8, delay, ease: EASE_OUT }}
    >
      {children}
    </motion.div>
  );
}

export type HeadingLine = {
  text: string;
  muted?: boolean;
};

export function AnimatedHeading({
  lines,
  className = "",
  id,
}: {
  lines: HeadingLine[];
  className?: string;
  id?: string;
}) {
  const reduce = useReducedMotion();
  return (
    <motion.h2
      id={id}
      className={cx("section-title", className)}
      initial={reduce ? false : "hidden"}
      whileInView={reduce ? undefined : "visible"}
      viewport={{ once: true, amount: 0.35, margin: "0px 0px -6% 0px" }}
    >
      {lines.map((line, index) => (
        <span
          key={`${line.text}-${index}`}
          className={cx("title-line", line.muted && "is-muted")}
        >
          <motion.span
            className="title-line-inner"
            variants={{
              hidden: { y: "112%" },
              visible: { y: "0%" },
            }}
            transition={{ duration: 1, delay: index * 0.08, ease: EASE_OUT }}
          >
            {line.text}
          </motion.span>
        </span>
      ))}
    </motion.h2>
  );
}

export function PixelReveal({
  cols = 12,
  rows = 7,
  className = "",
}: {
  cols?: number;
  rows?: number;
  className?: string;
}) {
  const reduce = useReducedMotion();
  if (reduce) return null;

  return (
    <div
      className={cx("pixel-reveal", className)}
      aria-hidden="true"
      style={{ "--pixel-cols": cols, "--pixel-rows": rows } as CSSProperties}
    >
      {Array.from({ length: cols * rows }).map((_, index) => {
        const col = index % cols;
        const row = Math.floor(index / cols);
        return (
          <motion.span
            key={index}
            className="pixel-reveal-tile"
            initial={{ scale: 1, opacity: 1 }}
            animate={{ scale: 0, opacity: 0 }}
            transition={{
              duration: 0.34,
              delay: col * 0.014 + row * 0.007,
              ease: [0.7, 0, 0.2, 1],
            }}
          />
        );
      })}
    </div>
  );
}
