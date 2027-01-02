"use client";

import { useMemo, useRef, useState } from "react";
import { ArrowUpRight, ResetIcon } from "@/components/icons";
import { cx } from "@/components/ui";

type NodeId = "web" | "edge" | "api" | "auth" | "core" | "db" | "jobs";

type ArchNode = {
  id: NodeId;
  code: string;
  label: string;
  kind: string;
  detail: string;
  x: number;
  y: number;
};

const NODES: ArchNode[] = [
  {
    id: "web",
    code: "N-01",
    label: "Web app",
    kind: "CLIENT / NEXT.JS",
    detail:
      "The customer surface. Lists makers, starts a booking, and shows the receipt.",
    x: 13,
    y: 28,
  },
  {
    id: "edge",
    code: "N-02",
    label: "Edge",
    kind: "INFRA / EDGE",
    detail: "TLS, routing, caching, and rate limits. The first trust boundary.",
    x: 41,
    y: 28,
  },
  {
    id: "api",
    code: "N-03",
    label: "API layer",
    kind: "BACKEND / API",
    detail:
      "Contract-first HTTP. Validates input and orchestrates every domain service.",
    x: 69,
    y: 28,
  },
  {
    id: "auth",
    code: "N-04",
    label: "Auth",
    kind: "SERVICE / AUTH",
    detail:
      "Sessions, roles, and permission checks. Every protected route resolves here.",
    x: 21,
    y: 70,
  },
  {
    id: "core",
    code: "N-05",
    label: "Core",
    kind: "BACKEND / CORE",
    detail: "Bookings, inventory, and payouts. The system's domain center.",
    x: 50,
    y: 70,
  },
  {
    id: "db",
    code: "N-06",
    label: "Postgres",
    kind: "DATA / POSTGRES",
    detail:
      "The source of truth for users, listings, bookings, and payments.",
    x: 81,
    y: 70,
  },
  {
    id: "jobs",
    code: "N-07",
    label: "Jobs",
    kind: "INFRA / WORKER",
    detail:
      "Background work for email, webhooks, retries, and payout reconciliation.",
    x: 67,
    y: 88,
  },
];

const EDGES: Array<[NodeId, NodeId]> = [
  ["web", "edge"],
  ["edge", "api"],
  ["api", "auth"],
  ["api", "core"],
  ["auth", "db"],
  ["core", "db"],
  ["core", "jobs"],
];

type Positions = Record<NodeId, { x: number; y: number }>;
type DragState = {
  id: NodeId;
  startX: number;
  startY: number;
  originX: number;
  originY: number;
  moved: boolean;
};

const INITIAL_POSITIONS = Object.fromEntries(
  NODES.map((node) => [node.id, { x: node.x, y: node.y }]),
) as Positions;

export function ArchitectureMap() {
  const mapRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<DragState | null>(null);
  const suppressClick = useRef(false);
  const [positions, setPositions] = useState<Positions>(INITIAL_POSITIONS);
  const [selectedId, setSelectedId] = useState<NodeId>("api");
  const [hoveredId, setHoveredId] = useState<NodeId | null>(null);
  const [draggingId, setDraggingId] = useState<NodeId | null>(null);

  const activeId = hoveredId ?? selectedId;
  const selectedNode = NODES.find((node) => node.id === selectedId) ?? NODES[2];
  const connected = useMemo(() => {
    const ids = new Set<NodeId>();
    EDGES.forEach(([from, to]) => {
      if (from === selectedId) ids.add(to);
      if (to === selectedId) ids.add(from);
    });
    return NODES.filter((node) => ids.has(node.id));
  }, [selectedId]);

  const hasMoved = NODES.some((node) => {
    const position = positions[node.id];
    return (
      Math.abs(position.x - node.x) > 0.15 || Math.abs(position.y - node.y) > 0.15
    );
  });

  const reset = () => {
    setPositions(INITIAL_POSITIONS);
    setDraggingId(null);
    dragRef.current = null;
  };

  const onPointerDown = (
    event: React.PointerEvent<HTMLButtonElement>,
    node: ArchNode,
  ) => {
    if (event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = {
      id: node.id,
      startX: event.clientX,
      startY: event.clientY,
      originX: positions[node.id].x,
      originY: positions[node.id].y,
      moved: false,
    };
  };

  const onPointerMove = (
    event: React.PointerEvent<HTMLButtonElement>,
    node: ArchNode,
  ) => {
    const drag = dragRef.current;
    if (!drag || drag.id !== node.id) return;

    const dx = event.clientX - drag.startX;
    const dy = event.clientY - drag.startY;
    if (!drag.moved && Math.hypot(dx, dy) < 4) return;
    drag.moved = true;
    if (draggingId !== node.id) setDraggingId(node.id);

    const rect = mapRef.current?.getBoundingClientRect();
    if (!rect) return;

    const halfX = ((event.currentTarget.offsetWidth / 2) / rect.width) * 100;
    const halfY = ((event.currentTarget.offsetHeight / 2) / rect.height) * 100;
    const nextX = Math.min(
      100 - halfX - 1,
      Math.max(halfX + 1, drag.originX + (dx / rect.width) * 100),
    );
    const nextY = Math.min(
      100 - halfY - 1,
      Math.max(halfY + 1, drag.originY + (dy / rect.height) * 100),
    );

    setPositions((current) => ({
      ...current,
      [node.id]: { x: nextX, y: nextY },
    }));
  };

  const endDrag = (
    event: React.PointerEvent<HTMLButtonElement>,
    node: ArchNode,
  ) => {
    const drag = dragRef.current;
    if (!drag || drag.id !== node.id) return;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    dragRef.current = null;
    setDraggingId(null);
    if (drag.moved) suppressClick.current = true;
  };

  const selectNode = (node: ArchNode) => {
    if (suppressClick.current) {
      suppressClick.current = false;
      return;
    }
    setSelectedId(node.id);
  };

  return (
    <section className="map-shell" aria-labelledby="orbit-map-title">
      <div className="map-bar">
        <div className="map-bar-group">
          <span className="map-fig">FIG. 01</span>
          <span className="map-project" id="orbit-map-title">
            ORBIT / COMMERCE PLATFORM
          </span>
        </div>
        <div className="map-bar-group">
          {hasMoved ? (
            <button type="button" className="map-reset" onClick={reset}>
              <ResetIcon />
              Reset layout
            </button>
          ) : (
            <span className="map-hint">DRAG TO REARRANGE · SELECT TO INSPECT</span>
          )}
        </div>
      </div>

      <div
        className="map-canvas"
        ref={mapRef}
        role="group"
        aria-label="Interactive Orbit system architecture. Drag nodes to rearrange them. Select a node to inspect its role and connections."
      >
        <div className="map-grid" aria-hidden="true" />
        <span className="map-coordinate map-coordinate-a" aria-hidden="true">
          GRID 12 × 8
        </span>
        <span className="map-coordinate map-coordinate-b" aria-hidden="true">
          X 000—1200 / Y 000—560
        </span>

        <svg
          className="map-edges"
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          {EDGES.map(([from, to]) => {
            const a = positions[from];
            const b = positions[to];
            const midX = (a.x + b.x) / 2;
            const path = `M ${a.x} ${a.y} L ${midX} ${a.y} L ${midX} ${b.y} L ${b.x} ${b.y}`;
            const active = from === activeId || to === activeId;
            return (
              <g key={`${from}-${to}`}>
                <path
                  className={cx("map-edge", active && "is-active")}
                  d={path}
                  vectorEffect="non-scaling-stroke"
                />
                {active && (
                  <path
                    className="map-edge-flow"
                    d={path}
                    vectorEffect="non-scaling-stroke"
                  />
                )}
              </g>
            );
          })}
        </svg>

        {NODES.map((node) => (
          <button
            key={node.id}
            type="button"
            className={cx(
              "arch-node",
              selectedId === node.id && "is-selected",
              activeId === node.id && "is-active",
              draggingId === node.id && "is-dragging",
            )}
            style={{
              left: `${positions[node.id].x}%`,
              top: `${positions[node.id].y}%`,
            }}
            onPointerDown={(event) => onPointerDown(event, node)}
            onPointerMove={(event) => onPointerMove(event, node)}
            onPointerUp={(event) => endDrag(event, node)}
            onPointerCancel={(event) => endDrag(event, node)}
            onPointerEnter={() => setHoveredId(node.id)}
            onPointerLeave={() => setHoveredId(null)}
            onClick={() => selectNode(node)}
            aria-pressed={selectedId === node.id}
            aria-label={`${node.label}, ${node.kind}. Select to inspect. Drag to rearrange.`}
          >
            <span className="arch-node-head">
              <span>{node.code}</span>
              <span className="arch-pip" aria-hidden="true" />
            </span>
            <span className="arch-node-name">{node.label}</span>
            <span className="arch-node-kind">{node.kind}</span>
          </button>
        ))}
      </div>

      <div className="map-inspector" aria-live="polite">
        <div className="map-inspector-main">
          <span className="map-inspector-code">
            {selectedNode.code} / {selectedNode.kind}
          </span>
          <h3>{selectedNode.label}</h3>
          <p>{selectedNode.detail}</p>
        </div>
        <div className="map-connections">
          <span className="map-connections-label">CONNECTED TO</span>
          <div className="map-connection-list">
            {connected.map((node) => (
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
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
