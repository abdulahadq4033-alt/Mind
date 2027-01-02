"use client";

import { useEffect, useRef, useState } from "react";
import { AnimatedHeading, Chapter, cx, Reveal } from "@/components/ui";

const PROBLEMS = [
  {
    title: "Fragmented planning",
    body: "Decisions live in docs, chats, tickets, and someone's head. The system exists in pieces that never meet.",
    short: "Four tools. No shared model.",
  },
  {
    title: "Incomplete architecture",
    body: "The diagram shows the happy path. Auth, failure, limits, and scale arrive after the code is already set.",
    short: "The happy path is not a system.",
  },
  {
    title: "Context without structure",
    body: "A folder of notes is not a specification. An agent cannot build from intent it cannot trace.",
    short: "Notes are not a specification.",
  },
  {
    title: "Agents without a map",
    body: "Coding agents write code fast. They still need the system, the boundaries, and the reason behind each choice.",
    short: "An agent cannot see what you never drew.",
  },
];

const COLS = 15;
const ROWS = 9;

type Cell = {
  col: number;
  row: number;
  tone: "filled" | "bridge" | "ghost" | "empty";
};

function buildCells(active: number): Cell[] {
  const cells: Cell[] = [];

  for (let row = 0; row < ROWS; row += 1) {
    for (let col = 0; col < COLS; col += 1) {
      const inIdea =
        col >= 1 &&
        col <= 3 &&
        row >= 3 &&
        row <= 5 &&
        !((col === 1 && row === 3) || (col === 3 && row === 5));

      let inSystem =
        col >= 11 &&
        col <= 13 &&
        row >= 2 &&
        row <= 6 &&
        !((col === 11 && row === 2) || (col === 13 && row === 6)) &&
        !(col === 12 && row === 4);

      if (active === 1) {
        inSystem = inSystem && !(col === 12 && (row === 3 || row === 5));
      }

      let inBridge = false;
      if (col >= 5 && col <= 9 && row >= 3 && row <= 5) {
        if (active === 0) {
          inBridge = col !== 6 && col !== 8 && row !== 5;
        } else if (active === 1) {
          inBridge = row === 3 && col <= 8;
        } else if (active === 2) {
          inBridge = row === 4 && (col === 5 || col === 8);
        } else if (active === 3) {
          inBridge = col === 5 && row === 4;
        }
      }

      let ghost = false;
      if (active === 0 && [6, 8].includes(col) && (row === 3 || row === 4)) {
        ghost = true;
      }
      if (active === 1 && col === 12 && (row === 3 || row === 5)) {
        ghost = true;
      }
      if (active === 2 && col >= 6 && col <= 7 && row === 4) {
        ghost = true;
      }
      if (active === 3 && col === 7 && row === 4) {
        ghost = true;
      }
      if (active === 3 && col === 6 && row === 4) {
        ghost = true;
      }

      const tone: Cell["tone"] = inIdea || inSystem
        ? "filled"
        : inBridge
          ? "bridge"
          : ghost
            ? "ghost"
            : "empty";

      cells.push({ col, row, tone });
    }
  }

  return cells;
}

function FractureField({ active }: { active: number }) {
  const cells = buildCells(active);
  const problem = PROBLEMS[active];

  return (
    <div className="fracture-shell">
      <div className="fracture-bar">
        <span>FIG. 01 / THE MISSING MIDDLE</span>
        <span>GAP 0{active + 1} / 04</span>
      </div>

      <div className="fracture-stage">
        <div className="fracture-label-row" aria-hidden="true">
          <span>A / INTENT</span>
          <span>B / IMPLEMENTATION</span>
        </div>

        <div
          className="fracture-grid"
          role="img"
          aria-label={`Diagram of an idea on the left separated from implementation on the right. Current gap: ${problem.title}. ${problem.short}`}
        >
          {cells.map((cell) => (
            <span
              key={`${cell.col}-${cell.row}`}
              className={`fx-cell is-${cell.tone}`}
            />
          ))}
        </div>

        <div className="fracture-legend" aria-hidden="true">
          <span>
            <i className="legend-cell is-filled" />
            COMMITTED
          </span>
          <span>
            <i className="legend-cell is-ghost" />
            MISSING
          </span>
          <span className="fracture-legend-right">SCAN / ACTIVE</span>
        </div>
      </div>

      <div className="fracture-foot">
        <span className="fracture-quote">&ldquo;{problem.short}&rdquo;</span>
        <span className="fracture-count">0{active + 1} — 04</span>
      </div>
    </div>
  );
}

export function ProblemSection() {
  const [active, setActive] = useState(0);
  const rowRefs = useRef<Array<HTMLElement | null>>([]);

  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            const index = Number((entry.target as HTMLElement).dataset.index);
            if (!Number.isNaN(index)) setActive(index);
          }
        });
      },
      { rootMargin: "-46% 0px -46% 0px", threshold: 0 },
    );

    rowRefs.current.forEach((row) => {
      if (row) observer.observe(row);
    });

    return () => observer.disconnect();
  }, []);

  return (
    <section id="problem" className="section problem-section" aria-labelledby="problem-title">
      <div className="section-pad">
        <Chapter index="01" label="The gap" note="FIG. 01 — FRACTURE" />

        <div className="section-head">
          <AnimatedHeading
            id="problem-title"
            lines={[{ text: "An idea is not" }, { text: "an architecture.", muted: true }]}
          />
          <Reveal className="section-lede" delay={0.12}>
            <p>
              The idea is clear in your head. The path from intent to implementation
              is where most systems lose their shape.
            </p>
          </Reveal>
        </div>

        <div className="problem-grid">
          <div className="problem-visual-col">
            <div className="problem-sticky">
              <FractureField active={active} />
              <p className="problem-note">
                Four places a system loses its shape. One missing layer between
                thought and code.
              </p>
            </div>
          </div>

          <div className="problem-rows">
            {PROBLEMS.map((problem, index) => (
              <article
                key={problem.title}
                ref={(element) => {
                  rowRefs.current[index] = element;
                }}
                data-index={index}
                className={cx("problem-row", active === index && "is-active")}
              >
                <div className="problem-row-top">
                  <span className="problem-num">0{index + 1}</span>
                  <span className="problem-state">
                    {active === index ? "OPEN GAP" : "—"}
                  </span>
                </div>
                <div className="problem-row-copy">
                  <h3>{problem.title}</h3>
                  <p>{problem.body}</p>
                </div>
              </article>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
