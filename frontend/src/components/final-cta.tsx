"use client";

import { useRef, useState } from "react";
import { useInView, useReducedMotion } from "motion/react";
import type { CSSProperties } from "react";
import { ArrowDown, ArrowUpRight } from "@/components/icons";
import { AnimatedHeading, Chapter, cx, Reveal } from "@/components/ui";

const COLS = 24;
const ROWS = 8;

type PixelCell = {
  col: number;
  row: number;
  tone: "bright" | "mid" | "empty";
};

const CELLS: PixelCell[] = Array.from({ length: COLS * ROWS }).map((_, index) => {
  const col = index % COLS;
  const row = Math.floor(index / COLS);
  const step = Math.floor(col / 4);
  const base = ROWS - 1 - step;
  const tone: PixelCell["tone"] =
    row === base ? "bright" : row === base - 1 ? "mid" : "empty";
  return { col, row, tone };
});

function PixelStaircase() {
  const ref = useRef<HTMLDivElement>(null);
  const inView = useInView(ref, { once: true, amount: 0.35 });
  const reduce = useReducedMotion();
  const [hovered, setHovered] = useState<number | null>(null);

  const hoverCell = hovered === null ? null : CELLS[hovered];

  return (
    <div
      ref={ref}
      className={cx("pixel-stair", (inView || reduce) && "is-visible")}
      aria-hidden="true"
      onPointerLeave={() => setHovered(null)}
    >
      {CELLS.map((cell, index) => {
        const near =
          hoverCell !== null &&
          Math.abs(hoverCell.col - cell.col) <= 1 &&
          Math.abs(hoverCell.row - cell.row) <= 1;
        return (
          <span
            key={index}
            className={cx(
              "pixel-cell",
              `is-${cell.tone}`,
              hovered === index && "is-hover",
              near && hovered !== index && "is-near",
            )}
            style={
              {
                "--pixel-col": cell.col,
                "--pixel-row": cell.row,
              } as CSSProperties
            }
            onPointerEnter={() => setHovered(index)}
          />
        );
      })}
    </div>
  );
}

export function FinalCta({ onGetStarted }: { onGetStarted: () => void }) {
  return (
    <section id="start" className="section final-section" aria-labelledby="final-title">
      <div className="section-pad">
        <Chapter index="06" label="Begin" note="FIG. 06 — FROM INTENT TO SYSTEM" />

        <div className="final-head">
          <AnimatedHeading
            id="final-title"
            className="final-title"
            lines={[
              { text: "Build with a plan." },
              { text: "Not assumptions.", muted: true },
            ]}
          />
        </div>

        <div className="final-support">
          <Reveal delay={0.1}>
            <p>
              Bring the system you have been carrying in your head. Mind gives it
              a shape you can review, share, and build.
            </p>
          </Reveal>
          <Reveal className="final-actions" delay={0.18}>
            <button
              type="button"
              className="button button-light button-large"
              onClick={onGetStarted}
            >
              Request access
              <ArrowUpRight />
            </button>
            <a className="button button-ghost" href="#workspace">
              Explore the workspace
              <ArrowDown />
            </a>
          </Reveal>
        </div>

        <PixelStaircase />

        <Reveal className="final-meta" delay={0.1}>
          <span>PRIVATE PREVIEW</span>
          <span>THINK IN SYSTEMS. BUILD WITH CLARITY.</span>
          <span>v0.1 / 2026</span>
        </Reveal>
      </div>
    </section>
  );
}
