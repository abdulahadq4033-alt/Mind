import { cx } from "@/components/ui";

type DiagramNodeId = "web" | "edge" | "api" | "auth" | "core" | "db";

const NODES: Array<{
  id: DiagramNodeId;
  code: string;
  label: string;
  kind: string;
  x: number;
  y: number;
}> = [
  { id: "web", code: "01", label: "Web app", kind: "CLIENT", x: 15, y: 26 },
  { id: "edge", code: "02", label: "Edge", kind: "INFRA", x: 50, y: 26 },
  { id: "api", code: "03", label: "API", kind: "BACKEND", x: 85, y: 26 },
  { id: "auth", code: "04", label: "Auth", kind: "SERVICE", x: 18, y: 74 },
  { id: "core", code: "05", label: "Core", kind: "BACKEND", x: 52, y: 74 },
  { id: "db", code: "06", label: "Postgres", kind: "DATA", x: 85, y: 74 },
];

const EDGES: Array<[DiagramNodeId, DiagramNodeId]> = [
  ["web", "edge"],
  ["edge", "api"],
  ["api", "auth"],
  ["api", "core"],
  ["auth", "db"],
  ["core", "db"],
];

const POSITIONS = Object.fromEntries(
  NODES.map((node) => [node.id, { x: node.x, y: node.y }]),
) as Record<DiagramNodeId, { x: number; y: number }>;

export function BlueprintDiagram({
  compact = false,
  label = "Blueprint diagram with six connected components",
}: {
  compact?: boolean;
  label?: string;
}) {
  return (
    <div
      className={cx("diagram", compact && "is-compact")}
      role="img"
      aria-label={label}
    >
      <svg
        className="diagram-edges"
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        {EDGES.map(([from, to]) => {
          const a = POSITIONS[from];
          const b = POSITIONS[to];
          const midX = (a.x + b.x) / 2;
          return (
            <path
              key={`${from}-${to}`}
              d={`M ${a.x} ${a.y} L ${midX} ${a.y} L ${midX} ${b.y} L ${b.x} ${b.y}`}
              vectorEffect="non-scaling-stroke"
            />
          );
        })}
      </svg>

      {NODES.map((node) => (
        <span
          key={node.id}
          className="diagram-node"
          style={{ left: `${node.x}%`, top: `${node.y}%` }}
        >
          <span className="diagram-node-code">N-{node.code}</span>
          <span className="diagram-node-name">{node.label}</span>
          <span className="diagram-node-kind">{node.kind}</span>
        </span>
      ))}
    </div>
  );
}
