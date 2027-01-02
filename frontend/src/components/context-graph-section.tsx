"use client";

import { ContextGraph } from "@/components/context-graph";
import { AnimatedHeading, Chapter, Reveal } from "@/components/ui";

export function ContextGraphSection() {
  return (
    <section id="graph" className="section graph-section" aria-labelledby="graph-title">
      <div className="section-pad">
        <Chapter index="04" label="The context graph" note="FIG. 04 — SYSTEM MAP" />

        <div className="section-head">
          <AnimatedHeading
            id="graph-title"
            lines={[{ text: "The system," }, { text: "in context.", muted: true }]}
          />
          <Reveal className="section-lede" delay={0.12}>
            <p>
              Mind keeps the whole system in view. Select any component to trace
              what it depends on and what depends on it.
            </p>
          </Reveal>
        </div>

        <Reveal delay={0.08} y={28}>
          <ContextGraph />
        </Reveal>

        <Reveal className="graph-caption" delay={0.1}>
          <span>FIG. 04 / TALLOW COMMERCE PLATFORM</span>
          <p>
            A change in one layer is never only one change. The graph keeps the
            blast radius visible before implementation starts.
          </p>
        </Reveal>
      </div>
    </section>
  );
}
