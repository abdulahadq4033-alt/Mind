"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { Icon } from "@/components/icon";
import { cx } from "@/components/ui";
import {
  createBlankTable,
  schemaToSql,
} from "@/lib/schema";
import {
  MIN_ZOOM,
  clamp,
  zoomAtPoint,
  type Rect,
} from "@/components/workspace/workspace-meta";
import type { DbSelection } from "@/components/workspace/database-inspector";
import type {
  DatabaseSchema,
  RelationCardinality,
  SchemaRelationship,
  SchemaTable,
} from "@/lib/types";
import type { CanvasViewport } from "@/lib/types";

export const DB_TABLE_WIDTH = 236;
const DB_HEADER_HEIGHT = 34;
const DB_ROW_HEIGHT = 26;
const DB_BODY_PAD = 6;
const DB_MAX_ZOOM = 2;
const DB_FIT_MIN_ZOOM = 0.25;

type Point = { x: number; y: number };

type TableInteraction = {
  mode: "table";
  pointerId: number;
  tableId: string;
  startX: number;
  startY: number;
  originX: number;
  originY: number;
  moved: boolean;
};

type PanInteraction = {
  mode: "pan";
  pointerId: number;
  startX: number;
  startY: number;
  origin: CanvasViewport;
  moved: boolean;
};

type RelationInteraction = {
  mode: "relation";
  pointerId: number;
  sourceId: string;
  startX: number;
  startY: number;
  moved: boolean;
};

type Interaction = TableInteraction | PanInteraction | RelationInteraction;

function tableHeight(table: SchemaTable): number {
  return (
    DB_HEADER_HEIGHT +
    Math.max(1, table.columns.length) * DB_ROW_HEIGHT +
    DB_BODY_PAD
  );
}

function schemaBounds(tables: SchemaTable[]): Rect | null {
  if (tables.length === 0) return null;
  const minX = Math.min(...tables.map((table) => table.x));
  const minY = Math.min(...tables.map((table) => table.y));
  const maxX = Math.max(...tables.map((table) => table.x + DB_TABLE_WIDTH));
  const maxY = Math.max(
    ...tables.map((table) => table.y + tableHeight(table)),
  );
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
}

function fitPaddings(width: number): { left: number; right: number; vertical: number } {
  // Desktop keeps clear of the left overview and the right inspector.
  if (width > 980) {
    return { left: 230, right: 348, vertical: width > 1100 ? 84 : 80 };
  }
  // Tablets keep clear of the open overview; the inspector overlays on select.
  if (width > 760) return { left: 228, right: 56, vertical: 80 };
  return { left: 32, right: 32, vertical: 80 };
}

function fitSchemaViewport(
  tables: SchemaTable[],
  width: number,
  height: number,
): CanvasViewport {
  const bounds = schemaBounds(tables);
  if (!bounds) return { x: width / 2, y: height / 2, zoom: 1 };
  const pads = fitPaddings(width);
  const availableW = Math.max(120, width - pads.left - pads.right);
  const availableH = Math.max(120, height - pads.vertical * 2);
  const zoom = clamp(
    Math.min(
      availableW / Math.max(bounds.w, 1),
      availableH / Math.max(bounds.h, 1),
    ),
    DB_FIT_MIN_ZOOM,
    1,
  );
  return {
    x: pads.left + (availableW - bounds.w * zoom) / 2 - bounds.x * zoom,
    y: pads.vertical + (availableH - bounds.h * zoom) / 2 - bounds.y * zoom,
    zoom,
  };
}

function singular(value: string): string {
  const lower = value.toLowerCase();
  if (lower.endsWith("ies")) return `${lower.slice(0, -3)}y`;
  if (lower.endsWith("ses") || lower.endsWith("xes")) return lower.slice(0, -2);
  if (lower.endsWith("s") && !lower.endsWith("ss")) return lower.slice(0, -1);
  return lower;
}

function endpointLabels(cardinality: RelationCardinality): [string, string] {
  switch (cardinality) {
    case "1:1":
      return ["1", "1"];
    case "1:N":
      return ["1", "N"];
    case "N:M":
      return ["N", "M"];
  }
}

function relationGeometry(parent: SchemaTable, child: SchemaTable) {
  const ph = tableHeight(parent);
  const ch = tableHeight(child);
  const pCenter = {
    x: parent.x + DB_TABLE_WIDTH / 2,
    y: parent.y + ph / 2,
  };
  const cCenter = {
    x: child.x + DB_TABLE_WIDTH / 2,
    y: child.y + ch / 2,
  };
  const dx = cCenter.x - pCenter.x;
  const dy = cCenter.y - pCenter.y;

  if (Math.abs(dx) >= Math.abs(dy) * 0.82) {
    const right = dx >= 0;
    const sx = right ? parent.x + DB_TABLE_WIDTH : parent.x;
    const sy = parent.y + ph / 2;
    const tx = right ? child.x : child.x + DB_TABLE_WIDTH;
    const ty = child.y + ch / 2;
    const bend = Math.max(46, Math.abs(tx - sx) * 0.38) * (right ? 1 : -1);
    return {
      d: `M ${sx} ${sy} C ${sx + bend} ${sy}, ${tx - bend} ${ty}, ${tx} ${ty}`,
      start: { x: sx + (right ? 15 : -15), y: sy - 16 },
      end: { x: tx + (right ? -15 : 15), y: ty - 16 },
    };
  }

  const down = dy >= 0;
  const sx = parent.x + DB_TABLE_WIDTH / 2;
  const sy = down ? parent.y + ph : parent.y;
  const tx = child.x + DB_TABLE_WIDTH / 2;
  const ty = down ? child.y : child.y + ch;
  const bend = Math.max(42, Math.abs(ty - sy) * 0.4) * (down ? 1 : -1);
  return {
    d: `M ${sx} ${sy} C ${sx} ${sy + bend}, ${tx} ${ty - bend}, ${tx} ${ty}`,
    start: { x: sx + 24, y: sy + (down ? 12 : -12) },
    end: { x: tx + 24, y: ty + (down ? -12 : 12) },
  };
}

function previewPath(table: SchemaTable, point: Point): string {
  const h = tableHeight(table);
  const cx = table.x + DB_TABLE_WIDTH / 2;
  const cy = table.y + h / 2;
  const dx = point.x - cx;
  const dy = point.y - cy;
  if (Math.abs(dx) >= Math.abs(dy) * 0.82) {
    const right = dx >= 0;
    const sx = right ? table.x + DB_TABLE_WIDTH : table.x;
    const sy = cy;
    const bend = Math.max(44, Math.abs(point.x - sx) * 0.36) * (right ? 1 : -1);
    return `M ${sx} ${sy} C ${sx + bend} ${sy}, ${point.x - bend} ${point.y}, ${point.x} ${point.y}`;
  }
  const down = dy >= 0;
  const sx = cx;
  const sy = down ? table.y + h : table.y;
  const bend = Math.max(40, Math.abs(point.y - sy) * 0.36) * (down ? 1 : -1);
  return `M ${sx} ${sy} C ${sx} ${sy + bend}, ${point.x} ${point.y - bend}, ${point.x} ${point.y}`;
}

function slugFile(value: string): string {
  return (
    value
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "project"
  );
}

export function DatabaseEditor({
  schema,
  projectName,
  viewport,
  needsFit,
  selection,
  canUndo,
  canRedo,
  onViewportChange,
  onFitComplete,
  onSelect,
  onChange,
  onUndo,
  onRedo,
  onToast,
}: {
  schema: DatabaseSchema;
  projectName: string;
  viewport: CanvasViewport;
  needsFit: boolean;
  selection: DbSelection;
  canUndo: boolean;
  canRedo: boolean;
  onViewportChange: (next: CanvasViewport) => void;
  onFitComplete: () => void;
  onSelect: (selection: DbSelection) => void;
  onChange: (
    updater: (schema: DatabaseSchema) => DatabaseSchema,
    historyKey?: string,
  ) => void;
  onUndo: () => void;
  onRedo: () => void;
  onToast: (message: string) => void;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const viewportRef = useRef(viewport);
  viewportRef.current = viewport;
  const interactionRef = useRef<Interaction | null>(null);
  const callbacksRef = useRef({ onViewportChange, onFitComplete, onSelect });
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [drag, setDrag] = useState<{ tableId: string; x: number; y: number } | null>(
    null,
  );
  const dragRef = useRef<{ tableId: string; x: number; y: number } | null>(null);
  const [panning, setPanning] = useState(false);
  const [relationMode, setRelationMode] = useState(false);
  const [connectFrom, setConnectFrom] = useState<string | null>(null);
  const [connectPoint, setConnectPoint] = useState<Point | null>(null);
  const [overviewOpen, setOverviewOpen] = useState(true);
  const [exportOpen, setExportOpen] = useState(false);
  const exportRef = useRef<HTMLDivElement>(null);

  const effectiveTables = useMemo(() => {
    if (!drag) return schema.tables;
    return schema.tables.map((table) =>
      table.id === drag.tableId
        ? { ...table, x: drag.x, y: drag.y }
        : table,
    );
  }, [schema.tables, drag]);

  const tableMap = useMemo(() => {
    const map = new Map<string, SchemaTable>();
    effectiveTables.forEach((table) => map.set(table.id, table));
    return map;
  }, [effectiveTables]);

  const connectTable = connectFrom ? tableMap.get(connectFrom) : null;

  useEffect(() => {
    callbacksRef.current = { onViewportChange, onFitComplete, onSelect };
  });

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

  // On narrow screens the overview starts collapsed so the canvas stays open.
  useEffect(() => {
    if (window.innerWidth <= 760) setOverviewOpen(false);
  }, []);

  // Fit on first open when the schema has no saved viewport.
  useEffect(() => {
    if (!needsFit || size.w < 2 || size.h < 2) return;
    const next = fitSchemaViewport(schema.tables, size.w, size.h);
    viewportRef.current = next;
    callbacksRef.current.onViewportChange(next);
    callbacksRef.current.onFitComplete();
  }, [needsFit, size.w, size.h, schema.tables]);

  // Wheel pan and zoom.
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const onWheel = (event: WheelEvent) => {
      if (
        event.target instanceof Element &&
        event.target.closest("[data-db-ui]")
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

  // Close the export menu on an outside press.
  useEffect(() => {
    if (!exportOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (
        event.target instanceof Node &&
        exportRef.current &&
        !exportRef.current.contains(event.target)
      ) {
        setExportOpen(false);
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [exportOpen]);

  const toWorld = useCallback((clientX: number, clientY: number): Point => {
    const rect = rootRef.current?.getBoundingClientRect();
    const current = viewportRef.current;
    return {
      x: (clientX - (rect?.left ?? 0) - current.x) / current.zoom,
      y: (clientY - (rect?.top ?? 0) - current.y) / current.zoom,
    };
  }, []);

  const zoomBy = (factor: number) => {
    const next = zoomAtPoint(
      viewportRef.current,
      size.w / 2,
      size.h / 2,
      factor,
    );
    viewportRef.current = next;
    onViewportChange(next);
  };

  const fitToScreen = useCallback(() => {
    const rect = rootRef.current?.getBoundingClientRect();
    const width = rect?.width || size.w;
    const height = rect?.height || size.h;
    if (width < 2 || height < 2) return;
    const next = fitSchemaViewport(schema.tables, width, height);
    viewportRef.current = next;
    onViewportChange(next);
  }, [schema.tables, size.h, size.w, onViewportChange]);

  const cancelRelation = useCallback(() => {
    setConnectFrom(null);
    setConnectPoint(null);
    setRelationMode(false);
  }, []);

  const completeRelation = useCallback(
    (parentId: string, childId: string) => {
      if (parentId === childId) return;
      const parent = schema.tables.find((table) => table.id === parentId);
      const child = schema.tables.find((table) => table.id === childId);
      if (!parent || !child) return;

      const existing = schema.relationships.find(
        (relationship) =>
          (relationship.parentTableId === parentId &&
            relationship.childTableId === childId) ||
          (relationship.parentTableId === childId &&
            relationship.childTableId === parentId),
      );
      if (existing) {
        cancelRelation();
        onToast("Those tables are already linked.");
        onSelect({ kind: "relationship", id: existing.id });
        return;
      }

      const guessedName = `${singular(parent.name)}_id`;
      const byName = child.columns.find(
        (column) => column.name.toLowerCase() === guessedName,
      );
      const freeFk = child.columns.find(
        (column) =>
          column.name.toLowerCase().endsWith("_id") &&
          !column.primaryKey &&
          !schema.relationships.some(
            (relationship) =>
              relationship.childTableId === child.id &&
              relationship.childColumnId === column.id,
          ),
      );
      const fkColumn = byName ?? freeFk ?? null;
      const relationship: SchemaRelationship = {
        id: `rel-${Date.now().toString(36)}-${Math.random()
          .toString(36)
          .slice(2, 6)}`,
        parentTableId: parentId,
        childTableId: childId,
        childColumnId: fkColumn?.id ?? null,
        cardinality: "1:N",
      };

      onChange((current) => ({
        tables: current.tables.map((table) =>
          table.id !== childId || !fkColumn
            ? table
            : {
                ...table,
                columns: table.columns.map((column) =>
                  column.id === fkColumn.id
                    ? { ...column, foreignKey: true }
                    : column,
                ),
              },
        ),
        relationships: [...current.relationships, relationship],
      }));
      cancelRelation();
      onSelect({ kind: "relationship", id: relationship.id });
    },
    [cancelRelation, onChange, onSelect, onToast, schema.relationships, schema.tables],
  );

  const deleteSelection = useCallback(
    (target: DbSelection) => {
      if (!target) return;
      if (target.kind === "table") {
        onChange((current) => ({
          tables: current.tables.filter((table) => table.id !== target.id),
          relationships: current.relationships.filter(
            (relationship) =>
              relationship.parentTableId !== target.id &&
              relationship.childTableId !== target.id,
          ),
        }));
      } else {
        onChange((current) => {
          const relationship = current.relationships.find(
            (entry) => entry.id === target.id,
          );
          const nextRelationships = current.relationships.filter(
            (entry) => entry.id !== target.id,
          );
          if (!relationship || !relationship.childColumnId) {
            return { ...current, relationships: nextRelationships };
          }
          const stillReferenced = nextRelationships.some(
            (entry) =>
              entry.childTableId === relationship.childTableId &&
              entry.childColumnId === relationship.childColumnId,
          );
          return {
            tables: current.tables.map((table) => {
              if (table.id !== relationship.childTableId || stillReferenced) {
                return table;
              }
              return {
                ...table,
                columns: table.columns.map((column) =>
                  column.id === relationship.childColumnId
                    ? { ...column, foreignKey: false }
                    : column,
                ),
              };
            }),
            relationships: nextRelationships,
          };
        });
      }
      onSelect(null);
    },
    [onChange, onSelect],
  );

  // Keyboard: Escape cancels, Delete removes the selected item.
  useEffect(() => {
    const isTyping = (target: EventTarget | null) =>
      target instanceof HTMLElement &&
      (target.tagName === "INPUT" ||
        target.tagName === "TEXTAREA" ||
        target.tagName === "SELECT" ||
        target.isContentEditable);
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        if (exportOpen) {
          setExportOpen(false);
          return;
        }
        if (isTyping(event.target)) return;
        if (relationMode || connectFrom) {
          cancelRelation();
          return;
        }
        if (selection) onSelect(null);
        return;
      }
      if (isTyping(event.target)) return;
      if (
        (event.key === "Delete" || event.key === "Backspace") &&
        selection
      ) {
        event.preventDefault();
        deleteSelection(selection);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    cancelRelation,
    connectFrom,
    deleteSelection,
    exportOpen,
    onSelect,
    relationMode,
    selection,
  ]);

  const addTable = () => {
    const rect = rootRef.current?.getBoundingClientRect();
    const width = rect?.width || size.w;
    const height = rect?.height || size.h;
    const current = viewportRef.current;
    const worldCenterX = (width / 2 - current.x) / current.zoom;
    const worldCenterY = (height / 2 - current.y) / current.zoom;
    const offset = (schema.tables.length % 5) * 24;
    const table = createBlankTable(
      schema,
      "table",
      Math.round(worldCenterX - DB_TABLE_WIDTH / 2 + offset),
      Math.round(worldCenterY - 70 + offset),
    );
    onChange((previous) => ({
      ...previous,
      tables: [...previous.tables, table],
    }));
    onSelect({ kind: "table", id: table.id });
  };

  const focusTable = (tableId: string) => {
    const table = tableMap.get(tableId);
    if (!table) return;
    const rect = rootRef.current?.getBoundingClientRect();
    const width = rect?.width || size.w;
    const height = rect?.height || size.h;
    const zoom = clamp(Math.max(viewportRef.current.zoom, 0.8), MIN_ZOOM, 1);
    const next: CanvasViewport = {
      x: width / 2 - (table.x + DB_TABLE_WIDTH / 2) * zoom,
      y: height / 2 - (table.y + tableHeight(table) / 2) * zoom,
      zoom,
    };
    viewportRef.current = next;
    onViewportChange(next);
    onSelect({ kind: "table", id: tableId });
  };

  const exportSql = () => {
    const sql = schemaToSql(schema);
    try {
      const blob = new Blob([sql], { type: "application/sql" });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `${slugFile(projectName)}-schema.sql`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
      setExportOpen(false);
      onToast("Schema exported as SQL.");
    } catch {
      onToast("Could not export the schema.");
    }
  };

  const copySql = async () => {
    try {
      await navigator.clipboard.writeText(schemaToSql(schema));
      setExportOpen(false);
      onToast("Schema SQL copied.");
    } catch {
      onToast("Clipboard is blocked. Download the SQL file.");
    }
  };

  const handleRootPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 && event.button !== 1) return;
    if (
      event.target instanceof Element &&
      event.target.closest("[data-db-ui], [data-db-table], [data-db-rel]")
    ) {
      return;
    }
    if (relationMode || connectFrom) {
      cancelRelation();
      return;
    }
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    setPanning(true);
    interactionRef.current = {
      mode: "pan",
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      origin: viewportRef.current,
      moved: false,
    };
  };

  const handleRootPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const interaction = interactionRef.current;
    if (!interaction) {
      if (connectFrom) setConnectPoint(toWorld(event.clientX, event.clientY));
      return;
    }
    if (interaction.pointerId !== event.pointerId) return;

    if (interaction.mode === "pan") {
      const dx = event.clientX - interaction.startX;
      const dy = event.clientY - interaction.startY;
      if (!interaction.moved && Math.hypot(dx, dy) > 3) interaction.moved = true;
      const next: CanvasViewport = {
        ...interaction.origin,
        x: interaction.origin.x + dx,
        y: interaction.origin.y + dy,
      };
      viewportRef.current = next;
      onViewportChange(next);
      return;
    }

    if (interaction.mode === "relation") {
      const dx = event.clientX - interaction.startX;
      const dy = event.clientY - interaction.startY;
      if (!interaction.moved && Math.hypot(dx, dy) > 3) {
        interaction.moved = true;
      }
      setConnectPoint(toWorld(event.clientX, event.clientY));
    }
  };

  const finishRootPointer = (event: ReactPointerEvent<HTMLDivElement>) => {
    const interaction = interactionRef.current;
    if (!interaction || interaction.pointerId !== event.pointerId) return;
    interactionRef.current = null;
    try {
      event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {
      // The pointer was already released.
    }

    if (interaction.mode === "pan") {
      setPanning(false);
      if (!interaction.moved) onSelect(null);
      return;
    }

    if (interaction.mode === "relation") {
      if (!interaction.moved) {
        setConnectPoint(toWorld(event.clientX, event.clientY));
        return;
      }
      const target = document
        .elementFromPoint(event.clientX, event.clientY)
        ?.closest<HTMLElement>("[data-db-table]");
      const targetId = target?.dataset.dbTable;
      if (targetId && targetId !== interaction.sourceId) {
        completeRelation(interaction.sourceId, targetId);
      } else {
        cancelRelation();
      }
    }
  };

  const cancelRootPointer = (event: ReactPointerEvent<HTMLDivElement>) => {
    const interaction = interactionRef.current;
    if (!interaction || interaction.pointerId !== event.pointerId) return;
    interactionRef.current = null;
    try {
      event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {
      // The pointer was already released.
    }
    if (interaction.mode === "pan") setPanning(false);
  };

  const beginPortDrag = (
    event: ReactPointerEvent<HTMLSpanElement>,
    tableId: string,
  ) => {
    if (event.button !== 0) return;
    event.stopPropagation();
    event.preventDefault();
    setRelationMode(true);
    setConnectFrom(tableId);
    const point = toWorld(event.clientX, event.clientY);
    setConnectPoint(point);
    try {
      rootRef.current?.setPointerCapture(event.pointerId);
    } catch {
      // Pointer capture is not critical for the interaction.
    }
    interactionRef.current = {
      mode: "relation",
      pointerId: event.pointerId,
      sourceId: tableId,
      startX: event.clientX,
      startY: event.clientY,
      moved: false,
    };
  };

  const handleTablePointerDown = (
    event: ReactPointerEvent<HTMLDivElement>,
    table: SchemaTable,
  ) => {
    if (event.button !== 0) return;
    if (
      event.target instanceof Element &&
      event.target.closest("[data-db-port]")
    ) {
      return;
    }

    if (relationMode || connectFrom) {
      event.stopPropagation();
      event.preventDefault();
      if (connectFrom && connectFrom !== table.id) {
        completeRelation(connectFrom, table.id);
      } else if (connectFrom === table.id) {
        cancelRelation();
      } else {
        setConnectFrom(table.id);
        setConnectPoint(toWorld(event.clientX, event.clientY));
      }
      return;
    }

    event.stopPropagation();
    event.preventDefault();
    onSelect({ kind: "table", id: table.id });
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Pointer capture is not critical for the interaction.
    }
    interactionRef.current = {
      mode: "table",
      pointerId: event.pointerId,
      tableId: table.id,
      startX: event.clientX,
      startY: event.clientY,
      originX: table.x,
      originY: table.y,
      moved: false,
    };
  };

  const handleTablePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const interaction = interactionRef.current;
    if (
      !interaction ||
      interaction.mode !== "table" ||
      interaction.pointerId !== event.pointerId
    ) {
      return;
    }
    const dx = (event.clientX - interaction.startX) / viewportRef.current.zoom;
    const dy = (event.clientY - interaction.startY) / viewportRef.current.zoom;
    if (!interaction.moved && Math.hypot(dx, dy) < 3) return;
    interaction.moved = true;
    const next = {
      tableId: interaction.tableId,
      x: Math.round(interaction.originX + dx),
      y: Math.round(interaction.originY + dy),
    };
    dragRef.current = next;
    setDrag(next);
  };

  const handleTablePointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    const interaction = interactionRef.current;
    if (
      !interaction ||
      interaction.mode !== "table" ||
      interaction.pointerId !== event.pointerId
    ) {
      return;
    }
    interactionRef.current = null;
    try {
      event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {
      // The pointer was already released.
    }
    event.stopPropagation();
    const preview = dragRef.current;
    dragRef.current = null;
    setDrag(null);
    if (interaction.moved && preview) {
      onChange((current) => ({
        ...current,
        tables: current.tables.map((table) =>
          table.id === preview.tableId
            ? { ...table, x: preview.x, y: preview.y }
            : table,
        ),
      }));
    }
  };

  const cancelTablePointer = (event: ReactPointerEvent<HTMLDivElement>) => {
    const interaction = interactionRef.current;
    if (!interaction || interaction.mode !== "table") return;
    interactionRef.current = null;
    try {
      event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {
      // The pointer was already released.
    }
    dragRef.current = null;
    setDrag(null);
  };

  const selectedTableId =
    selection?.kind === "table" ? selection.id : null;
  const selectedRelationshipId =
    selection?.kind === "relationship" ? selection.id : null;

  const relatedTableIds = useMemo(() => {
    const ids = new Set<string>();
    if (!selectedTableId) return ids;
    schema.relationships.forEach((relationship) => {
      if (relationship.parentTableId === selectedTableId) {
        ids.add(relationship.childTableId);
      }
      if (relationship.childTableId === selectedTableId) {
        ids.add(relationship.parentTableId);
      }
    });
    return ids;
  }, [schema.relationships, selectedTableId]);

  const isEmpty = schema.tables.length === 0;

  return (
    <div
      ref={rootRef}
      className={cx(
        "mws-canvas mws-db",
        panning && "is-pan",
        relationMode && "is-relation",
        drag && "is-dragging",
      )}
      data-mws-db
      role="region"
      aria-label="Database schema editor"
      onPointerDown={handleRootPointerDown}
      onPointerMove={handleRootPointerMove}
      onPointerUp={finishRootPointer}
      onPointerCancel={cancelRootPointer}
      onPointerLeave={() => {
        if (!interactionRef.current && connectFrom && !relationMode) {
          setConnectPoint(null);
        }
      }}
    >
      <div
        className="mws-canvas-grid"
        aria-hidden="true"
        style={{
          backgroundSize: `${24 * viewport.zoom}px ${24 * viewport.zoom}px`,
          backgroundPosition: `${viewport.x}px ${viewport.y}px`,
        }}
      />
      <div
        className="mws-canvas-grid is-major"
        aria-hidden="true"
        style={{
          backgroundSize: `${120 * viewport.zoom}px ${120 * viewport.zoom}px`,
          backgroundPosition: `${viewport.x}px ${viewport.y}px`,
        }}
      />

      <div
        className="mws-world mws-db-world"
        style={{
          transform: `translate(${viewport.x}px, ${viewport.y}px) scale(${viewport.zoom})`,
        }}
      >
        <svg className="mws-edges mws-db-edges" aria-hidden="true">
          {schema.relationships.map((relationship) => {
            const parent = tableMap.get(relationship.parentTableId);
            const child = tableMap.get(relationship.childTableId);
            if (!parent || !child) return null;
            const geometry = relationGeometry(parent, child);
            const [startLabel, endLabel] = endpointLabels(
              relationship.cardinality,
            );
            const active =
              selectedRelationshipId === relationship.id ||
              (selectedTableId !== null &&
                (relationship.parentTableId === selectedTableId ||
                  relationship.childTableId === selectedTableId));
            return (
              <g
                key={relationship.id}
                className={cx(
                  "mws-db-edge",
                  active && "is-active",
                  selectedRelationshipId === relationship.id && "is-selected",
                )}
                data-db-rel-group={relationship.id}
              >
                <path className="mws-db-edge-path" d={geometry.d} />
                <path
                  className="mws-db-edge-hit"
                  d={geometry.d}
                  data-db-rel={relationship.id}
                  onPointerDown={(event) => {
                    if (event.button !== 0) return;
                    event.stopPropagation();
                    event.preventDefault();
                    onSelect({ kind: "relationship", id: relationship.id });
                  }}
                />
                <g className="mws-db-edge-label">
                  <rect
                    x={geometry.start.x - 9}
                    y={geometry.start.y - 8}
                    width="18"
                    height="15"
                    rx="2"
                  />
                  <text x={geometry.start.x} y={geometry.start.y + 3}>
                    {startLabel}
                  </text>
                  <rect
                    x={geometry.end.x - 9}
                    y={geometry.end.y - 8}
                    width="18"
                    height="15"
                    rx="2"
                  />
                  <text x={geometry.end.x} y={geometry.end.y + 3}>
                    {endLabel}
                  </text>
                </g>
              </g>
            );
          })}
          {connectTable && connectPoint && (
            <path
              className="mws-db-edge-preview"
              d={previewPath(connectTable, connectPoint)}
            />
          )}
        </svg>

        {effectiveTables.map((table) => {
          const selected = selectedTableId === table.id;
          const linked = relatedTableIds.has(table.id);
          return (
            <div
              key={table.id}
              className={cx(
                "mws-db-table",
                selected && "is-selected",
                linked && "is-linked",
                connectFrom === table.id && "is-connect-source",
                drag?.tableId === table.id && "is-dragging",
              )}
              style={{ left: table.x, top: table.y, width: DB_TABLE_WIDTH }}
              data-db-table={table.id}
              role="button"
              tabIndex={0}
              aria-label={`Table ${table.name || "untitled"}, ${
                table.columns.length
              } ${table.columns.length === 1 ? "column" : "columns"}`}
              aria-pressed={selected}
              onKeyDown={(event) => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  onSelect({ kind: "table", id: table.id });
                }
              }}
              onPointerDown={(event) => handleTablePointerDown(event, table)}
              onPointerMove={handleTablePointerMove}
              onPointerUp={handleTablePointerUp}
              onPointerCancel={cancelTablePointer}
            >
              <div className="mws-db-table-head">
                <span className="mws-db-table-ico" aria-hidden="true">
                  <Icon name="database" size={12} />
                </span>
                <span className="mws-db-table-name">
                  {table.name || "untitled"}
                </span>
                <span className="mws-db-table-count">
                  {table.columns.length}
                </span>
              </div>
              <ul className="mws-db-cols">
                {table.columns.map((column) => (
                  <li
                    key={column.id}
                    className={cx(
                      "mws-db-col",
                      column.primaryKey && "is-pk",
                      column.foreignKey && "is-fk",
                    )}
                  >
                    <span className="mws-db-col-ico" aria-hidden="true">
                      {column.primaryKey ? (
                        <Icon name="key" size={11} />
                      ) : column.foreignKey ? (
                        <Icon name="relation" size={11} />
                      ) : null}
                    </span>
                    <span className="mws-db-col-name">
                      {column.name || "(unnamed)"}
                    </span>
                    {column.primaryKey && (
                      <span className="mws-db-col-flag">PK</span>
                    )}
                    {column.foreignKey && !column.primaryKey && (
                      <span className="mws-db-col-flag is-fk">FK</span>
                    )}
                    <span className="mws-db-col-type">{column.type}</span>
                  </li>
                ))}
              </ul>
              {table.columns.length === 0 && (
                <div className="mws-db-table-empty">No columns</div>
              )}
              <span
                className="mws-db-port"
                data-db-port={table.id}
                aria-hidden="true"
                onPointerDown={(event) => beginPortDrag(event, table.id)}
              />
            </div>
          );
        })}
      </div>

      {isEmpty && (
        <div className="mws-db-empty" data-db-ui>
          <span className="mws-db-empty-ico" aria-hidden="true">
            <Icon name="database" size={22} />
          </span>
          <span className="mono-label">EMPTY SCHEMA</span>
          <h2>Design your data model.</h2>
          <p>Add a table to start the entity diagram.</p>
          <button
            type="button"
            className="button button-light btn-sm"
            onClick={(event) => {
              event.stopPropagation();
              addTable();
            }}
          >
            <Icon name="plus" size={15} />
            Add first table
          </button>
        </div>
      )}

      <div
        className="mws-db-toolbar"
        data-db-ui
        role="toolbar"
        aria-label="Database tools"
      >
        <button
          type="button"
          className="mws-db-tool"
          onClick={addTable}
          aria-label="Add table"
          data-tip="Add table"
          data-tip-pos="bottom"
          data-db-action="add-table"
        >
          <Icon name="plus" size={16} />
        </button>
        <button
          type="button"
          className={cx("mws-db-tool", relationMode && "is-active")}
          onClick={() => {
            if (relationMode) cancelRelation();
            else {
              setRelationMode(true);
              setConnectPoint(null);
            }
          }}
          aria-label="Create relationship"
          aria-pressed={relationMode}
          data-tip="Create relationship"
          data-tip-pos="bottom"
          data-db-action="relate"
        >
          <Icon name="relation" size={16} />
        </button>
        <span className="mws-db-tool-sep" aria-hidden="true" />
        <button
          type="button"
          className="mws-db-tool"
          onClick={onUndo}
          disabled={!canUndo}
          aria-label="Undo"
          data-tip="Undo (Ctrl+Z)"
          data-tip-pos="bottom"
          data-db-action="undo"
        >
          <Icon name="undo" size={16} />
        </button>
        <button
          type="button"
          className="mws-db-tool"
          onClick={onRedo}
          disabled={!canRedo}
          aria-label="Redo"
          data-tip="Redo (Shift+Ctrl+Z)"
          data-tip-pos="bottom"
          data-db-action="redo"
        >
          <Icon name="redo" size={16} />
        </button>
        <span className="mws-db-tool-sep" aria-hidden="true" />
        <button
          type="button"
          className="mws-db-tool"
          onClick={() => zoomBy(0.86)}
          aria-label="Zoom out"
          data-tip="Zoom out"
          data-tip-pos="bottom"
          data-db-action="zoom-out"
        >
          <Icon name="zoom-out" size={16} />
        </button>
        <span className="mws-db-zoom" aria-live="polite">
          {Math.round(viewport.zoom * 100)}%
        </span>
        <button
          type="button"
          className="mws-db-tool"
          onClick={() => zoomBy(1.16)}
          aria-label="Zoom in"
          data-tip="Zoom in"
          data-tip-pos="bottom"
          data-db-action="zoom-in"
        >
          <Icon name="zoom-in" size={16} />
        </button>
        <button
          type="button"
          className="mws-db-tool"
          onClick={fitToScreen}
          aria-label="Fit to screen"
          data-tip="Fit to screen"
          data-tip-pos="bottom"
          data-db-action="fit"
        >
          <Icon name="fit" size={16} />
        </button>
        <span className="mws-db-tool-sep" aria-hidden="true" />
        <div className="mws-db-export" ref={exportRef}>
          <button
            type="button"
            className={cx("mws-db-tool", exportOpen && "is-active")}
            onClick={() => setExportOpen((open) => !open)}
            aria-label="Export schema"
            aria-haspopup="menu"
            aria-expanded={exportOpen}
            data-tip="Export schema"
            data-tip-pos="bottom"
            data-db-action="export"
          >
            <Icon name="download" size={16} />
          </button>
          {exportOpen && (
            <div className="mws-db-export-pop" role="menu" aria-label="Export schema">
              <button type="button" role="menuitem" onClick={exportSql}>
                <Icon name="download" size={14} />
                Download SQL
              </button>
              <button type="button" role="menuitem" onClick={() => void copySql()}>
                <Icon name="copy" size={14} />
                Copy SQL
              </button>
            </div>
          )}
        </div>
      </div>

      {overviewOpen ? (
        <aside
          className="mws-db-overview"
          data-db-ui
          aria-label="Schema overview"
        >
          <div className="mws-db-overview-head">
            <span className="mono-label">SCHEMA</span>
            <span className="mws-db-overview-meta">
              {schema.tables.length}{" "}
              {schema.tables.length === 1 ? "table" : "tables"}
            </span>
            <button
              type="button"
              className="mws-db-overview-toggle"
              onClick={() => setOverviewOpen(false)}
              aria-label="Hide schema overview"
              data-tip="Hide overview"
              data-tip-pos="right"
            >
              <Icon name="chevron-left" size={13} />
            </button>
          </div>
          {schema.tables.length === 0 ? (
            <p className="mws-db-overview-empty">No tables yet.</p>
          ) : (
            <ul className="mws-db-overview-list">
              {schema.tables.map((table) => (
                <li key={table.id}>
                  <button
                    type="button"
                    className={cx(
                      "mws-db-overview-item",
                      selectedTableId === table.id && "is-active",
                    )}
                    onClick={() => focusTable(table.id)}
                  >
                    <Icon name="database" size={12} />
                    <span>{table.name || "untitled"}</span>
                    <i>{table.columns.length}</i>
                  </button>
                </li>
              ))}
            </ul>
          )}
          <div className="mws-db-overview-foot">
            {schema.relationships.length}{" "}
            {schema.relationships.length === 1
              ? "relationship"
              : "relationships"}
          </div>
        </aside>
      ) : (
        <button
          type="button"
          className="mws-db-overview-open"
          data-db-ui
          onClick={() => setOverviewOpen(true)}
          aria-label="Show schema overview"
        >
          <Icon name="database" size={14} />
          Schema
        </button>
      )}

      <DbMinimap
        tables={effectiveTables}
        viewport={viewport}
        size={size}
        onViewportChange={(next) => {
          viewportRef.current = next;
          onViewportChange(next);
        }}
      />
    </div>
  );
}

function DbMinimap({
  tables,
  viewport,
  size,
  onViewportChange,
}: {
  tables: SchemaTable[];
  viewport: CanvasViewport;
  size: { w: number; h: number };
  onViewportChange: (next: CanvasViewport) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const draggingRef = useRef(false);
  const MAP_W = 164;
  const MAP_H = 96;
  const PAD = 7;

  const content = schemaBounds(tables) ?? {
    x: -400,
    y: -300,
    w: 800,
    h: 600,
  };
  const marginX = Math.max(140, content.w * 0.22);
  const marginY = Math.max(120, content.h * 0.22);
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

  const viewLeft = (-viewport.x / viewport.zoom) * scale + originX;
  const viewTop = (-viewport.y / viewport.zoom) * scale + originY;
  const viewW = clamp((size.w / viewport.zoom) * scale, 6, MAP_W);
  const viewH = clamp((size.h / viewport.zoom) * scale, 6, MAP_H);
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

  return (
    <div
      ref={ref}
      className="mws-minimap mws-db-minimap"
      data-db-ui
      role="group"
      aria-label="Schema minimap. Click to move the view."
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        event.preventDefault();
        event.stopPropagation();
        draggingRef.current = true;
        event.currentTarget.setPointerCapture(event.pointerId);
        jump(event.clientX, event.clientY);
      }}
      onPointerMove={(event) => {
        if (draggingRef.current) jump(event.clientX, event.clientY);
      }}
      onPointerUp={(event) => {
        draggingRef.current = false;
        try {
          event.currentTarget.releasePointerCapture(event.pointerId);
        } catch {
          // The pointer was already released.
        }
      }}
      onPointerCancel={() => {
        draggingRef.current = false;
      }}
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
          {tables.map((table) => {
            const x = table.x * scale + originX;
            const y = table.y * scale + originY;
            const w = Math.max(5, DB_TABLE_WIDTH * scale);
            const h = Math.max(3, tableHeight(table) * scale);
            return (
              <rect
                key={table.id}
                className="mws-minimap-node"
                x={x}
                y={y}
                width={w}
                height={h}
              />
            );
          })}
        </svg>
      </div>
    </div>
  );
}
