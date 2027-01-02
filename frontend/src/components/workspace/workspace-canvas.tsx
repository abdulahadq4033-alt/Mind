"use client";

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { Icon } from "@/components/icon";
import { cx } from "@/components/ui";
import { initials } from "@/lib/format";
import {
  NODE_HEIGHT,
  NODE_META,
  NODE_WIDTH,
  VIEW_NODE_TYPES,
  clamp,
  fitViewport,
  getBounds,
  itemBounds,
  zoomAtPoint,
} from "@/components/workspace/workspace-meta";
import type {
  CanvasEdge,
  CanvasItem,
  CanvasNode,
  CanvasTool,
  CanvasViewport,
  NodeType,
  WorkspaceView,
} from "@/lib/types";

type Point = { x: number; y: number };
type ItemMove = { id: string; x: number; y: number };

type ItemInteraction = {
  mode: "item";
  pointerId: number;
  startX: number;
  startY: number;
  origins: Record<string, Point>;
  moved: boolean;
  clickId: string;
  additive: boolean;
  wasSelected: boolean;
  selectionBefore: string[];
};

type PanInteraction = {
  mode: "pan";
  pointerId: number;
  startX: number;
  startY: number;
  origin: CanvasViewport;
};

type MarqueeInteraction = {
  mode: "marquee";
  pointerId: number;
  startX: number;
  startY: number;
  currentX: number;
  currentY: number;
  additive: boolean;
  base: string[];
};

type Interaction = ItemInteraction | PanInteraction | MarqueeInteraction;

export type WorkspaceCanvasProps = {
  projectId: string;
  items: CanvasItem[];
  edges: CanvasEdge[];
  view: WorkspaceView;
  tool: CanvasTool;
  addType: NodeType;
  selectedIds: string[];
  viewport: CanvasViewport;
  spaceHeld: boolean;
  needsFit: boolean;
  onViewportChange: (next: CanvasViewport) => void;
  onFitComplete: () => void;
  onSelect: (ids: string[]) => void;
  onToolChange: (tool: CanvasTool) => void;
  onAddItem: (
    kind: "node" | "text" | "note" | "comment" | "group",
    point: Point,
  ) => void;
  onAddEdge: (from: string, to: string) => boolean;
  onMoveItems: (moves: ItemMove[]) => void;
  onRequestAddNode: () => void;
};

function sameSelection(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((id, index) => id === b[index]);
}

function edgeGeometry(a: CanvasNode, b: CanvasNode) {
  const ax = a.x;
  const ay = a.y;
  const bx = b.x;
  const by = b.y;
  const dx = bx - ax;
  const dy = by - ay;
  const horizontal = Math.abs(dx) >= Math.abs(dy) * 0.72;

  if (horizontal) {
    const right = dx >= 0;
    const sx = ax + (right ? NODE_WIDTH : 0);
    const sy = ay + NODE_HEIGHT / 2;
    const tx = bx + (right ? 0 : NODE_WIDTH);
    const ty = by + NODE_HEIGHT / 2;
    const bend = Math.max(46, Math.abs(tx - sx) * 0.42) * (right ? 1 : -1);
    return {
      d: `M ${sx} ${sy} C ${sx + bend} ${sy}, ${tx - bend} ${ty}, ${tx} ${ty}`,
      sx,
      sy,
      tx,
      ty,
    };
  }

  const down = dy >= 0;
  const sx = ax + NODE_WIDTH / 2;
  const sy = ay + (down ? NODE_HEIGHT : 0);
  const tx = bx + NODE_WIDTH / 2;
  const ty = by + (down ? 0 : NODE_HEIGHT);
  const bend = Math.max(42, Math.abs(ty - sy) * 0.42) * (down ? 1 : -1);
  return {
    d: `M ${sx} ${sy} C ${sx} ${sy + bend}, ${tx} ${ty - bend}, ${tx} ${ty}`,
    sx,
    sy,
    tx,
    ty,
  };
}

function Minimap({
  items,
  viewport,
  size,
  onViewportChange,
}: {
  items: CanvasItem[];
  viewport: CanvasViewport;
  size: { w: number; h: number };
  onViewportChange: (next: CanvasViewport) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const draggingRef = useRef(false);
  const MAP_W = 176;
  const MAP_H = 104;
  const PAD = 8;

  const nodes = items.filter((item): item is CanvasNode => item.kind === "node");
  const content = getBounds(items) ?? {
    x: -600,
    y: -400,
    w: 1200,
    h: 800,
  };
  const marginX = Math.max(160, content.w * 0.2);
  const marginY = Math.max(140, content.h * 0.2);
  const area = {
    x: content.x - marginX,
    y: content.y - marginY,
    w: content.w + marginX * 2,
    h: content.h + marginY * 2,
  };
  const scale = Math.min(
    (MAP_W - PAD * 2) / Math.max(area.w, 1),
    (MAP_H - PAD * 2) / Math.max(area.h, 1),
  );
  const originX = (MAP_W - area.w * scale) / 2 - area.x * scale;
  const originY = (MAP_H - area.h * scale) / 2 - area.y * scale;
  const mapPoint = (x: number, y: number) => ({
    x: x * scale + originX,
    y: y * scale + originY,
  });

  const viewLeft = (-viewport.x / viewport.zoom) * scale + originX;
  const viewTop = (-viewport.y / viewport.zoom) * scale + originY;
  const viewW = clamp((size.w / viewport.zoom) * scale, 8, MAP_W);
  const viewH = clamp((size.h / viewport.zoom) * scale, 8, MAP_H);
  const clampedLeft = clamp(viewLeft, 0, Math.max(0, MAP_W - viewW));
  const clampedTop = clamp(viewTop, 0, Math.max(0, MAP_H - viewH));

  const jump = (clientX: number, clientY: number) => {
    const rect = ref.current?.getBoundingClientRect();
    if (!rect) return;
    const localX = clamp(clientX - rect.left, PAD, MAP_W - PAD);
    const localY = clamp(clientY - rect.top, PAD, MAP_H - PAD);
    const worldX = (localX - originX) / scale;
    const worldY = (localY - originY) / scale;
    const current = viewport;
    onViewportChange({
      ...current,
      x: size.w / 2 - worldX * current.zoom,
      y: size.h / 2 - worldY * current.zoom,
    });
  };

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    draggingRef.current = true;
    event.currentTarget.setPointerCapture(event.pointerId);
    jump(event.clientX, event.clientY);
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return;
    jump(event.clientX, event.clientY);
  };

  const stop = (event: ReactPointerEvent<HTMLDivElement>) => {
    draggingRef.current = false;
    try {
      event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {
      // The pointer was already released.
    }
  };

  return (
    <div
      ref={ref}
      className="mws-minimap"
      data-canvas-ui
      role="group"
      aria-label="Minimap. Click to move the view."
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={stop}
      onPointerCancel={stop}
    >
      <span className="mws-minimap-label">MAP</span>
      <div className="mws-minimap-frame">
        <svg viewBox={`0 0 ${MAP_W} ${MAP_H}`} aria-hidden="true">
          <rect
            className="mws-minimap-view"
            x={clampedLeft}
            y={clampedTop}
            width={viewW}
            height={viewH}
          />
          {nodes.map((item) => {
            const point = mapPoint(item.x, item.y);
            const width = Math.max(4, NODE_WIDTH * scale);
            const height = Math.max(2.5, NODE_HEIGHT * scale);
            return (
              <rect
                key={item.id}
                className="mws-minimap-node"
                x={clamp(point.x, 1, MAP_W - width - 1)}
                y={clamp(point.y, 1, MAP_H - height - 1)}
                width={width}
                height={height}
              />
            );
          })}
        </svg>
      </div>
    </div>
  );
}

export function WorkspaceCanvas({
  projectId,
  items,
  edges,
  view,
  tool,
  addType,
  selectedIds,
  viewport,
  spaceHeld,
  needsFit,
  onViewportChange,
  onFitComplete,
  onSelect,
  onToolChange,
  onAddItem,
  onAddEdge,
  onMoveItems,
  onRequestAddNode,
}: WorkspaceCanvasProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const viewportRef = useRef(viewport);
  viewportRef.current = viewport;
  const interactionRef = useRef<Interaction | null>(null);
  const previewRef = useRef<Record<string, Point>>({});
  const callbacksRef = useRef({
    onViewportChange,
    onAddItem,
    onAddEdge,
    onSelect,
    onToolChange,
    onFitComplete,
  });

  useEffect(() => {
    callbacksRef.current = {
      onViewportChange,
      onAddItem,
      onAddEdge,
      onSelect,
      onToolChange,
      onFitComplete,
    };
  });

  const [size, setSize] = useState({ w: 0, h: 0 });
  const [dragPreview, setDragPreview] = useState<Record<string, Point>>({});
  const [marquee, setMarquee] = useState<{
    left: number;
    top: number;
    width: number;
    height: number;
  } | null>(null);
  const [panning, setPanning] = useState(false);
  const [connectFrom, setConnectFrom] = useState<string | null>(null);
  const [connectPoint, setConnectPoint] = useState<Point | null>(null);

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);

  const effectiveItems = useMemo(() => {
    const keys = Object.keys(dragPreview);
    if (keys.length === 0) return items;
    return items.map((item) => {
      const point = dragPreview[item.id];
      return point ? { ...item, x: point.x, y: point.y } : item;
    });
  }, [items, dragPreview]);

  const nodeMap = useMemo(() => {
    const map = new Map<string, CanvasNode>();
    effectiveItems.forEach((item) => {
      if (item.kind === "node") map.set(item.id, item);
    });
    return map;
  }, [effectiveItems]);

  const nodeOrder = useMemo(() => {
    const order = new Map<string, number>();
    items.forEach((item, index) => {
      if (item.kind === "node") order.set(item.id, index + 1);
    });
    return order;
  }, [items]);

  const relevantTypes = VIEW_NODE_TYPES[view];

  const setPreview = (next: Record<string, Point>) => {
    previewRef.current = next;
    setDragPreview(next);
  };

  // Measure the canvas.
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const update = () => {
      const rect = root.getBoundingClientRect();
      setSize((current) =>
        Math.abs(current.w - rect.width) < 0.5 &&
        Math.abs(current.h - rect.height) < 0.5
          ? current
          : { w: rect.width, h: rect.height },
      );
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(root);
    return () => observer.disconnect();
  }, []);

  // Fit a project on its first load when it has no saved viewport.
  useEffect(() => {
    if (!needsFit || size.w < 2 || size.h < 2) return;
    const next = fitViewport(items, size.w, size.h);
    viewportRef.current = next;
    callbacksRef.current.onViewportChange(next);
    callbacksRef.current.onFitComplete();
  }, [needsFit, size.w, size.h, items]);

  // Reset connection state when the tool changes.
  useEffect(() => {
    if (tool !== "connect") {
      setConnectFrom(null);
      setConnectPoint(null);
    }
  }, [tool]);

  // Wheel pan and zoom. Native listener so preventDefault works.
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const onWheel = (event: WheelEvent) => {
      if (
        event.target instanceof Element &&
        event.target.closest("[data-canvas-ui]")
      ) {
        return;
      }
      event.preventDefault();
      const rect = root.getBoundingClientRect();
      const px = event.clientX - rect.left;
      const py = event.clientY - rect.top;
      const current = viewportRef.current;
      let next: CanvasViewport;
      if (event.ctrlKey || event.metaKey) {
        const factor = Math.exp(-event.deltaY * 0.0022);
        next = zoomAtPoint(current, px, py, factor);
      } else {
        next = {
          ...current,
          x: current.x - event.deltaX,
          y: current.y - event.deltaY,
        };
      }
      viewportRef.current = next;
      callbacksRef.current.onViewportChange(next);
    };
    root.addEventListener("wheel", onWheel, { passive: false });
    return () => root.removeEventListener("wheel", onWheel);
  }, []);

  const toWorld = (clientX: number, clientY: number): Point => {
    const rect = rootRef.current?.getBoundingClientRect();
    const current = viewportRef.current;
    return {
      x: (clientX - (rect?.left ?? 0) - current.x) / current.zoom,
      y: (clientY - (rect?.top ?? 0) - current.y) / current.zoom,
    };
  };

  const zoomBy = (factor: number) => {
    const next = zoomAtPoint(
      viewportRef.current,
      size.w / 2,
      size.h / 2,
      factor,
    );
    viewportRef.current = next;
    callbacksRef.current.onViewportChange(next);
  };

  const fitToContent = () => {
    const rect = rootRef.current?.getBoundingClientRect();
    const width = rect?.width || size.w;
    const height = rect?.height || size.h;
    if (width < 2 || height < 2) return;
    const next = fitViewport(items, width, height);
    viewportRef.current = next;
    callbacksRef.current.onViewportChange(next);
  };

  const handleItemPointerDown = (
    event: ReactPointerEvent<HTMLDivElement>,
    id: string,
  ) => {
    if (event.button !== 0) return;
    if (spaceHeld || tool === "pan") return;

    const item = items.find((entry) => entry.id === id);
    if (!item) return;
    event.stopPropagation();

    if (tool === "connect") {
      if (item.kind !== "node") return;
      event.preventDefault();
      if (!connectFrom) {
        setConnectFrom(id);
        setConnectPoint({
          x: item.x + NODE_WIDTH / 2,
          y: item.y + NODE_HEIGHT / 2,
        });
        onSelect([id]);
        return;
      }
      if (connectFrom === id) {
        setConnectFrom(null);
        setConnectPoint(null);
        return;
      }
      const added = onAddEdge(connectFrom, id);
      setConnectFrom(null);
      setConnectPoint(null);
      if (added) {
        onSelect([id]);
        onToolChange("select");
      }
      return;
    }

    if (tool !== "select") return;
    event.preventDefault();

    const target = event.currentTarget;
    try {
      target.setPointerCapture(event.pointerId);
    } catch {
      // Pointer capture is not critical for the interaction.
    }

    const additive = event.shiftKey || event.metaKey || event.ctrlKey;
    const wasSelected = selectedSet.has(id);
    let nextSelection: string[];
    if (additive) {
      nextSelection = wasSelected ? selectedIds : [...selectedIds, id];
    } else {
      nextSelection = wasSelected ? selectedIds : [id];
    }
    if (!sameSelection(nextSelection, selectedIds)) onSelect(nextSelection);

    const selected = new Set(nextSelection);
    const origins: Record<string, Point> = {};
    items.forEach((entry) => {
      if (selected.has(entry.id)) {
        origins[entry.id] = { x: entry.x, y: entry.y };
      }
    });

    interactionRef.current = {
      mode: "item",
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      origins,
      moved: false,
      clickId: id,
      additive,
      wasSelected,
      selectionBefore: selectedIds,
    };
  };

  const handleItemPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const interaction = interactionRef.current;
    if (
      !interaction ||
      interaction.mode !== "item" ||
      interaction.pointerId !== event.pointerId
    ) {
      return;
    }
    const dx = (event.clientX - interaction.startX) / viewportRef.current.zoom;
    const dy = (event.clientY - interaction.startY) / viewportRef.current.zoom;
    if (!interaction.moved && Math.hypot(dx, dy) < 3) return;
    interaction.moved = true;
    const preview: Record<string, Point> = {};
    Object.entries(interaction.origins).forEach(([id, origin]) => {
      preview[id] = { x: origin.x + dx, y: origin.y + dy };
    });
    setPreview(preview);
  };

  const releasePointer = (target: Element, pointerId: number) => {
    try {
      (target as HTMLElement).releasePointerCapture(pointerId);
    } catch {
      // The pointer was already released.
    }
  };

  const handleItemPointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    const interaction = interactionRef.current;
    if (
      !interaction ||
      interaction.mode !== "item" ||
      interaction.pointerId !== event.pointerId
    ) {
      return;
    }
    interactionRef.current = null;
    releasePointer(event.currentTarget, event.pointerId);
    event.stopPropagation();

    const preview = previewRef.current;
    setPreview({});

    if (interaction.moved) {
      const moves = Object.entries(preview).map(([id, point]) => ({
        id,
        x: point.x,
        y: point.y,
      }));
      if (moves.length > 0) onMoveItems(moves);
      return;
    }

    if (interaction.additive) {
      if (interaction.wasSelected) {
        onSelect(interaction.selectionBefore.filter((id) => id !== interaction.clickId));
      }
      return;
    }

    if (
      interaction.wasSelected &&
      interaction.selectionBefore.length > 1
    ) {
      onSelect([interaction.clickId]);
    }
  };

  const cancelItemPointer = (event: ReactPointerEvent<HTMLDivElement>) => {
    const interaction = interactionRef.current;
    if (!interaction || interaction.mode !== "item") return;
    interactionRef.current = null;
    releasePointer(event.currentTarget, event.pointerId);
    setPreview({});
  };

  const itemHandlers = (id: string) => ({
    onPointerDown: (event: ReactPointerEvent<HTMLDivElement>) =>
      handleItemPointerDown(event, id),
    onPointerMove: handleItemPointerMove,
    onPointerUp: handleItemPointerUp,
    onPointerCancel: cancelItemPointer,
  });

  const handleRootPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 && event.button !== 1) return;
    if (
      event.target instanceof Element &&
      event.target.closest("[data-canvas-ui]")
    ) {
      return;
    }

    const placementTools: CanvasTool[] = ["add", "text", "note", "group", "comment"];
    if (placementTools.includes(tool) && event.button === 0) {
      event.preventDefault();
      const point = toWorld(event.clientX, event.clientY);
      const kind =
        tool === "add"
          ? "node"
          : tool === "text"
            ? "text"
            : tool === "note"
              ? "note"
              : tool === "group"
                ? "group"
                : "comment";
      onAddItem(kind, point);
      return;
    }

    const wantsPan =
      event.button === 1 ||
      spaceHeld ||
      tool === "pan" ||
      (event.pointerType === "touch" && tool === "select");

    if (tool === "connect" && !wantsPan) {
      if (connectFrom) {
        setConnectFrom(null);
        setConnectPoint(null);
      }
      return;
    }

    if (wantsPan) {
      event.preventDefault();
      event.currentTarget.setPointerCapture(event.pointerId);
      setPanning(true);
      interactionRef.current = {
        mode: "pan",
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        origin: viewportRef.current,
      };
      return;
    }

    if (tool !== "select") return;

    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    interactionRef.current = {
      mode: "marquee",
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      currentX: event.clientX,
      currentY: event.clientY,
      additive: event.shiftKey || event.metaKey || event.ctrlKey,
      base: selectedIds,
    };
    setMarquee({ left: 0, top: 0, width: 0, height: 0 });
  };

  const handleRootPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const interaction = interactionRef.current;

    if (!interaction) {
      if (tool === "connect" && connectFrom) {
        setConnectPoint(toWorld(event.clientX, event.clientY));
      }
      return;
    }
    if (interaction.pointerId !== event.pointerId) return;

    if (interaction.mode === "pan") {
      const next: CanvasViewport = {
        ...interaction.origin,
        x: interaction.origin.x + (event.clientX - interaction.startX),
        y: interaction.origin.y + (event.clientY - interaction.startY),
      };
      viewportRef.current = next;
      onViewportChange(next);
      return;
    }

    if (interaction.mode === "marquee") {
      interaction.currentX = event.clientX;
      interaction.currentY = event.clientY;
      const root = rootRef.current;
      if (!root) return;
      const rect = root.getBoundingClientRect();
      const x = Math.min(interaction.startX, interaction.currentX) - rect.left;
      const y = Math.min(interaction.startY, interaction.currentY) - rect.top;
      setMarquee({
        left: x,
        top: y,
        width: Math.abs(interaction.currentX - interaction.startX),
        height: Math.abs(interaction.currentY - interaction.startY),
      });
    }
  };

  const finishRootInteraction = (event: ReactPointerEvent<HTMLDivElement>) => {
    const interaction = interactionRef.current;
    if (!interaction || interaction.pointerId !== event.pointerId) return;
    interactionRef.current = null;
    releasePointer(event.currentTarget, event.pointerId);

    if (interaction.mode === "pan") {
      setPanning(false);
      return;
    }

    if (interaction.mode === "marquee") {
      setMarquee(null);
      const moved = Math.hypot(
        interaction.currentX - interaction.startX,
        interaction.currentY - interaction.startY,
      );
      if (moved < 4) {
        if (!interaction.additive) onSelect([]);
        return;
      }
      const rect = rootRef.current?.getBoundingClientRect();
      if (!rect) return;
      const x1 = Math.min(interaction.startX, interaction.currentX) - rect.left;
      const x2 = Math.max(interaction.startX, interaction.currentX) - rect.left;
      const y1 = Math.min(interaction.startY, interaction.currentY) - rect.top;
      const y2 = Math.max(interaction.startY, interaction.currentY) - rect.top;
      const current = viewportRef.current;
      const hits: string[] = [];
      items.forEach((item) => {
        if (item.kind === "group") return;
        const bounds = itemBounds(item);
        const left = bounds.x * current.zoom + current.x;
        const top = bounds.y * current.zoom + current.y;
        const right = left + bounds.w * current.zoom;
        const bottom = top + bounds.h * current.zoom;
        if (left < x2 && right > x1 && top < y2 && bottom > y1) {
          hits.push(item.id);
        }
      });
      if (interaction.additive) {
        onSelect(Array.from(new Set([...interaction.base, ...hits])));
      } else {
        onSelect(hits);
      }
    }
  };

  const cancelRootInteraction = (event: ReactPointerEvent<HTMLDivElement>) => {
    const interaction = interactionRef.current;
    if (!interaction || interaction.pointerId !== event.pointerId) return;
    interactionRef.current = null;
    releasePointer(event.currentTarget, event.pointerId);
    setPanning(false);
    setMarquee(null);
  };

  const connectSource = connectFrom ? nodeMap.get(connectFrom) : null;
  const connectGeometry =
    connectSource && connectPoint
      ? (() => {
          const sx = connectSource.x + NODE_WIDTH / 2;
          const sy = connectSource.y + NODE_HEIGHT / 2;
          const bend = Math.max(40, Math.abs(connectPoint.x - sx) * 0.35);
          const direction = connectPoint.x >= sx ? 1 : -1;
          return `M ${sx} ${sy} C ${sx + bend * direction} ${sy}, ${
            connectPoint.x - bend * direction
          } ${connectPoint.y}, ${connectPoint.x} ${connectPoint.y}`;
        })()
      : null;

  const groups = effectiveItems.filter((item) => item.kind === "group");
  const contentItems = effectiveItems.filter((item) => item.kind !== "group");
  const hasAnyItem = items.length > 0;
  const isEmpty = items.length === 0;

  return (
    <div
      ref={rootRef}
      className={cx(
        "mws-canvas",
        (tool === "pan" || spaceHeld || panning) && "is-pan",
        tool === "select" && "is-select",
        tool !== "select" && tool !== "pan" && "is-tool",
        Object.keys(dragPreview).length > 0 && "is-dragging",
      )}
      data-mws-canvas
      role="region"
      aria-label="Infinite architecture canvas"
      onPointerDown={handleRootPointerDown}
      onPointerMove={handleRootPointerMove}
      onPointerUp={finishRootInteraction}
      onPointerCancel={cancelRootInteraction}
      onPointerLeave={() => {
        if (!interactionRef.current && connectPoint) setConnectPoint(null);
      }}
    >
      <div
        className="mws-canvas-grid"
        aria-hidden="true"
        style={{
          backgroundSize: `${28 * viewport.zoom}px ${28 * viewport.zoom}px`,
          backgroundPosition: `${viewport.x}px ${viewport.y}px`,
        }}
      />
      <div
        className="mws-canvas-grid is-major"
        aria-hidden="true"
        style={{
          backgroundSize: `${140 * viewport.zoom}px ${140 * viewport.zoom}px`,
          backgroundPosition: `${viewport.x}px ${viewport.y}px`,
        }}
      />

      <div
        className="mws-world"
        style={{
          transform: `translate(${viewport.x}px, ${viewport.y}px) scale(${viewport.zoom})`,
        }}
      >
        {groups.map((item) => {
          if (item.kind !== "group") return null;
          const selected = selectedSet.has(item.id);
          return (
            <div
              key={item.id}
              className={cx("mws-group", selected && "is-selected")}
              style={{
                left: item.x,
                top: item.y,
                width: item.w,
                height: item.h,
              }}
              data-item-id={item.id}
              data-kind="group"
            >
              <div
                className="mws-group-head"
                role="button"
                tabIndex={0}
                aria-label={`Group: ${item.title}. Drag to move.`}
                onKeyDown={(event) => {
                  if (event.key === "Enter") onSelect([item.id]);
                }}
                {...itemHandlers(item.id)}
              >
                <Icon name="group" size={12} />
                <span>{item.title}</span>
              </div>
            </div>
          );
        })}

        <svg className="mws-edges" aria-hidden="true">
          {edges.map((edge) => {
            const from = nodeMap.get(edge.from);
            const to = nodeMap.get(edge.to);
            if (!from || !to) return null;
            const geometry = edgeGeometry(from, to);
            const active =
              selectedSet.has(edge.from) || selectedSet.has(edge.to);
            const dim =
              !active &&
              ((!relevantTypes.includes(from.type) &&
                view !== "architecture") ||
                (!relevantTypes.includes(to.type) && view !== "architecture"));
            return (
              <g
                key={edge.id}
                className={cx("mws-edge", active && "is-active", dim && "is-dim")}
                data-edge-from={edge.from}
                data-edge-to={edge.to}
              >
                <path className="mws-edge-shadow" d={geometry.d} />
                <path className="mws-edge-path" d={geometry.d} />
                {active && <path className="mws-edge-flow" d={geometry.d} />}
                {active && (
                  <>
                    <rect
                      className="mws-edge-cap"
                      x={geometry.sx - 2}
                      y={geometry.sy - 2}
                      width="4"
                      height="4"
                    />
                    <rect
                      className="mws-edge-cap"
                      x={geometry.tx - 2}
                      y={geometry.ty - 2}
                      width="4"
                      height="4"
                    />
                  </>
                )}
              </g>
            );
          })}
          {connectGeometry && (
            <path className="mws-edge-preview" d={connectGeometry} />
          )}
        </svg>

        {contentItems.map((item) => {
          const selected = selectedSet.has(item.id);

          if (item.kind === "node") {
            const meta = NODE_META[item.type];
            const dimmed =
              !selected &&
              view !== "architecture" &&
              !relevantTypes.includes(item.type);
            const isSource = connectFrom === item.id;
            return (
              <div
                key={item.id}
                className={cx(
                  "mws-item",
                  "mws-node",
                  selected && "is-selected",
                  dimmed && "is-dim",
                  isSource && "is-connect-source",
                )}
                style={{ left: item.x, top: item.y }}
                data-item-id={item.id}
                data-kind="node"
                data-node-type={item.type}
                role="button"
                tabIndex={0}
                aria-label={`${item.name}, ${meta.label}${dimmed ? ", dimmed in this view" : ""}`}
                aria-pressed={selected}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    const additive = event.shiftKey || event.metaKey || event.ctrlKey;
                    if (additive) {
                      onSelect(
                        selected
                          ? selectedIds.filter((id) => id !== item.id)
                          : [...selectedIds, item.id],
                      );
                    } else {
                      onSelect([item.id]);
                    }
                  }
                }}
                {...itemHandlers(item.id)}
              >
                <span className="mws-node-head">
                  <span className="mws-node-kind">
                    <Icon name={meta.icon} size={12} />
                    {meta.label}
                  </span>
                  <span className="mws-node-code">
                    N-{String(nodeOrder.get(item.id) ?? 0).padStart(2, "0")}
                  </span>
                </span>
                <span className="mws-node-name">{item.name}</span>
                <span className="mws-node-desc">
                  {item.description || "No description."}
                </span>
                <span className="mws-port mws-port-in" aria-hidden="true" />
                <span className="mws-port mws-port-out" aria-hidden="true" />
              </div>
            );
          }

          if (item.kind === "text") {
            return (
              <div
                key={item.id}
                className={cx(
                  "mws-item",
                  "mws-text",
                  selected && "is-selected",
                )}
                style={{ left: item.x, top: item.y, width: item.w }}
                data-item-id={item.id}
                data-kind="text"
                role="button"
                tabIndex={0}
                aria-label={`Text block: ${item.text || "Empty"}`}
                aria-pressed={selected}
                onKeyDown={(event) => {
                  if (event.key === "Enter") onSelect([item.id]);
                }}
                {...itemHandlers(item.id)}
              >
                {item.text || "Add text"}
              </div>
            );
          }

          if (item.kind === "note") {
            return (
              <div
                key={item.id}
                className={cx(
                  "mws-item",
                  "mws-note",
                  selected && "is-selected",
                )}
                style={{ left: item.x, top: item.y }}
                data-item-id={item.id}
                data-kind="note"
                role="button"
                tabIndex={0}
                aria-label={`Note: ${item.title}`}
                aria-pressed={selected}
                onKeyDown={(event) => {
                  if (event.key === "Enter") onSelect([item.id]);
                }}
                {...itemHandlers(item.id)}
              >
                <span className="mws-note-label">NOTE</span>
                <span className="mws-note-title">{item.title}</span>
                <span className="mws-note-body">{item.body}</span>
              </div>
            );
          }

          if (item.kind === "comment") {
            return (
              <div
                key={item.id}
                className={cx(
                  "mws-item",
                  "mws-comment",
                  selected && "is-selected",
                  item.resolved && "is-resolved",
                )}
                style={{ left: item.x, top: item.y }}
                data-item-id={item.id}
                data-kind="comment"
                role="button"
                tabIndex={0}
                aria-label={`Comment from ${item.author}: ${item.text}`}
                aria-pressed={selected}
                onKeyDown={(event) => {
                  if (event.key === "Enter") onSelect([item.id]);
                }}
                {...itemHandlers(item.id)}
              >
                <span className="mws-comment-head">
                  <span className="mws-comment-avatar" aria-hidden="true">
                    {initials(item.author) || "M"}
                  </span>
                  <span className="mws-comment-author">{item.author}</span>
                  {item.resolved && (
                    <span className="mws-comment-resolved">
                      <Icon name="check" size={11} />
                      Resolved
                    </span>
                  )}
                </span>
                <span className="mws-comment-text">{item.text}</span>
              </div>
            );
          }

          return null;
        })}
      </div>

      {marquee && (
        <div
          className="mws-marquee"
          style={{
            left: marquee.left,
            top: marquee.top,
            width: marquee.width,
            height: marquee.height,
          }}
          aria-hidden="true"
        />
      )}

      {isEmpty && (
        <div className="mws-empty" data-canvas-ui>
          <span className="mws-empty-pixels" aria-hidden="true">
            {Array.from({ length: 16 }).map((_, index) => (
              <i key={index} className={index % 5 === 0 ? "is-empty" : ""} />
            ))}
          </span>
          <span className="mono-label">EMPTY SHEET</span>
          <h2>Start with a component.</h2>
          <p>Place a node, or add notes and connections around it.</p>
          <button
            type="button"
            className="button button-light btn-sm"
            onClick={(event) => {
              event.stopPropagation();
              onRequestAddNode();
            }}
          >
            <Icon name="plus" size={15} />
            Add first component
          </button>
        </div>
      )}

      <div className="mws-zoom" data-canvas-ui role="group" aria-label="Canvas zoom">
        <button
          type="button"
          className="mws-zoom-btn"
          onClick={() => zoomBy(0.86)}
          aria-label="Zoom out"
          data-tip="Zoom out"
          data-tip-pos="top"
        >
          <Icon name="zoom-out" size={15} />
        </button>
        <span className="mws-zoom-value" aria-live="polite">
          {Math.round(viewport.zoom * 100)}%
        </span>
        <button
          type="button"
          className="mws-zoom-btn"
          onClick={() => zoomBy(1.16)}
          aria-label="Zoom in"
          data-tip="Zoom in"
          data-tip-pos="top"
        >
          <Icon name="zoom-in" size={15} />
        </button>
        <span className="mws-zoom-sep" aria-hidden="true" />
        <button
          type="button"
          className="mws-zoom-btn"
          onClick={fitToContent}
          aria-label="Fit to content"
          data-tip="Fit to content"
          data-tip-pos="top"
        >
          <Icon name="fit" size={15} />
        </button>
      </div>

      <Minimap
        items={items}
        viewport={viewport}
        size={size}
        onViewportChange={onViewportChange}
      />
    </div>
  );
}
