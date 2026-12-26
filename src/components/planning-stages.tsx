"use client";

import { Icon } from "@/components/icon";
import { cx } from "@/components/ui";
import type { PlanStage } from "@/lib/planning-service";

export function PlanningStages({ stages }: { stages: PlanStage[] }) {
  return (
    <ol className="plan-stages" aria-live="polite">
      {stages.map((stage, index) => (
        <li key={stage.id} className={cx("plan-stage", `is-${stage.status}`)}>
          <span className="plan-stage-marker" aria-hidden="true">
            {stage.status === "done" ? (
              <Icon name="check" size={12} />
            ) : (
              <span>{String(index + 1).padStart(2, "0")}</span>
            )}
          </span>
          <span className="plan-stage-copy">
            <strong>{stage.label}</strong>
            {stage.detail && <span>{stage.detail}</span>}
          </span>
          {stage.status === "active" && (
            <span className="plan-stage-pulse" aria-hidden="true" />
          )}
        </li>
      ))}
    </ol>
  );
}
