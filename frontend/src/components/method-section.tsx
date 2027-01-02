"use client";

import { useRef, useState } from "react";
import {
  AnimatePresence,
  motion,
  useMotionValueEvent,
  useReducedMotion,
  useScroll,
} from "motion/react";
import { ArrowRight } from "@/components/icons";
import { BlueprintDiagram } from "@/components/blueprint-diagram";
import {
  AnimatedHeading,
  Chapter,
  cx,
  EASE_OUT,
  PixelReveal,
  Reveal,
} from "@/components/ui";

const STAGES = [
  {
    id: "idea",
    tab: "Idea",
    name: "IDEA",
    title: "Start with intent.",
    copy: "Describe what you want to build, who it serves, and the constraints that matter. Mind turns loose thinking into a working brief.",
    tags: ["BRIEF", "ACTORS", "CONSTRAINTS"],
  },
  {
    id: "architecture",
    tab: "Architecture",
    name: "ARCHITECTURE",
    title: "Give it structure.",
    copy: "Shape the pieces and the paths between them. Services, data, trust boundaries, and external dependencies take their place on one canvas.",
    tags: ["COMPONENTS", "BOUNDARIES", "FLOWS"],
  },
  {
    id: "blueprint",
    tab: "Blueprint",
    name: "BLUEPRINT",
    title: "Make every decision explicit.",
    copy: "Schemas, contracts, policies, and infrastructure become linked artifacts. Each choice has an owner and a reason.",
    tags: ["SCHEMA", "API", "AUTH", "INFRA"],
  },
  {
    id: "implementation",
    tab: "Implementation",
    name: "IMPLEMENTATION",
    title: "Send context, not guesswork.",
    copy: "Package the plan into tasks an agent can execute. Scope, constraints, and acceptance checks arrive together.",
    tags: ["TASKS", "CONTEXT", "HANDOFF"],
  },
];

const HEADER_HEIGHT = 68;

const IDEA_CELLS = Array.from({ length: 48 }).map((_, index) => {
  const col = index % 8;
  const row = Math.floor(index / 8);
  const bright =
    (col >= 2 && col <= 4 && row >= 2 && row <= 3) ||
    (col === 3 && row === 1) ||
    (col === 5 && row === 3) ||
    (col === 2 && row === 4);
  const dim =
    (col === 1 && row === 2) ||
    (col === 1 && row === 3) ||
    (col === 5 && row === 2) ||
    (col === 3 && row === 4) ||
    (col === 6 && row === 4) ||
    (col === 4 && row === 1) ||
    (col === 2 && row === 5);
  return bright ? "bright" : dim ? "dim" : "empty";
});

const CONTEXT_FILES = [
  { name: "architecture.json", meta: "system graph + boundaries" },
  { name: "schema.prisma", meta: "users · listings · bookings" },
  { name: "api.openapi.yaml", meta: "12 routes · 3 scopes" },
  { name: "tasks/T-04.md", meta: "availability endpoint" },
];

function IdeaBoard() {
  return (
    <div className="board-pad idea-board">
      <div className="brief-sheet">
        <div className="brief-sheet-head">
          <span>BRIEF / 001</span>
          <span>RAW INTENT</span>
        </div>
        <p className="brief-quote">
          &ldquo;A place for local makers to list, book, and get paid. Start with
          three cities.&rdquo;
        </p>
        <div className="brief-tags">
          <span>Marketplace</span>
          <span>Bookings</span>
          <span>Payments</span>
        </div>
        <div className="brief-foot">
          <span>OWNER / PRODUCT</span>
          <span>DRAFT 0.1</span>
        </div>
      </div>

      <div className="idea-seed" aria-hidden="true">
        <div className="idea-seed-grid">
          {IDEA_CELLS.map((tone, index) => (
            <span key={index} className={`is-${tone}`} />
          ))}
        </div>
        <div className="idea-seed-caption">
          <span>FIG. A</span>
          <span>ONE IDEA, MADE VISIBLE</span>
        </div>
      </div>
    </div>
  );
}

function ArchitectureBoard() {
  return (
    <div className="board-pad architecture-board">
      <div className="board-overlay-label">
        <span>ARCHITECTURE / v0.1</span>
        <span>6 COMPONENTS · 6 LINKS</span>
      </div>
      <BlueprintDiagram label="Architecture board: web app, edge, API, auth, core, and Postgres connected on a grid." />
      <div className="board-legend">
        <span>
          <i className="legend-cell is-filled" /> COMPONENT
        </span>
        <span>
          <i className="legend-line" /> DEPENDENCY
        </span>
        <span className="board-legend-right">GRID 12 × 8</span>
      </div>
    </div>
  );
}

function BlueprintBoard() {
  return (
    <div className="board-pad blueprint-board">
      <div className="bp-pane">
        <div className="bp-pane-head">
          <span>SCHEMA / BOOKING</span>
          <span>PRISMA</span>
        </div>
        <div className="bp-row">
          <span className="bp-key">PK</span>
          <span className="bp-name">id</span>
          <span className="bp-type">uuid</span>
        </div>
        <div className="bp-row">
          <span className="bp-key">FK</span>
          <span className="bp-name">listing_id</span>
          <span className="bp-type">uuid</span>
        </div>
        <div className="bp-row">
          <span className="bp-key">FK</span>
          <span className="bp-name">customer_id</span>
          <span className="bp-type">uuid</span>
        </div>
        <div className="bp-row">
          <span className="bp-key">·</span>
          <span className="bp-name">status</span>
          <span className="bp-type">held | paid</span>
        </div>
        <div className="bp-row">
          <span className="bp-key">·</span>
          <span className="bp-name">starts_at</span>
          <span className="bp-type">timestamptz</span>
        </div>
      </div>

      <div className="bp-pane">
        <div className="bp-pane-head">
          <span>CONTRACT / API</span>
          <span>OPENAPI</span>
        </div>
        <div className="bp-route">
          <span className="bp-verb">POST</span>
          <span>/v1/bookings</span>
          <span className="bp-status">201</span>
        </div>
        <div className="bp-route">
          <span className="bp-verb bp-verb-muted">GET</span>
          <span>/v1/bookings/:id</span>
          <span className="bp-status">200</span>
        </div>
        <div className="bp-route">
          <span className="bp-verb">POST</span>
          <span>/v1/payments</span>
          <span className="bp-status">201</span>
        </div>
        <div className="bp-route">
          <span className="bp-verb bp-verb-muted">DEL</span>
          <span>/v1/holds/:id</span>
          <span className="bp-status">204</span>
        </div>
        <p className="bp-note">
          One booking contract. One owner. One reason for every field.
        </p>
      </div>

      <div className="bp-pane">
        <div className="bp-pane-head">
          <span>POLICY / RULES</span>
          <span>DECISIONS</span>
        </div>
        <div className="bp-row">
          <span className="bp-key">D1</span>
          <span className="bp-name">Hold window</span>
          <span className="bp-type">10 min</span>
        </div>
        <div className="bp-row">
          <span className="bp-key">D2</span>
          <span className="bp-name">One active hold</span>
          <span className="bp-type">per listing</span>
        </div>
        <div className="bp-row">
          <span className="bp-key">D3</span>
          <span className="bp-name">Capture on confirm</span>
          <span className="bp-type">payment</span>
        </div>
        <div className="bp-row">
          <span className="bp-key">D4</span>
          <span className="bp-name">Maker role required</span>
          <span className="bp-type">auth</span>
        </div>
        <p className="bp-note">Every rule has an owner and a test.</p>
      </div>

      <div className="bp-pane">
        <div className="bp-pane-head">
          <span>RUNTIME / DEPLOY</span>
          <span>INFRA</span>
        </div>
        <div className="bp-row">
          <span className="bp-key">·</span>
          <span className="bp-name">Runtime</span>
          <span className="bp-type">Node 22</span>
        </div>
        <div className="bp-row">
          <span className="bp-key">·</span>
          <span className="bp-name">Database</span>
          <span className="bp-type">Postgres 16</span>
        </div>
        <div className="bp-row">
          <span className="bp-key">·</span>
          <span className="bp-name">Queue</span>
          <span className="bp-type">Redis streams</span>
        </div>
        <div className="bp-row">
          <span className="bp-key">·</span>
          <span className="bp-name">Regions</span>
          <span className="bp-type">eu-west · us-east</span>
        </div>
      </div>

      <div className="bp-strip">
        <div>
          <span>AUTH</span>
          <strong>Session + maker role</strong>
        </div>
        <div>
          <span>DATA</span>
          <strong>Postgres 16</strong>
        </div>
        <div>
          <span>INFRA</span>
          <strong>Edge + job queue</strong>
        </div>
      </div>
    </div>
  );
}

function BuildBoard() {
  return (
    <div className="board-pad build-board">
      <div className="ctx-pane">
        <div className="bp-pane-head">
          <span>CONTEXT / BUNDLE</span>
          <span>v0.4</span>
        </div>
        <ul className="ctx-files">
          {CONTEXT_FILES.map((file) => (
            <li key={file.name}>
              <span className="ctx-check" aria-hidden="true" />
              <span className="ctx-file-name">{file.name}</span>
              <span className="ctx-file-meta">{file.meta}</span>
            </li>
          ))}
        </ul>
        <div className="ctx-meta">4 ARTIFACTS · 12 LINKED DECISIONS · 3 CONSTRAINTS</div>
      </div>

      <div className="agent-pane">
        <div className="bp-pane-head">
          <span>AGENT / TASK T-04</span>
          <span>SCOPED</span>
        </div>
        <pre className="agent-pre" aria-label="Example scoped task for a coding agent">
          <code>
            <span className="tok-dim">$</span> agent start T-04{"\n"}
            <span className="tok-dim">→</span> context loaded{"\n"}
            <span className="tok-dim">→</span> scope: availability{"\n"}
            <span className="tok-dim">→</span> constraints: 3{"\n"}
            {"\n"}
            <span className="tok-bright">+ GET /v1/listings/:id/</span>
            {"\n"}
            <span className="tok-bright">  availability</span>
            {"\n"}
            {"\n"}
            <span className="tok-dim">✓ 6 checks passed</span>
          </code>
        </pre>
      </div>
    </div>
  );
}

function StageBoard({ stage }: { stage: number }) {
  if (stage === 0) return <IdeaBoard />;
  if (stage === 1) return <ArchitectureBoard />;
  if (stage === 2) return <BlueprintBoard />;
  return <BuildBoard />;
}

export function MethodSection() {
  const arenaRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef(0);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const [stage, setStage] = useState(0);
  const reduce = useReducedMotion();

  const { scrollYProgress } = useScroll({
    target: arenaRef,
    offset: ["start 68px", "end end"],
  });

  useMotionValueEvent(scrollYProgress, "change", (value) => {
    if (reduce) return;
    const next = Math.min(3, Math.max(0, Math.floor(value * 4)));
    if (next !== stageRef.current) {
      stageRef.current = next;
      setStage(next);
    }
  });

  const activate = (index: number) => {
    stageRef.current = index;
    setStage(index);
    if (reduce) return;

    const arena = arenaRef.current;
    if (!arena) return;
    const top = arena.getBoundingClientRect().top + window.scrollY;
    const scrollable = Math.max(1, arena.offsetHeight - (window.innerHeight - HEADER_HEIGHT));
    const target = top - HEADER_HEIGHT + scrollable * (index / 4) + 6;
    window.scrollTo({
      top: target,
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "auto"
        : "smooth",
    });
  };

  const onTabKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>, index: number) => {
    let next: number | null = null;
    if (event.key === "ArrowRight") next = (index + 1) % STAGES.length;
    if (event.key === "ArrowLeft") next = (index - 1 + STAGES.length) % STAGES.length;
    if (event.key === "Home") next = 0;
    if (event.key === "End") next = STAGES.length - 1;
    if (next === null) return;
    event.preventDefault();
    activate(next);
    tabRefs.current[next]?.focus();
  };

  const current = STAGES[stage];

  return (
    <section id="method" className="section method-section" aria-labelledby="method-title">
      <div className="section-pad">
        <Chapter index="02" label="The method" note="FIG. 02 — IDEA → SYSTEM" />
        <div className="section-head">
          <AnimatedHeading
            id="method-title"
            lines={[{ text: "Make the system" }, { text: "visible first.", muted: true }]}
          />
          <Reveal className="section-lede" delay={0.12}>
            <p>
              Mind is the planning layer between the idea and the implementation.
              Shape the system while change is still cheap.
            </p>
          </Reveal>
        </div>
      </div>

      <div
        className={cx("method-arena", reduce && "is-reduced")}
        ref={arenaRef}
        aria-label="The Mind method: idea, architecture, blueprint, implementation"
      >
        <div className="method-sticky">
          <div className="method-stagelist" role="tablist" aria-label="Mind workflow stages">
            {STAGES.map((item, index) => (
              <button
                key={item.id}
                ref={(element) => {
                  tabRefs.current[index] = element;
                }}
                type="button"
                role="tab"
                id={`method-tab-${index}`}
                aria-selected={stage === index}
                aria-controls="method-panel"
                tabIndex={stage === index ? 0 : -1}
                className={cx("method-tab", stage === index && "is-active")}
                onClick={() => activate(index)}
                onKeyDown={(event) => onTabKeyDown(event, index)}
              >
                <span className="method-tab-num">{`0${index + 1}`}</span>
                <span className="method-tab-label">{item.tab}</span>
              </button>
            ))}
            <span className="method-progress" aria-hidden="true">
              <span style={{ transform: `scaleX(${(stage + 1) / STAGES.length})` }} />
            </span>
          </div>

          <div
            className="method-panel"
            id="method-panel"
            role="tabpanel"
            aria-labelledby={`method-tab-${stage}`}
          >
            <div className="method-board">
              <div className="method-board-bar">
                <span>BOARD / TALLOW</span>
                <span>{current.name} — 0{stage + 1} / 04</span>
              </div>
              <div className="method-board-stage">
                <div className="method-layer" key={current.id}>
                  <StageBoard stage={stage} />
                  <PixelReveal cols={12} rows={7} />
                </div>
              </div>
            </div>

            <div className="method-copy">
              <span className="method-copy-index" aria-hidden="true">
                0{stage + 1}
              </span>
              <AnimatePresence mode="wait" initial={false}>
                <motion.div
                  key={current.id}
                  initial={reduce ? false : { opacity: 0, y: 14 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={reduce ? undefined : { opacity: 0, y: -8 }}
                  transition={{ duration: 0.35, ease: EASE_OUT }}
                >
                  <p className="eyebrow">{current.name}</p>
                  <h3>{current.title}</h3>
                  <p className="method-desc">{current.copy}</p>
                  <ul className="method-tags" aria-label="Stage outputs">
                    {current.tags.map((tag) => (
                      <li key={tag}>{tag}</li>
                    ))}
                  </ul>
                </motion.div>
              </AnimatePresence>
            </div>
          </div>

          <div className="method-foot" aria-hidden="true">
            <span>SCROLL TO ADVANCE</span>
            <span className="method-foot-arrow">
              <ArrowRight />
            </span>
            <span>OR SELECT A STAGE</span>
            <span className="method-foot-right">IDEA → ARCHITECTURE → BLUEPRINT → IMPLEMENTATION</span>
          </div>
        </div>
      </div>
    </section>
  );
}
