import type { IconName } from "@/components/icon";
import type {
  CanvasItem,
  CanvasTool,
  CanvasViewport,
  NodeType,
  WorkspaceView,
} from "@/lib/types";

export const NODE_WIDTH = 188;
export const NODE_HEIGHT = 84;
export const MIN_ZOOM = 0.35;
export const MAX_ZOOM = 2;

export type NodeTypeMeta = {
  type: NodeType;
  label: string;
  short: string;
  icon: IconName;
  description: string;
};

export const NODE_TYPES: NodeTypeMeta[] = [
  {
    type: "frontend",
    label: "Frontend",
    short: "Client",
    icon: "layout",
    description: "Web or mobile surface.",
  },
  {
    type: "backend",
    label: "Backend",
    short: "Service",
    icon: "server",
    description: "Domain logic and services.",
  },
  {
    type: "database",
    label: "Database",
    short: "Data",
    icon: "database",
    description: "Persistent stores and indexes.",
  },
  {
    type: "auth",
    label: "Authentication",
    short: "Identity",
    icon: "shield",
    description: "Identity, sessions, and access.",
  },
  {
    type: "api",
    label: "API",
    short: "Contract",
    icon: "plug",
    description: "Public or internal contracts.",
  },
  {
    type: "infra",
    label: "Infrastructure",
    short: "Infra",
    icon: "cloud",
    description: "Runtime, queue, cache, or edge.",
  },
  {
    type: "external",
    label: "External service",
    short: "External",
    icon: "globe",
    description: "A third-party dependency.",
  },
  {
    type: "ai",
    label: "AI / ML",
    short: "Intelligence",
    icon: "spark",
    description: "Models, retrieval, or orchestration.",
  },
];

export const NODE_META = Object.fromEntries(
  NODE_TYPES.map((meta) => [meta.type, meta]),
) as Record<NodeType, NodeTypeMeta>;

export const NODE_DEFAULTS: Record<
  NodeType,
  { name: string; description: string }
> = {
  frontend: { name: "Frontend app", description: "Describe the client surface." },
  backend: { name: "Backend service", description: "Describe the domain logic." },
  database: { name: "Database", description: "Describe what this store owns." },
  auth: { name: "Identity", description: "Describe sessions and access rules." },
  api: { name: "API layer", description: "Describe the public contract." },
  infra: { name: "Infrastructure", description: "Describe runtime and delivery." },
  external: { name: "External service", description: "Describe the dependency." },
  ai: { name: "AI service", description: "Describe the model or retrieval step." },
};

export const TOOLBAR_ITEMS: Array<{
  tool: CanvasTool;
  label: string;
  icon: IconName;
  shortcut?: string;
  palette?: boolean;
}> = [
  { tool: "select", label: "Select", icon: "cursor", shortcut: "V" },
  { tool: "pan", label: "Pan", icon: "hand", shortcut: "H" },
  { tool: "add", label: "Add node", icon: "box", shortcut: "A", palette: true },
  { tool: "connect", label: "Connect components", icon: "link", shortcut: "C" },
  { tool: "text", label: "Text", icon: "type", shortcut: "T" },
  { tool: "note", label: "Notes", icon: "note", shortcut: "N" },
  { tool: "group", label: "Groups", icon: "group", shortcut: "G" },
  { tool: "comment", label: "Comments", icon: "comment", shortcut: "M" },
];

export const VIEW_ITEMS: Array<{
  id: WorkspaceView;
  label: string;
  icon: IconName;
}> = [
  { id: "architecture", label: "Architecture", icon: "layers" },
  { id: "database", label: "Database", icon: "database" },
  { id: "apis", label: "APIs", icon: "plug" },
  { id: "security", label: "Security", icon: "shield" },
  { id: "infrastructure", label: "Infrastructure", icon: "cloud" },
  { id: "documentation", label: "Documentation", icon: "book" },
];

const ALL_NODE_TYPES = NODE_TYPES.map((meta) => meta.type);

export const VIEW_NODE_TYPES: Record<WorkspaceView, NodeType[]> = {
  architecture: ALL_NODE_TYPES,
  database: ["database", "backend", "auth"],
  apis: ["api", "frontend", "backend", "external"],
  security: ["auth", "api", "infra", "database"],
  infrastructure: ["infra", "database", "external", "ai"],
  documentation: [],
  ai: ["ai", "backend", "database", "external"],
  auth: ["auth", "api", "backend", "frontend"],
  frontend: ["frontend", "api", "backend"],
  testing: ["infra", "backend", "ai"],
  integrations: ["external", "api", "backend"],
  monitoring: ["infra", "backend", "database"],
  custom: ALL_NODE_TYPES,
};

export const VIEW_LABELS: Record<WorkspaceView, string> = {
  architecture: "Architecture",
  database: "Database",
  apis: "APIs",
  security: "Security",
  infrastructure: "Infrastructure",
  documentation: "Documentation",
  ai: "AI / ML",
  auth: "Authentication",
  frontend: "Frontend",
  testing: "Testing",
  integrations: "Integrations",
  monitoring: "Monitoring",
  custom: "Custom",
};

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export type Rect = { x: number; y: number; w: number; h: number };

export function itemBounds(item: CanvasItem): Rect {
  switch (item.kind) {
    case "node":
      return { x: item.x, y: item.y, w: NODE_WIDTH, h: NODE_HEIGHT };
    case "text":
      return {
        x: item.x,
        y: item.y,
        w: item.w,
        h: Math.max(46, 24 + Math.ceil(item.text.length / 30) * 25),
      };
    case "note":
      return { x: item.x, y: item.y, w: 224, h: 132 };
    case "comment":
      return { x: item.x, y: item.y, w: 208, h: 96 };
    case "group":
      return { x: item.x, y: item.y, w: item.w, h: item.h };
  }
}

export function getBounds(items: CanvasItem[]): Rect | null {
  if (items.length === 0) return null;
  const boxes = items.map(itemBounds);
  const minX = Math.min(...boxes.map((box) => box.x));
  const minY = Math.min(...boxes.map((box) => box.y));
  const maxX = Math.max(...boxes.map((box) => box.x + box.w));
  const maxY = Math.max(...boxes.map((box) => box.y + box.h));
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
}

export function fitViewport(
  items: CanvasItem[],
  width: number,
  height: number,
  padding = 72,
): CanvasViewport {
  const bounds = getBounds(items);
  if (!bounds) {
    return { x: width / 2, y: height / 2, zoom: 1 };
  }
  const availableW = Math.max(160, width - padding * 2);
  const availableH = Math.max(160, height - padding * 2);
  // Fit may zoom out further than manual zoom so wide graphs fit small screens.
  const zoom = clamp(
    Math.min(availableW / Math.max(bounds.w, 1), availableH / Math.max(bounds.h, 1)),
    0.2,
    1,
  );
  return {
    x: (width - bounds.w * zoom) / 2 - bounds.x * zoom,
    y: (height - bounds.h * zoom) / 2 - bounds.y * zoom,
    zoom,
  };
}

export function zoomAtPoint(
  viewport: CanvasViewport,
  px: number,
  py: number,
  factor: number,
): CanvasViewport {
  const zoom = clamp(viewport.zoom * factor, MIN_ZOOM, MAX_ZOOM);
  if (zoom === viewport.zoom) return viewport;
  const worldX = (px - viewport.x) / viewport.zoom;
  const worldY = (py - viewport.y) / viewport.zoom;
  return {
    zoom,
    x: px - worldX * zoom,
    y: py - worldY * zoom,
  };
}

export function toolHint(tool: CanvasTool, addType?: NodeType): string {
  switch (tool) {
    case "pan":
      return "Drag to move around the canvas.";
    case "add":
      return `Click the canvas to place a ${addType ? NODE_META[addType].label : "node"}.`;
    case "connect":
      return "Select a source component, then a target.";
    case "text":
      return "Click the canvas to place a text block.";
    case "note":
      return "Click the canvas to place a note.";
    case "group":
      return "Click the canvas to place a group frame.";
    case "comment":
      return "Click the canvas to place a comment pin.";
    default:
      return "";
  }
}

export function connectionActivity(types: NodeType[]): "architecture" | "schema" | "security" {
  if (types.includes("database")) return "schema";
  if (types.includes("auth")) return "security";
  return "architecture";
}
