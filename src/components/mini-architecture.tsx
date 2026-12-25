import type { CanvasEdge, CanvasItem } from "@/lib/types";
import { cx } from "@/components/ui";

type MiniArchitectureProps = {
  items: CanvasItem[];
  edges: CanvasEdge[];
  className?: string;
};

const VIEW_W = 320;
const VIEW_H = 160;
const PAD = 18;
const MINI_W = 21;
const MINI_H = 9;

export function MiniArchitecture({
  items,
  edges,
  className,
}: MiniArchitectureProps) {
  const nodes = items.filter((item) => item.kind === "node");
  if (nodes.length === 0) {
    return (
      <div className={cx("mini-arch is-empty", className)} aria-hidden="true">
        <span className="mini-empty-grid" />
        <span className="mini-empty-label">BLANK SHEET</span>
      </div>
    );
  }

  const xs = nodes.map((node) => node.x);
  const ys = nodes.map((node) => node.y);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs) + 188;
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys) + 84;
  const spanX = Math.max(1, maxX - minX);
  const spanY = Math.max(1, maxY - minY);
  const scale = Math.min((VIEW_W - PAD * 2) / spanX, (VIEW_H - PAD * 2) / spanY);
  const offsetX = (VIEW_W - spanX * scale) / 2 - minX * scale;
  const offsetY = (VIEW_H - spanY * scale) / 2 - minY * scale;
  const pos = (x: number, y: number) => ({
    x: x * scale + offsetX,
    y: y * scale + offsetY,
  });

  const nodeMap = new Map(nodes.map((node) => [node.id, node]));
  const degree = new Map<string, number>();
  edges.forEach((item) => {
    degree.set(item.from, (degree.get(item.from) ?? 0) + 1);
    degree.set(item.to, (degree.get(item.to) ?? 0) + 1);
  });
  const hubId =
    [...nodes].sort((a, b) => (degree.get(b.id) ?? 0) - (degree.get(a.id) ?? 0))[0]
      ?.id ?? "";

  return (
    <div className={cx("mini-arch", className)} aria-hidden="true">
      <svg viewBox={`0 0 ${VIEW_W} ${VIEW_H}`} preserveAspectRatio="xMidYMid meet">
        <g className="mini-arch-edges">
          {edges.map((item) => {
            const from = nodeMap.get(item.from);
            const to = nodeMap.get(item.to);
            if (!from || !to) return null;
            const a = pos(from.x + 94, from.y + 42);
            const b = pos(to.x + 94, to.y + 42);
            const bend = Math.max(18, Math.abs(b.x - a.x) * 0.42);
            const direction = b.x >= a.x ? 1 : -1;
            return (
              <path
                key={item.id}
                d={`M ${a.x} ${a.y} C ${a.x + bend * direction} ${a.y}, ${
                  b.x - bend * direction
                } ${b.y}, ${b.x} ${b.y}`}
              />
            );
          })}
        </g>
        <g className="mini-arch-nodes">
          {nodes.map((item) => {
            const point = pos(item.x, item.y);
            const hub = item.id === hubId;
            return (
              <g key={item.id}>
                <rect
                  x={point.x - MINI_W / 2}
                  y={point.y - MINI_H / 2}
                  width={MINI_W}
                  height={MINI_H}
                  rx="1.2"
                  className={hub ? "is-hub" : ""}
                />
                <line
                  x1={point.x - 3}
                  y1={point.y}
                  x2={point.x + 3}
                  y2={point.y}
                  className={hub ? "mini-node-line is-hub" : "mini-node-line"}
                />
              </g>
            );
          })}
        </g>
      </svg>
    </div>
  );
}
