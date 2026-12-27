"use client";

import { useRef } from "react";
import { useInView, useReducedMotion } from "motion/react";
import { AnimatedHeading, Chapter, cx, Reveal } from "@/components/ui";

const STEPS = [
  {
    code: "01",
    title: "Plan in Mind",
    copy: "Define the system, its boundaries, and the exact slice of work.",
  },
  {
    code: "02",
    title: "Structured context",
    copy: "Package the graph, schema, contracts, and decisions that shape the task.",
  },
  {
    code: "03",
    title: "Coding agent",
    copy: "Your agent receives scope, constraints, and acceptance checks together.",
  },
  {
    code: "04",
    title: "Implementation",
    copy: "Code lands against the plan. Review stays tied to the original intent.",
  },
];

const CONTEXT_FILES = [
  "architecture.json",
  "schema.prisma",
  "api.openapi.yaml",
  "tasks/T-04.md",
];

function PlanVisual() {
  return (
    <div className="relay-visual relay-plan" aria-hidden="true">
      <div className="relay-mini-head">
        <span>BLUEPRINT / v0.4</span>
        <span>T-04</span>
      </div>
      <div className="relay-mini-flow">
        <span>WEB</span>
        <i />
        <span>API</span>
        <i />
        <span>CORE</span>
      </div>
      <div className="relay-mini-branch">
        <span>↳ auth</span>
        <span>↳ postgres</span>
        <span>↳ payments</span>
      </div>
      <p>Add availability endpoint</p>
    </div>
  );
}

function ContextVisual() {
  return (
    <div className="relay-visual relay-context" aria-hidden="true">
      <div className="relay-mini-head">
        <span>CONTEXT / BUNDLE</span>
        <span>04 FILES</span>
      </div>
      <ul>
        {CONTEXT_FILES.map((file) => (
          <li key={file}>
            <span className="relay-check" />
            <span>{file}</span>
          </li>
        ))}
      </ul>
      <div className="relay-context-foot">
        <span>3 constraints</span>
        <span>4 linked decisions</span>
      </div>
    </div>
  );
}

function AgentVisual() {
  return (
    <div className="relay-visual relay-agent" aria-hidden="true">
      <div className="relay-mini-head">
        <span>AGENT / SESSION</span>
        <span>READY</span>
      </div>
      <pre>
        <code>
          <span className="tok-dim">$</span> agent run --task T-04{"\n"}
          <span className="tok-dim">→</span> context: 4 artifacts{"\n"}
          <span className="tok-dim">→</span> scope: availability{"\n"}
          <span className="tok-dim">→</span> constraints: 3{"\n"}
          {"\n"}
          <span className="tok-bright">mode: implement</span>
          <span className="relay-cursor" />
        </code>
      </pre>
    </div>
  );
}

function BuildVisual() {
  return (
    <div className="relay-visual relay-diff" aria-hidden="true">
      <div className="relay-mini-head">
        <span>DIFF / T-04</span>
        <span>+18 −2</span>
      </div>
      <pre>
        <code>
          <span className="tok-dim">  routes/listings.ts</span>
          {"\n"}
          <span className="tok-bright">+ GET /:id/availability</span>
          {"\n"}
          <span className="tok-dim">+   check hold window</span>
          {"\n"}
          <span className="tok-dim">+   return open slots</span>
          {"\n"}
          {"\n"}
          <span className="tok-dim">  tests/availability.ts</span>
          {"\n"}
          <span className="tok-dim">+ 6 checks · all passing</span>
        </code>
      </pre>
    </div>
  );
}

export function HandoffSection({ onGetStarted }: { onGetStarted: () => void }) {
  const relayRef = useRef<HTMLDivElement>(null);
  const inView = useInView(relayRef, { margin: "-12% 0px -12% 0px" });
  const reduce = useReducedMotion();

  return (
    <section id="handoff" className="section handoff-section" aria-labelledby="handoff-title">
      <div className="section-pad">
        <Chapter index="05" label="The handoff" note="FIG. 05 — MCP RELAY" />

        <div className="section-head">
          <AnimatedHeading
            id="handoff-title"
            lines={[{ text: "Keep your agent." }, { text: "Give it the map.", muted: true }]}
          />
          <Reveal className="section-lede" delay={0.12}>
            <p>
              Mind does not replace your coding agent. It gives that agent the
              architectural context it is missing: planned, structured, and ready
              to build.
            </p>
          </Reveal>
        </div>

        <Reveal delay={0.08} y={28}>
          <div className="handoff-shell" ref={relayRef}>
            <div className="handoff-bar">
              <span className="handoff-workflow">
                PLAN IN MIND <i>→</i> STRUCTURED CONTEXT <i>→</i> CODING AGENT{" "}
                <i>→</i> IMPLEMENTATION
              </span>
              <span className="handoff-status">
                <i aria-hidden="true" />
                MCP HANDOFF / IN DEVELOPMENT
              </span>
            </div>

            <div className="relay-rail" aria-hidden="true">
              <span className="relay-rail-line" />
              <span
                className={cx(
                  "relay-packet",
                  inView && !reduce && "is-moving",
                )}
              />
            </div>

            <ol className="relay-steps">
              <li className="relay-step">
                <div className="relay-step-head">
                  <span>{STEPS[0].code}</span>
                  <h3>{STEPS[0].title}</h3>
                </div>
                <PlanVisual />
                <p>{STEPS[0].copy}</p>
              </li>
              <li className="relay-step">
                <div className="relay-step-head">
                  <span>{STEPS[1].code}</span>
                  <h3>{STEPS[1].title}</h3>
                </div>
                <ContextVisual />
                <p>{STEPS[1].copy}</p>
              </li>
              <li className="relay-step">
                <div className="relay-step-head">
                  <span>{STEPS[2].code}</span>
                  <h3>{STEPS[2].title}</h3>
                </div>
                <AgentVisual />
                <p>{STEPS[2].copy}</p>
              </li>
              <li className="relay-step">
                <div className="relay-step-head">
                  <span>{STEPS[3].code}</span>
                  <h3>{STEPS[3].title}</h3>
                </div>
                <BuildVisual />
                <p>{STEPS[3].copy}</p>
              </li>
            </ol>
          </div>
        </Reveal>

        <Reveal className="agents-row" delay={0.08}>
          <div className="agents-heading">
            <span className="mono-label">PLANNED HANDOFF TARGETS</span>
            <p>Built to work with the coding agents you already use.</p>
          </div>
          <div className="agents-list" aria-label="Planned agent examples">
            <span>OpenCode</span>
            <span>Claude Code</span>
            <span>Antigravity</span>
          </div>
          <p className="agents-note">
            MCP handoff is in development. These names are planned examples, not
            live integrations.
          </p>
        </Reveal>

        <Reveal className="handoff-cta" delay={0.1}>
          <p>Plan once. Hand off with the whole system attached.</p>
          <button type="button" className="text-button" onClick={onGetStarted}>
            Request access
          </button>
        </Reveal>
      </div>
    </section>
  );
}
