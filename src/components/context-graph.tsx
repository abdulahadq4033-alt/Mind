"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowUpRight } from "@/components/icons";
import { cx } from "@/components/ui";

type NodeId =
  | "frontend"
  | "edge"
  | "api"
  | "auth"
  | "core"
  | "database"
  | "queue"
  | "payments"
  | "email";

type GraphNode = {
  id: NodeId;
  code: string;
  label: string;
  kind: string;
  short: string;
  detail: string;
};

const NODES: GraphNode[] = [
  {
    id: "frontend",
    code: "N-01",
    label: "Frontend",
    kind: "CLIENT",
    short: "Next.js app",
    detail:
      "The storefront, checkout, and maker dashboard. Reads only from typed API contracts.",
  },
  {
    id: "edge",
    code: "N-02",
    label: "Edge",
    kind: "INFRASTRUCTURE",
    short: "CDN + routing",
    detail:
      "TLS, caching, routing, and rate limiting. It never reaches data or services directly.",
  },
  {
    id: "api",
    code: "N-03",
    label: "API",
    kind: "BACKEND",
    short: "HTTP contracts",
    detail:
      "The public surface. Validates each request, then calls Auth or Core. It never reaches the database directly.",
  },
  {
    id: "auth",
    code: "N-04",
    label: "Auth",
    kind: "SERVICE",
    short: "Sessions + roles",
    detail:
      "Resolves identity, sessions, and roles. Protected requests pass through here before any domain work starts.",
  },
  {
    id: "core",
    code: "N-05",
    label: "Core",
    kind: "BACKEND",
    short: "Domain logic",
    detail:
      "Bookings, inventory, and payouts. The center of the domain graph. Every booking decision passes through here.",
  },
  {
    id: "database",
    code: "N-06",
    label: "Database",
    kind: "DATA",
    short: "PostgreSQL",
    detail:
      "The source of truth for users, listings, bookings, and payments. Only Auth and Core can reach it.",
  },
  {
    id: "queue",
    code: "N-07",
    label: "Queue",
    kind: "INFRASTRUCTURE",
    short: "Background jobs",
    detail:
      "Durable work for email, webhooks, retries, and payout reconciliation. Failures wait here, not in the request.",
  },
  {
    id: "payments",
    code: "N-08",
    label: "Payments",
    kind: "DEPENDENCY",
    short: "External provider",
    detail:
      "External payment provider. Core reaches it through one adapter, so the provider stays replaceable.",
  },
  {
    id: "email",
    code: "N-09",
    label: "Email",
    kind: "DEPENDENCY",
    short: "Transactional",
    detail:
      "Transactional delivery for receipts and booking updates. Only the worker calls it.",
  },
];

const EDGES: Array<[NodeId, NodeId]> = [
  ["frontend", "edge"],
  ["edge", "api"],
  ["api", "auth"],
  ["api", "core"],
  ["auth", "database"],
  ["core", "database"],
  ["core", "queue"],
  ["core", "payments"],
  ["queue", "email"],
];

type Point = { x: number; y: number };

const DESKTOP: Record<NodeId, Point> = {
  frontend: { x: 108, y: 128 },
  edge: { x: 108, y: 360 },
  api: { x: 385, y: 262 },
  auth: { x: 385, y: 96 },
  core: { x: 652, y: 244 },
  database: { x: 882, y: 112 },
  queue: { x: 652, y: 446 },
  payments: { x: 882, y: 326 },
  email: { x: 882, y: 500 },
};

const MOBILE: Record<NodeId, Point> = {
  frontend: { x: 170, y: 44 },
  edge: { x: 170, y: 118 },
  api: { x: 170, y: 196 },
  auth: { x: 80, y: 290 },
  core: { x: 260, y: 290 },
  database: { x: 80, y: 382 },
  queue: { x: 260, y: 382 },
  payments: { x: 80, y: 486 },
  email: { x: 252, y: 566 },
};

function buildPath(a: Point, b: Point, mobile: boolean) {
  if (mobile) {
    const midY = (a.y + b.y) / 2;
    return `M ${a.x} ${a.y} L ${a.x} ${midY} L ${b.x} ${midY} L ${b.x} ${b.y}`;
  }
  const midX = (a.x + b.x) / 2;
  return `M ${a.x} ${a.y} L ${midX} ${a.y} L ${midX} ${b.y} L ${b.x} ${b.y}`;
}

export function ContextGraph() {
  const canvasRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 1000, h: 560 });
  const [selectedId, setSelectedId] = useState<NodeId>("core");
  const [hoveredId, setHoveredId] = useState<NodeId | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      const w = entry.contentRect.width;
      const h = entry.contentRect.height;
      setSize((current) =>
        Math.abs(current.w - w) < 1 && Math.abs(current.h - h) < 1
          ? current
          : { w, h },
      );
    });
    observer.observe(canvas);
    return () => observer.disconnect();
  }, []);

  const selectedNode = NODES.find((node) => node.id === selectedId) ?? NODES[4];
  const activeId = hoveredId ?? selectedId;
  const mobile = size.w < 680;

  const coords = useMemo(() => {
    const layout = mobile ? MOBILE : DESKTOP;
    const dw = mobile ? 340 : 1000;
    const dh = mobile ? 640 : 560;
    return Object.fromEntries(
      NODES.map((node) => [
        node.id,
        { x: (layout[node.id].x / dw) * size.w, y: (layout[node.id].y / dh) * size.h },
      ]),
    ) as Record<NodeId, Point>;
  }, [mobile, size]);

  const dependencies = NODES.filter((node) =>
    EDGES.some(([from, to]) => from === selectedId && to === node.id),
  );
  const dependents = NODES.filter((node) =>
    EDGES.some(([from, to]) => to === selectedId && from === node.id),
  );

  return (
    <div className="graph-shell">
      <div className="graph-bar">
        <span>TALLOW / CONTEXT GRAPH</span>
        <span className="graph-bar-right">9 NODES · 9 LINKS</span>
      </div>

      <div className="graph-body">
        <div className={cx("graph-canvas", mobile && "is-mobile")} ref={canvasRef}>
          <div className="graph-grid" aria-hidden="true" />
          <span className="graph-axis" aria-hidden="true">
            N ↑ / CONTEXT LAYERS / 06
          </span>

          <svg
            className="graph-edges"
            viewBox={`0 0 ${size.w} ${size.h}`}
            aria-hidden="true"
          >
            {EDGES.map(([from, to]) => {
              const d = buildPath(coords[from], coords[to], mobile);
              const active = from === activeId || to === activeId;
              return (
                <g key={`${from}-${to}`}>
                  <path
                    className={cx("graph-edge", active && "is-active")}
                    d={d}
                    vectorEffect="non-scaling-stroke"
                  />
                  {active && (
                    <path
                      className="graph-edge-flow"
                      d={d}
                      vectorEffect="non-scaling-stroke"
                    />
                  )}
                </g>
              );
            })}
          </svg>

          <div
            className="graph-nodes"
            role="group"
            aria-label="Project context graph. Select a node to see what it depends on and what depends on it."
          >
            {NODES.map((node) => {
              const active = activeId === node.id;
              return (
                <button
                  key={node.id}
                  type="button"
                  className={cx(
                    "graph-node",
                    active && "is-active",
                    selectedId === node.id && "is-selected",
                  )}
                  style={{ left: coords[node.id].x, top: coords[node.id].y }}
                  onClick={() => setSelectedId(node.id)}
                  onPointerEnter={() => setHoveredId(node.id)}
                  onPointerLeave={() => setHoveredId(null)}
                  onFocus={() => setHoveredId(node.id)}
                  onBlur={() => setHoveredId(null)}
                  aria-pressed={selectedId === node.id}
                >
                  <span className="graph-node-top">
                    <span>{node.code}</span>
                    <span>{node.kind}</span>
                  </span>
                  <span className="graph-node-name">{node.label}</span>
                </button>
              );
            })}
          </div>

          <div className="graph-legend" aria-hidden="true">
            <span>
              <i className="graph-legend-line" /> CALL PATH
            </span>
            <span>
              <i className="graph-legend-square" /> ACTIVE NODE
            </span>
          </div>
        </div>

        <aside className="graph-inspector" aria-live="polite">
          <div className="graph-inspector-top">
            <span>
              {selectedNode.code} / {selectedNode.kind}
            </span>
            <span className="graph-selected-tag">SELECTED</span>
          </div>
          <h3>{selectedNode.label}</h3>
          <p className="graph-short">{selectedNode.short}</p>
          <p className="graph-detail">{selectedNode.detail}</p>

          <div className="graph-rel">
            <span className="mono-label">DEPENDS ON ({dependencies.length})</span>
            <div className="graph-chips">
              {dependencies.length === 0 ? (
                <span className="graph-empty">No outgoing calls.</span>
              ) : (
                dependencies.map((node) => (
                  <button
                    key={node.id}
                    type="button"
                    onClick={() => setSelectedId(node.id)}
                    onPointerEnter={() => setHoveredId(node.id)}
                    onPointerLeave={() => setHoveredId(null)}
                  >
                    {node.label}
                    <ArrowUpRight />
                  </button>
                ))
              )}
            </div>
          </div>

          <div className="graph-rel">
            <span className="mono-label">USED BY ({dependents.length})</span>
            <div className="graph-chips">
              {dependents.length === 0 ? (
                <span className="graph-empty">No incoming calls.</span>
              ) : (
                dependents.map((node) => (
                  <button
                    key={node.id}
                    type="button"
                    onClick={() => setSelectedId(node.id)}
                    onPointerEnter={() => setHoveredId(node.id)}
                    onPointerLeave={() => setHoveredId(null)}
                  >
                    {node.label}
                    <ArrowUpRight />
                  </button>
                ))
              )}
            </div>
          </div>

          <div className="graph-inspector-foot">
            <span className="status-square" aria-hidden="true" />
            TRACE A NODE. THE REST DIMS.
          </div>
        </aside>
      </div>
    </div>
  );
}
