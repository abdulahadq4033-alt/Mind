"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent, type PointerEvent as ReactPointerEvent } from "react";
import { Icon, type IconName } from "@/components/icon";
import { cx } from "@/components/ui";
import { useAuth } from "@/lib/auth-context";
import {
  infrastructureService,
  type InfraBlueprint,
  type InfraConnection,
  type InfraResource,
} from "@/lib/infrastructure-service";
import type { Project } from "@/lib/types";

type NodePoint = { x: number; y: number };

type PaletteItem = {
  type: string;
  label: string;
  layer: string;
  icon: IconName;
  provider: string;
  description: string;
  config: Record<string, unknown>;
  env: string[];
  security: string;
};

type PaletteGroup = { id: string; label: string; layer: string; items: PaletteItem[] };

const PALETTE: PaletteGroup[] = [
  {
    id: "application",
    label: "Application",
    layer: "application",
    items: [
      { type: "frontend_hosting", label: "Web frontend", layer: "application", icon: "layout", provider: "Node / Static CDN", description: "Hosts the client application.", config: { port: 3000 }, env: ["NEXT_PUBLIC_API_URL"], security: "No server-side secrets in the client bundle." },
      { type: "backend_server", label: "API service", layer: "application", icon: "server", provider: "Docker", description: "Runs the application API.", config: { port: 8000, healthcheck: "/health" }, env: ["DATABASE_URL"], security: "Run as a non-root user and validate inputs." },
      { type: "worker", label: "Background worker", layer: "application", icon: "rotate-ccw", provider: "Docker", description: "Processes asynchronous jobs.", config: { concurrency: 4 }, env: ["QUEUE_URL"], security: "Limit job payload size and retry count." },
    ],
  },
  {
    id: "compute",
    label: "Compute",
    layer: "compute",
    items: [
      { type: "docker_container", label: "Container", layer: "compute", icon: "box", provider: "Docker", description: "Generic container runtime.", config: { restart: "unless-stopped" }, env: [], security: "Use read-only filesystems where possible." },
      { type: "vm", label: "Virtual machine", layer: "compute", icon: "server", provider: "Cloud VM", description: "General purpose compute instance.", config: { cpu: 2, memory_gb: 4 }, env: [], security: "Restrict SSH access and patch the image." },
      { type: "serverless", label: "Serverless function", layer: "compute", icon: "spark", provider: "Functions", description: "Event-driven function runtime.", config: { timeout_s: 30 }, env: [], security: "Use least-privilege execution roles." },
    ],
  },
  {
    id: "data",
    label: "Data",
    layer: "data",
    items: [
      { type: "database_server", label: "PostgreSQL", layer: "data", icon: "database", provider: "PostgreSQL 17", description: "Relational database.", config: { port: 5432, persistent_volume: true }, env: ["DATABASE_URL"], security: "Private network only; encrypt at rest." },
      { type: "redis_cache", label: "Redis cache", layer: "data", icon: "database", provider: "Redis 7", description: "In-memory cache and queues.", config: { port: 6379 }, env: ["REDIS_URL"], security: "Require password authentication." },
      { type: "object_storage", label: "Object storage", layer: "data", icon: "folder", provider: "S3-compatible", description: "Stores files and artifacts.", config: { bucket: "project-assets" }, env: ["STORAGE_BUCKET", "STORAGE_SECRET_KEY"], security: "Keep buckets private; sign access URLs." },
      { type: "message_queue", label: "Message queue", layer: "data", icon: "relation", provider: "Queue", description: "Delivers events between services.", config: { durable: true }, env: ["QUEUE_URL"], security: "Authenticate producers and consumers." },
    ],
  },
  {
    id: "networking",
    label: "Networking",
    layer: "networking",
    items: [
      { type: "reverse_proxy", label: "Reverse proxy", layer: "networking", icon: "link", provider: "Nginx", description: "Terminates TLS and routes traffic.", config: { listen: 443 }, env: ["ALLOWED_ORIGINS"], security: "Enforce TLS and request size limits." },
      { type: "load_balancer", label: "Load balancer", layer: "networking", icon: "relation", provider: "Managed LB", description: "Distributes inbound traffic.", config: { port: 443, healthcheck: "/health" }, env: [], security: "Terminate TLS 1.3 only." },
      { type: "firewall", label: "Firewall / WAF", layer: "networking", icon: "shield", provider: "Managed WAF", description: "Filters inbound traffic.", config: { rules: "managed" }, env: [], security: "Log and alert on blocked requests." },
      { type: "frontend_hosting", label: "CDN / edge hosting", layer: "networking", icon: "globe", provider: "Cloudflare / Vercel", description: "Serves cached static content.", config: { cache: "immutable-assets" }, env: ["NEXT_PUBLIC_SITE_URL"], security: "Set HSTS and content security headers." },
    ],
  },
  {
    id: "storage",
    label: "Storage",
    layer: "storage",
    items: [
      { type: "volume", label: "Persistent volume", layer: "storage", icon: "box", provider: "Block storage", description: "Persistent disk for stateful services.", config: { size_gb: 20, encrypted: true }, env: [], security: "Enable encryption and scheduled snapshots." },
      { type: "backup", label: "Backup job", layer: "storage", icon: "database", provider: "Snapshot scheduler", description: "Periodic backup and retention.", config: { schedule: "daily", retention_days: 14 }, env: [], security: "Store backups in a separate account or bucket." },
    ],
  },
  {
    id: "deployment",
    label: "CI/CD & deploy",
    layer: "deployment",
    items: [
      { type: "cicd_runner", label: "CI runner", layer: "deployment", icon: "arrow-right", provider: "GitHub Actions", description: "Builds and tests changes.", config: { triggers: ["push", "pull_request"] }, env: [], security: "Use short-lived OIDC deploy credentials." },
      { type: "registry", label: "Image registry", layer: "deployment", icon: "layers", provider: "Container registry", description: "Stores signed container images.", config: { scan_on_push: true }, env: [], security: "Require image signing and scan results." },
    ],
  },
  {
    id: "monitoring",
    label: "Monitoring & security",
    layer: "monitoring",
    items: [
      { type: "monitoring", label: "Metrics & alerts", layer: "monitoring", icon: "eye", provider: "Observability stack", description: "Collects metrics and alerts.", config: { retention_days: 30 }, env: ["ALERT_WEBHOOK"], security: "Keep alert webhooks private." },
      { type: "logging", label: "Log aggregation", layer: "monitoring", icon: "note", provider: "Log store", description: "Collects structured logs.", config: { retention_days: 30 }, env: [], security: "Redact secrets before logging." },
      { type: "secrets_manager", label: "Secrets manager", layer: "monitoring", icon: "key", provider: "Vault", description: "Central storage for secrets.", config: { rotation_days: 90 }, env: [], security: "Restrict read access to named service identities." },
    ],
  },
];

const PALETTE_BY_TYPE = new Map<string, PaletteItem>();
for (const group of PALETTE) for (const item of group.items) PALETTE_BY_TYPE.set(item.type, item);

const VIEWS = [
  { id: "all", label: "All Topology" },
  { id: "application", label: "Application" },
  { id: "compute", label: "Compute" },
  { id: "data", label: "Data" },
  { id: "networking", label: "Networking" },
  { id: "deployment", label: "CI/CD & Deploy" },
] as const;

const LAYER_VIEWS: Record<string, string> = {
  all: "all",
  application: "application",
  compute: "compute",
  data: "data",
  networking: "networking",
  deployment: "deployment",
  storage: "data",
  monitoring: "compute",
  external: "networking",
};

const NODE_W = 204;
const NODE_H = 78;
const GRID = 16;

const TYPE_ICONS: Record<string, IconName> = {
  frontend_hosting: "layout",
  backend_server: "server",
  worker: "rotate-ccw",
  docker_container: "box",
  vm: "server",
  serverless: "spark",
  database_server: "database",
  redis_cache: "database",
  object_storage: "folder",
  message_queue: "relation",
  reverse_proxy: "link",
  load_balancer: "relation",
  firewall: "shield",
  volume: "box",
  backup: "database",
  cicd_runner: "arrow-right",
  registry: "layers",
  monitoring: "eye",
  logging: "note",
  secrets_manager: "key",
};

function snap(value: number) {
  return Math.round(value / GRID) * GRID;
}

function defaultPosition(resource: InfraResource, index: number): NodePoint {
  if (resource.position_2d && Number.isFinite(resource.position_2d.x) && Number.isFinite(resource.position_2d.y)) {
    return { x: resource.position_2d.x, y: resource.position_2d.y };
  }
  const cols: Record<string, number> = {
    networking: 0,
    application: 1,
    compute: 1,
    data: 2,
    storage: 2,
    deployment: 0,
    monitoring: 3,
    external: 3,
  };
  const col = cols[resource.layer] ?? 1;
  const sameCol = index % 4;
  return { x: 80 + col * 280, y: 100 + sameCol * 130 + (index > 3 ? 20 : 0) };
}

function positionOf(resource: InfraResource, index: number): NodePoint {
  return defaultPosition(resource, index);
}

function autoLayout(resources: InfraResource[]): InfraResource[] {
  const order = ["networking", "deployment", "application", "compute", "data", "storage", "monitoring", "external"];
  const byLayer = new Map<string, InfraResource[]>();
  for (const resource of resources) {
    const layer = resource.layer || "application";
    const list = byLayer.get(layer) ?? [];
    list.push(resource);
    byLayer.set(layer, list);
  }
  const windows = new Map<number, number>();
  return resources.map((resource) => {
    const layer = resource.layer || "application";
    const col = order.indexOf(layer);
    const columnIndex = col === -1 ? 1 : col;
    const row = windows.get(columnIndex) ?? 0;
    windows.set(columnIndex, row + 1);
    return { ...resource, position_2d: { x: 80 + columnIndex * 280, y: 90 + row * 120 } };
  });
}

function maskEnv(name: string) {
  return `${name}=••••••••`;
}

function computeValidation(resources: InfraResource[], connections: InfraConnection[], analysis?: InfraBlueprint["analysis"]) {
  const issues: Array<{ severity: "error" | "warn"; text: string }> = [];
  const ids = new Set(resources.map((resource) => resource.id));
  if (resources.length === 0) issues.push({ severity: "error", text: "Topology has no resources." });
  for (const resource of resources) {
    const degree = connections.filter((conn) => conn.source === resource.id || conn.target === resource.id).length;
    if (degree === 0 && resources.length > 1) {
      issues.push({ severity: "warn", text: `${resource.name} has no connections.` });
    }
    if (resource.layer === "networking" && !connections.some((conn) => conn.source === resource.id)) {
      issues.push({ severity: "warn", text: `${resource.name} has no outbound route.` });
    }
    for (const conn of connections) {
      if (!ids.has(conn.source) || !ids.has(conn.target)) {
        issues.push({ severity: "error", text: "A connection points to a missing resource." });
      }
    }
  }
  for (const cycle of analysis?.cycles ?? []) {
    if (cycle.length > 0) issues.push({ severity: "warn", text: `Dependency cycle: ${cycle.join(" → ")}.` });
  }
  for (const spof of analysis?.single_points_of_failure ?? []) {
    issues.push({ severity: "warn", text: `${spof.name} is a single point of failure (${spof.in_degree} inbound).` });
  }
  return Array.from(new Map(issues.map((issue) => [issue.text, issue])).values());
}

function exportSvg(resources: InfraResource[], connections: InfraConnection[]): string {
  const points = resources.map((r, i) => ({ r, p: positionOf(r, i) }));
  const maxX = Math.max(400, ...points.map(({ p }) => p.x + NODE_W + 80));
  const maxY = Math.max(300, ...points.map(({ p }) => p.y + NODE_H + 80));
  const byId = new Map(points.map((entry) => [entry.r.id, entry]));
  const esc = (value: string) => value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const lines = connections.map((conn) => {
    const from = byId.get(conn.source);
    const to = byId.get(conn.target);
    if (!from || !to) return "";
    const x1 = from.p.x + NODE_W;
    const y1 = from.p.y + NODE_H / 2;
    const x2 = to.p.x;
    const y2 = to.p.y + NODE_H / 2;
    const mid = (x1 + x2) / 2;
    return `<path d="M ${x1} ${y1} C ${mid} ${y1}, ${mid} ${y2}, ${x2} ${y2}" fill="none" stroke="#8a8983" stroke-width="1.5" marker-end="url(#arrow)" /><text x="${(x1 + x2) / 2}" y="${(y1 + y2) / 2 - 6}" fill="#9c9b95" font-size="10" font-family="monospace">${esc(conn.protocol)}${conn.port ? ` :${conn.port}` : ""}</text>`;
  });
  const boxes = points.map(({ r, p }) => `<g><rect x="${p.x}" y="${p.y}" width="${NODE_W}" height="${NODE_H}" rx="4" fill="#111110" stroke="#2a2a28" /><text x="${p.x + 14}" y="${p.y + 26}" fill="#f2f0ea" font-size="13" font-family="sans-serif">${esc(r.name)}</text><text x="${p.x + 14}" y="${p.y + 46}" fill="#9c9b95" font-size="10" font-family="monospace">${esc(r.resource_type)}</text><text x="${p.x + 14}" y="${p.y + 64}" fill="#777671" font-size="10">${esc(r.provider)}</text></g>`);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${maxX}" height="${maxY}" viewBox="0 0 ${maxX} ${maxY}"><defs><marker id="arrow" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 z" fill="#8a8983"/></marker></defs><rect width="100%" height="100%" fill="#080808"/>${lines.join("")}${boxes.join("")}</svg>`;
}

type Snapshot = { resources: InfraResource[]; connections: InfraConnection[] };

export function InfrastructureWorkspace({
  project,
  onToast,
}: {
  project: Project;
  onToast: (msg: string) => void;
}) {
  const { user } = useAuth();
  const canvasRef = useRef<HTMLDivElement>(null);

  const [blueprint, setBlueprint] = useState<InfraBlueprint | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [view, setView] = useState<string>("all");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [connecting, setConnecting] = useState<{ from: string; x: number; y: number } | null>(null);
  const [connectMode, setConnectMode] = useState<string | null>(null);
  const [snapEnabled, setSnapEnabled] = useState(true);
  const [viewport, setViewport] = useState({ x: 70, y: 50, zoom: 0.9 });
  const [query, setQuery] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [historyCounts, setHistoryCounts] = useState({ undo: 0, redo: 0 });
  const historyRef = useRef<{ past: Snapshot[]; future: Snapshot[] }>({ past: [], future: [] });
  const [notice, setNotice] = useState<{ tone: "ok" | "warn" | "error"; text: string } | null>(null);
  const [composeOpen, setComposeOpen] = useState(false);
  const [composeInput, setComposeInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [iacOutput, setIacOutput] = useState<{ target: string; content: string } | null>(null);
  const [jsonDraft, setJsonDraft] = useState("");
  const [jsonError, setJsonError] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const dragRef = useRef<{ ids: string[]; startX: number; startY: number; origins: Map<string, NodePoint>; moved: boolean } | null>(null);
  const panRef = useRef<{ startX: number; startY: number; originX: number; originY: number } | null>(null);
  const viewportRef = useRef(viewport);
  viewportRef.current = viewport;
  const blueprintRef = useRef<InfraBlueprint | null>(null);
  blueprintRef.current = blueprint;
  const saveSeq = useRef(0);

  const load = useCallback(async () => {
    if (!user?.id) return;
    setLoading(true);
    setError("");
    try {
      const bp = await infrastructureService.getBlueprint(user.id, project.id);
      setBlueprint(bp);
      historyRef.current = { past: [], future: [] };
      setHistoryCounts({ undo: 0, redo: 0 });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load the infrastructure blueprint.");
    } finally {
      setLoading(false);
    }
  }, [project.id, user?.id]);

  useEffect(() => {
    void load();
  }, [load]);

  const resources = blueprint?.resources ?? [];
  const connections = blueprint?.connections ?? [];

  const selected = useMemo(
    () => (selectedIds.length === 1 ? resources.find((r) => r.id === selectedIds[0]) ?? null : null),
    [resources, selectedIds],
  );

  const visibleResources = useMemo(
    () => resources.filter((r) => view === "all" || LAYER_VIEWS[r.layer] === view),
    [resources, view],
  );
  const visibleIds = useMemo(() => new Set(visibleResources.map((r) => r.id)), [visibleResources]);
  const searchNorm = query.trim().toLowerCase();
  const matchingIds = useMemo(() => {
    if (!searchNorm) return new Set<string>();
    return new Set(
      resources
        .filter((r) => `${r.name} ${r.resource_type} ${r.provider} ${r.layer}`.toLowerCase().includes(searchNorm))
        .map((r) => r.id),
    );
  }, [resources, searchNorm]);

  const positions = useMemo(() => {
    const map = new Map<string, NodePoint>();
    resources.forEach((resource, index) => map.set(resource.id, positionOf(resource, index)));
    return map;
  }, [resources]);

  const visibleConnections = useMemo(
    () => connections.filter((conn) => visibleIds.has(conn.source) && visibleIds.has(conn.target)),
    [connections, visibleIds],
  );

  const groups = useMemo(() => {
    const map = new Map<string, InfraResource[]>();
    for (const resource of visibleResources) {
      const group = typeof resource.group === "string" ? resource.group : "";
      if (!group) continue;
      map.set(group, [...(map.get(group) ?? []), resource]);
    }
    return map;
  }, [visibleResources]);

  const validation = useMemo(
    () => computeValidation(resources, connections, blueprint?.analysis),
    [blueprint?.analysis, connections, resources],
  );

  const persist = useCallback(
    async (nextResources: InfraResource[], nextConnections: InfraConnection[], message?: string) => {
      if (!user?.id || !blueprintRef.current) return;
      const seq = ++saveSeq.current;
      setSaving(true);
      setSaveError("");
      try {
        const updated = await infrastructureService.saveBlueprint(user.id, project.id, nextResources, nextConnections);
        if (seq !== saveSeq.current) return;
        setBlueprint((prev) =>
          prev
            ? {
                ...updated,
                resources: nextResources.map((resource) => {
                  const fromServer = updated.resources.find((entry) => entry.id === resource.id);
                  return fromServer ? { ...fromServer, position_2d: resource.position_2d ?? fromServer.position_2d } : resource;
                }),
                connections: nextConnections,
              }
            : updated,
        );
        if (message) onToast(message);
      } catch (cause) {
        if (seq !== saveSeq.current) return;
        setSaveError(cause instanceof Error ? cause.message : "Could not save the infrastructure blueprint.");
      } finally {
        if (seq === saveSeq.current) setSaving(false);
      }
    },
    [onToast, project.id, user?.id],
  );

  const commit = useCallback(
    (
      nextResources: InfraResource[],
      nextConnections: InfraConnection[],
      options: { history?: boolean; message?: string; keepLocal?: boolean } = {},
    ) => {
      const current = blueprintRef.current;
      if (!current) return;
      if (options.history !== false) {
        historyRef.current.past.push({
          resources: current.resources.map((r) => ({ ...r, position_2d: r.position_2d ? { ...r.position_2d } : undefined })),
          connections: current.connections.map((c) => ({ ...c })),
        });
        if (historyRef.current.past.length > 50) historyRef.current.past.shift();
        historyRef.current.future = [];
        setHistoryCounts({
          undo: historyRef.current.past.length,
          redo: historyRef.current.future.length,
        });
      }
      const nextBlueprint: InfraBlueprint = {
        ...current,
        resources: nextResources,
        connections: nextConnections,
        analysis: { ...current.analysis, resource_count: nextResources.length, connection_count: nextConnections.length },
      };
      blueprintRef.current = nextBlueprint;
      setBlueprint(nextBlueprint);
      void persist(nextResources, nextConnections, options.message);
    },
    [persist],
  );

  const undo = useCallback(() => {
    const current = blueprintRef.current;
    const previous = historyRef.current.past.pop();
    if (!current || !previous) return;
    historyRef.current.future.push({
      resources: current.resources.map((r) => ({ ...r })),
      connections: current.connections.map((c) => ({ ...c })),
    });
    setHistoryCounts({ undo: historyRef.current.past.length, redo: historyRef.current.future.length });
    const next = { ...current, ...previous, analysis: current.analysis };
    blueprintRef.current = next;
    setBlueprint(next);
    void persist(previous.resources, previous.connections, "Undone.");
  }, [persist]);

  const redo = useCallback(() => {
    const current = blueprintRef.current;
    const next = historyRef.current.future.pop();
    if (!current || !next) return;
    historyRef.current.past.push({
      resources: current.resources.map((r) => ({ ...r })),
      connections: current.connections.map((c) => ({ ...c })),
    });
    setHistoryCounts({ undo: historyRef.current.past.length, redo: historyRef.current.future.length });
    const merged = { ...current, ...next, analysis: current.analysis };
    blueprintRef.current = merged;
    setBlueprint(merged);
    void persist(next.resources, next.connections, "Redone.");
  }, [persist]);

  const centerOn = useCallback((point: NodePoint) => {
    const el = canvasRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    setViewport((prev) => ({
      ...prev,
      x: rect.width / 2 - (point.x + NODE_W / 2) * prev.zoom,
      y: rect.height / 2 - (point.y + NODE_H / 2) * prev.zoom,
    }));
  }, []);

  const fitToScreen = useCallback(() => {
    const el = canvasRef.current;
    if (!el || visibleResources.length === 0) {
      setViewport({ x: 70, y: 50, zoom: 0.9 });
      return;
    }
    const rect = el.getBoundingClientRect();
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const resource of visibleResources) {
      const p = positions.get(resource.id) ?? { x: 80, y: 100 };
      minX = Math.min(minX, p.x);
      minY = Math.min(minY, p.y);
      maxX = Math.max(maxX, p.x + NODE_W);
      maxY = Math.max(maxY, p.y + NODE_H);
    }
    const pad = 70;
    const zoom = Math.min(1.25, Math.max(0.35, Math.min((rect.width - pad * 2) / (maxX - minX), (rect.height - pad * 2) / (maxY - minY))));
    setViewport({
      x: (rect.width - (maxX - minX) * zoom) / 2 - minX * zoom,
      y: (rect.height - (maxY - minY) * zoom) / 2 - minY * zoom,
      zoom,
    });
  }, [positions, visibleResources]);

  /* Pointer pan */
  const onCanvasPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    const target = event.target as HTMLElement;
    if (target.closest("[data-infra-node]") || target.closest("[data-ui]")) return;
    panRef.current = {
      startX: event.clientX,
      startY: event.clientY,
      originX: viewport.x,
      originY: viewport.y,
    };
    if (!event.shiftKey) {
      setSelectedIds([]);
      setConnectMode(null);
    }
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const onCanvasPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (dragRef.current) {
      const drag = dragRef.current;
      const dx = (event.clientX - drag.startX) / viewportRef.current.zoom;
      const dy = (event.clientY - drag.startY) / viewportRef.current.zoom;
      if (Math.abs(dx) > 2 || Math.abs(dy) > 2) drag.moved = true;
      setBlueprint((prev) => {
        if (!prev) return prev;
        const nextResources = prev.resources.map((resource) => {
          const origin = drag.origins.get(resource.id);
          if (!origin) return resource;
          const rawX = origin.x + dx;
          const rawY = origin.y + dy;
          return {
            ...resource,
            position_2d: snapEnabled
              ? { x: snap(rawX), y: snap(rawY) }
              : { x: Math.round(rawX), y: Math.round(rawY) },
          };
        });
        blueprintRef.current = { ...prev, resources: nextResources };
        return { ...prev, resources: nextResources };
      });
      return;
    }
    if (panRef.current) {
      const pan = panRef.current;
      setViewport((prev) => ({
        ...prev,
        x: pan.originX + (event.clientX - pan.startX),
        y: pan.originY + (event.clientY - pan.startY),
      }));
      return;
    }
    if (connecting) {
      const rect = canvasRef.current?.getBoundingClientRect();
      if (rect) {
        setConnecting({
          ...connecting,
          x: (event.clientX - rect.left - viewportRef.current.x) / viewportRef.current.zoom,
          y: (event.clientY - rect.top - viewportRef.current.y) / viewportRef.current.zoom,
        });
      }
    }
  };

  const finishPointerInteraction = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (dragRef.current) {
      const drag = dragRef.current;
      dragRef.current = null;
      const current = blueprintRef.current;
      if (drag.moved && current) {
        historyRef.current.past.push({
          resources: current.resources.map((r) => (drag.origins.has(r.id) ? { ...r, position_2d: drag.origins.get(r.id) } : r)),
          connections: current.connections.map((c) => ({ ...c })),
        });
        if (historyRef.current.past.length > 50) historyRef.current.past.shift();
        historyRef.current.future = [];
        setHistoryCounts({ undo: historyRef.current.past.length, redo: historyRef.current.future.length });
        void persist(current.resources, current.connections);
      }
    }
    panRef.current = null;
    if (connecting) {
      const target = document.elementFromPoint(event.clientX, event.clientY)?.closest("[data-infra-node]") as HTMLElement | null;
      const targetId = target?.getAttribute("data-infra-node") ?? null;
      const fromId = connecting.from;
      setConnecting(null);
      if (targetId && targetId !== fromId) addConnection(fromId, targetId);
    }
  };

  const addConnection = (sourceId: string, targetId: string) => {
    const current = blueprintRef.current;
    if (!current) return;
    if (sourceId === targetId) return;
    if (current.connections.some((conn) => conn.source === sourceId && conn.target === targetId)) {
      onToast("Those resources are already connected.");
      return;
    }
    const conn: InfraConnection = {
      id: `ic-${Date.now().toString(36)}`,
      source: sourceId,
      target: targetId,
      protocol: "TCP",
      port: 0,
      kind: "network",
    };
    commit([...current.resources], [...current.connections, conn], { message: "Connection added." });
  };

  const startNodeDrag = (event: ReactPointerEvent<HTMLDivElement>, id: string) => {
    if (event.button !== 0) return;
    event.stopPropagation();
    const target = event.target as HTMLElement;
    if (target.closest("[data-port]")) return;
    let nextSelection = selectedIds;
    if (event.shiftKey) {
      nextSelection = selectedIds.includes(id) ? selectedIds.filter((entry) => entry !== id) : [...selectedIds, id];
    } else if (!selectedIds.includes(id)) {
      nextSelection = [id];
    }
    setSelectedIds(nextSelection);
    if (connectMode) {
      if (connectMode === id) {
        setConnectMode(null);
      } else {
        addConnection(connectMode, id);
        setConnectMode(null);
      }
      return;
    }
    const origins = new Map<string, NodePoint>();
    for (const resource of resources) {
      if (nextSelection.includes(resource.id)) {
        const p = positions.get(resource.id);
        if (p) origins.set(resource.id, p);
      }
    }
    dragRef.current = { ids: nextSelection, startX: event.clientX, startY: event.clientY, origins, moved: false };
    event.currentTarget.setPointerCapture?.(event.pointerId);
  };

  const onWheel = (event: React.WheelEvent<HTMLDivElement>) => {
    const el = canvasRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const mx = event.clientX - rect.left;
    const my = event.clientY - rect.top;
    setViewport((prev) => {
      const factor = event.deltaY < 0 ? 1.1 : 0.9;
      const zoom = Math.min(1.8, Math.max(0.3, prev.zoom * factor));
      const ratio = zoom / prev.zoom;
      return { zoom, x: mx - (mx - prev.x) * ratio, y: my - (my - prev.y) * ratio };
    });
  };

  const addResourceAt = (item: PaletteItem, worldPoint?: NodePoint) => {
    const current = blueprintRef.current;
    if (!current) return;
    const count = current.resources.length;
    const center = worldPoint ?? {
      x: (canvasRef.current ? (canvasRef.current.getBoundingClientRect().width / 2 - viewport.x) / viewport.zoom : 300) - NODE_W / 2,
      y: (canvasRef.current ? (canvasRef.current.getBoundingClientRect().height / 2 - viewport.y) / viewport.zoom : 200) - NODE_H / 2,
    };
    const id = `infra-${item.type}-${Date.now().toString(36)}-${count}`;
    const resource: InfraResource = {
      id,
      name: `${item.label} ${count + 1}`,
      resource_type: item.type,
      layer: item.layer,
      status: "proposed",
      provider: item.provider,
      description: item.description,
      config: { ...item.config },
      env_vars: [...item.env],
      security_notes: item.security,
      position_3d: { x: 0, y: 0, z: 0 },
      position_2d: { x: snap(center.x), y: snap(center.y) },
    };
    setSelectedIds([id]);
    commit([...current.resources, resource], current.connections, { message: `Added ${resource.name}.` });
  };

  const duplicateSelected = () => {
    const current = blueprintRef.current;
    if (!current || selectedIds.length === 0) return;
    const clones: InfraResource[] = [];
    for (const id of selectedIds) {
      const source = current.resources.find((r) => r.id === id);
      if (!source) continue;
      const p = positions.get(id) ?? { x: 100, y: 100 };
      clones.push({
        ...source,
        id: `infra-${source.resource_type}-${Date.now().toString(36)}-${clones.length}`,
        name: `${source.name} copy`,
        position_2d: { x: p.x + 32, y: p.y + 32 },
        config: { ...source.config },
        env_vars: [...source.env_vars],
      });
    }
    if (clones.length === 0) return;
    setSelectedIds(clones.map((clone) => clone.id));
    commit([...current.resources, ...clones], current.connections, { message: "Resource duplicated." });
  };

  const deleteSelected = () => {
    const current = blueprintRef.current;
    if (!current || selectedIds.length === 0) return;
    const ids = new Set(selectedIds);
    const nextResources = current.resources.filter((r) => !ids.has(r.id));
    const nextConnections = current.connections.filter((c) => !ids.has(c.source) && !ids.has(c.target));
    setSelectedIds([]);
    commit(nextResources, nextConnections, { message: "Resource removed." });
  };

  const groupSelected = () => {
    const current = blueprintRef.current;
    if (!current || selectedIds.length < 2) {
      setNotice({ tone: "warn", text: "Select at least two resources to group them." });
      return;
    }
    const existingGroups = new Set(current.resources.map((r) => (typeof r.group === "string" ? r.group : "")).filter(Boolean));
    let index = 1;
    while (existingGroups.has(`Group ${index}`)) index += 1;
    const name = `Group ${index}`;
    const nextResources = current.resources.map((r) => (selectedIds.includes(r.id) ? { ...r, group: name } : r));
    commit(nextResources, current.connections, { message: `Grouped ${selectedIds.length} resources as ${name}.` });
  };

  const ungroupSelected = () => {
    const current = blueprintRef.current;
    if (!current) return;
    const nextResources = current.resources.map((r) => {
      if (!selectedIds.includes(r.id)) return r;
      const { group: _group, ...rest } = r;
      void _group;
      return rest;
    });
    commit(nextResources, current.connections, { message: "Group removed." });
  };

  const updateSelected = (patch: Partial<InfraResource>, message?: string) => {
    const current = blueprintRef.current;
    if (!current || !selected) return;
    const nextResources = current.resources.map((r) => (r.id === selected.id ? { ...r, ...patch } : r));
    commit(nextResources, current.connections, { message, history: false });
  };

  const selectResource = (id: string) => {
    setSelectedIds([id]);
    setConnectMode(null);
    setNotice(null);
    setEditingId(id);
    const resource = resources.find((r) => r.id === id);
    setJsonDraft(JSON.stringify(resource?.config ?? {}, null, 2));
    setJsonError("");
  };

  useEffect(() => {
    if (selected) {
      if (editingId !== selected.id) {
        setEditingId(selected.id);
        setJsonDraft(JSON.stringify(selected.config ?? {}, null, 2));
        setJsonError("");
      }
    } else {
      setEditingId(null);
    }
  }, [editingId, selected]);

  const applyConfigDraft = () => {
    if (!selected) return;
    try {
      const parsed = JSON.parse(jsonDraft || "{}");
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        setJsonError("Configuration must be a JSON object.");
        return;
      }
      setJsonError("");
      updateSelected({ config: parsed as Record<string, unknown> }, "Configuration saved.");
    } catch {
      setJsonError("Configuration is not valid JSON.");
    }
  };

  const autoArrange = () => {
    const current = blueprintRef.current;
    if (!current) return;
    const nextResources = autoLayout(current.resources);
    commit(nextResources, current.connections, { message: "Auto layout applied." });
    window.setTimeout(fitToScreen, 20);
  };

  const validateTopology = () => {
    const issues = computeValidation(resources, connections, blueprint?.analysis);
    if (issues.length === 0) {
      setNotice({ tone: "ok", text: `Validation passed: ${resources.length} resources, ${connections.length} connections, no issues found.` });
    } else {
      setNotice({
        tone: issues.some((issue) => issue.severity === "error") ? "error" : "warn",
        text: `${issues.length} validation finding${issues.length === 1 ? "" : "s"}: ${issues.map((issue) => issue.text).join(" ")}`,
      });
    }
    onToast(issues.length === 0 ? "Topology valid." : `${issues.length} validation findings.`);
  };

  const exportDiagram = () => {
    try {
      const svg = exportSvg(resources, connections);
      const blob = new Blob([svg], { type: "image/svg+xml;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `${project.name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-infrastructure.svg`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
      onToast("Infrastructure diagram exported as SVG.");
    } catch {
      onToast("Could not export the diagram.");
    }
  };

  const parseCompose = async () => {
    if (!user?.id || !composeInput.trim()) return;
    setBusy(true);
    try {
      const updated = await infrastructureService.parseCompose(user.id, project.id, composeInput);
      setBlueprint(updated);
      historyRef.current = { past: [], future: [] };
      setHistoryCounts({ undo: 0, redo: 0 });
      setComposeOpen(false);
      setComposeInput("");
      setSelectedIds([]);
      onToast("Parsed docker-compose.yml into the topology.");
    } catch (cause) {
      setNotice({ tone: "error", text: cause instanceof Error ? cause.message : "Could not parse docker-compose.yml." });
    } finally {
      setBusy(false);
    }
  };

  const generateIac = async (target: "docker-compose" | "nginx" | "env") => {
    if (!user?.id) return;
    setBusy(true);
    try {
      const res = await infrastructureService.generateIac(user.id, project.id, target);
      setIacOutput({ target: res.target, content: res.content });
    } catch (cause) {
      setNotice({ tone: "error", text: cause instanceof Error ? cause.message : "IaC generation failed." });
    } finally {
      setBusy(false);
    }
  };

  const dropPaletteItem = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    const type = event.dataTransfer.getData("application/x-mind-infra");
    const item = PALETTE_BY_TYPE.get(type);
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!item || !rect) return;
    const world = {
      x: (event.clientX - rect.left - viewport.x) / viewport.zoom - NODE_W / 2,
      y: (event.clientY - rect.top - viewport.y) / viewport.zoom - NODE_H / 2,
    };
    addResourceAt(item, world);
  };

  /* Keyboard shortcuts */
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT" || target.isContentEditable)) return;
      const mod = event.metaKey || event.ctrlKey;
      if (mod && event.key.toLowerCase() === "z") {
        event.preventDefault();
        if (event.shiftKey) redo();
        else undo();
        return;
      }
      if (mod && event.key.toLowerCase() === "y") {
        event.preventDefault();
        redo();
        return;
      }
      if (mod && event.key.toLowerCase() === "d") {
        event.preventDefault();
        duplicateSelected();
        return;
      }
      if (event.key === "Delete" || event.key === "Backspace") {
        event.preventDefault();
        deleteSelected();
      }
      if (event.key === "Escape") {
        setConnecting(null);
        setConnectMode(null);
        setSelectedIds([]);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  const linkedConnections = useMemo(() => {
    if (!selected) return { outbound: [] as Array<{ conn: InfraConnection; other: InfraResource }>, inbound: [] as Array<{ conn: InfraConnection; other: InfraResource }> };
    const byId = new Map(resources.map((r) => [r.id, r]));
    const outbound: Array<{ conn: InfraConnection; other: InfraResource }> = [];
    const inbound: Array<{ conn: InfraConnection; other: InfraResource }> = [];
    for (const conn of connections) {
      if (conn.source === selected.id && byId.has(conn.target)) outbound.push({ conn, other: byId.get(conn.target)! });
      if (conn.target === selected.id && byId.has(conn.source)) inbound.push({ conn, other: byId.get(conn.source)! });
    }
    return { outbound, inbound };
  }, [connections, resources, selected]);

  const archRefs = useMemo(() => {
    const needle = selected?.name.toLowerCase() ?? "";
    if (!needle) return [] as string[];
    return project.items
      .filter((item) => item.kind === "node" && (item.name.toLowerCase().includes(needle) || needle.includes(item.name.toLowerCase())))
      .map((item) => item.kind === "node" ? item.name : "")
      .filter(Boolean);
  }, [project.items, selected?.name]);

  if (loading) {
    return (
      <div className="mind-ws want-root" data-want="infrastructure">
        <div className="mind-state" role="status"><span className="spinner" aria-hidden="true" /> Loading infrastructure blueprint…</div>
      </div>
    );
  }

  if (error || !blueprint) {
    return (
      <div className="mind-ws want-root" data-want="infrastructure">
        <div className="mind-state is-error" role="alert">
          <Icon name="alert" size={15} />
          <span>{error || "Infrastructure blueprint unavailable."}</span>
          <button type="button" className="mind-btn" onClick={() => void load()}>Retry</button>
        </div>
      </div>
    );
  }

  const hasSelection = selectedIds.length > 0;

  return (
    <div className="mind-ws want-root" data-want="infrastructure">
      <header className="mind-ws-head">
        <div className="mind-ws-head-main">
          <span className="mind-kicker">INFRASTRUCTURE OPERATIONS</span>
          <h1>Infrastructure</h1>
          <p>Model the deployment topology as a 2D architecture diagram. The blueprint is stored on the project and shared with MCP agents and generated configuration.</p>
        </div>
        <div className="mind-ws-head-side">
          <div className="mind-meta-row">
            <span className="mind-kicker">PROJECT</span>
            <strong>{project.name}</strong>
            <code>{project.id}</code>
          </div>
          <div className="mind-status-row">
            <span className={cx("mind-pill", saveError ? "is-error" : "is-muted")}>
              <span className="mind-dot" aria-hidden="true" />
              {saving ? "Saving…" : saveError ? "Save failed" : "Saved to project"}
            </span>
            <span className="mind-status-note">{resources.length} resources · {connections.length} connections · source: {blueprint.source.replace(/_/g, " ")}</span>
          </div>
        </div>
      </header>

      {saveError && (
        <div className="mind-state is-error wish-banner" role="alert">
          <Icon name="alert" size={14} />
          <span>{saveError}</span>
          <button type="button" className="mind-btn" onClick={() => void persist(resources, connections)}>Retry save</button>
        </div>
      )}

      <div className="wish-layout">
        <aside className="wish-palette" aria-label="Infrastructure component palette">
          <div className="wish-panel-head">
            <span className="mind-kicker">COMPONENTS</span>
            <small>Drag onto the canvas</small>
          </div>
          <div className="wish-palette-scroll">
            {PALETTE.map((group) => (
              <section key={group.id} className="wish-palette-group">
                <span className="mind-kicker">{group.label}</span>
                <div className="wish-palette-list">
                  {group.items.map((item) => (
                    <button
                      key={`${group.id}-${item.type}-${item.label}`}
                      type="button"
                      className="wish-palette-item"
                      draggable
                      onDragStart={(event) => {
                        event.dataTransfer.setData("application/x-mind-infra", item.type);
                        event.dataTransfer.effectAllowed = "copy";
                      }}
                      onClick={() => addResourceAt(item)}
                      title={`Add ${item.label}`}
                    >
                      <Icon name={item.icon} size={14} />
                      <span>{item.label}</span>
                      <Icon name="plus" size={11} />
                    </button>
                  ))}
                </div>
              </section>
            ))}
          </div>
        </aside>

        <section className="wish-stage">
          <div className="wish-toolbar" role="toolbar" aria-label="Infrastructure views and tools">
            <div className="wish-tabs" role="tablist" aria-label="Infrastructure views">
              {VIEWS.map((entry) => {
                const count = entry.id === "all" ? resources.length : resources.filter((r) => LAYER_VIEWS[r.layer] === entry.id).length;
                return (
                  <button
                    key={entry.id}
                    type="button"
                    role="tab"
                    aria-selected={view === entry.id}
                    className={cx("wish-tab", view === entry.id && "is-active")}
                    onClick={() => setView(entry.id)}
                  >
                    {entry.label}
                    <span>{count}</span>
                  </button>
                );
              })}
            </div>
            <div className="wish-toolbar-row">
              <div className="mind-input-wrap wish-search">
                <Icon name="search" size={13} />
                <input
                  type="search"
                  className="mind-input"
                  placeholder="Search resources"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" && matchingIds.size > 0) {
                      const first = Array.from(matchingIds)[0];
                      selectResource(first);
                      const p = positions.get(first);
                      if (p) centerOn(p);
                    }
                  }}
                  aria-label="Search infrastructure resources"
                />
              </div>
              <div className="mind-actions">
                <button type="button" className={cx("mind-btn", connectMode && "is-active")} onClick={() => setConnectMode(connectMode ? null : "__pick__")} title="Connect two resources: click a source, then a target">
                  <Icon name="link" size={13} /> {connectMode ? "Pick target…" : "Connect"}
                </button>
                <button type="button" className="mind-btn" onClick={duplicateSelected} disabled={!hasSelection} title="Duplicate selected (Ctrl+D)"><Icon name="copy" size={13} /> Duplicate</button>
                <button type="button" className="mind-btn" onClick={deleteSelected} disabled={!hasSelection} title="Delete selected (Delete)"><Icon name="trash" size={13} /> Delete</button>
                <button type="button" className="mind-btn" onClick={groupSelected} disabled={selectedIds.length < 2} title="Group selected resources"><Icon name="group" size={13} /> Group</button>
                <button type="button" className="mind-btn" onClick={ungroupSelected} disabled={!hasSelection} title="Remove grouping"><Icon name="layers" size={13} /> Ungroup</button>
              </div>
            </div>
          </div>

          <div
            ref={canvasRef}
            className={cx("wish-canvas", connectMode && "is-connecting")}
            onPointerDown={onCanvasPointerDown}
            onPointerMove={onCanvasPointerMove}
            onPointerUp={finishPointerInteraction}
            onPointerCancel={finishPointerInteraction}
            onWheel={onWheel}
            onDragOver={(event) => { event.preventDefault(); event.dataTransfer.dropEffect = "copy"; }}
            onDrop={dropPaletteItem}
            role="application"
            aria-label="2D infrastructure topology canvas"
          >
            <div className="wish-world" style={{ transform: `translate(${viewport.x}px, ${viewport.y}px) scale(${viewport.zoom})`, transformOrigin: "0 0" }}>
              <svg className="wish-edges" width="1" height="1" aria-hidden="true">
                <defs>
                  <marker id="wish-arrow" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto">
                    <path d="M0,0 L8,4 L0,8 z" fill="currentColor" />
                  </marker>
                </defs>
                {visibleConnections.map((conn) => {
                  const from = positions.get(conn.source);
                  const to = positions.get(conn.target);
                  if (!from || !to) return null;
                  const x1 = from.x + NODE_W;
                  const y1 = from.y + NODE_H / 2;
                  const x2 = to.x;
                  const y2 = to.y + NODE_H / 2;
                  const mid = (x1 + x2) / 2;
                  const selectedEdge = selectedIds.includes(conn.source) || selectedIds.includes(conn.target);
                  return (
                    <g key={conn.id} className={cx("wish-edge", selectedEdge && "is-hot", searchNorm && !(matchingIds.has(conn.source) || matchingIds.has(conn.target)) && "is-dim")}>
                      <path d={`M ${x1} ${y1} C ${mid} ${y1}, ${mid} ${y2}, ${x2} ${y2}`} fill="none" stroke="currentColor" strokeWidth={selectedEdge ? 2 : 1.4} markerEnd="url(#wish-arrow)" />
                      <text x={(x1 + x2) / 2} y={(y1 + y2) / 2 - 8} textAnchor="middle">{conn.protocol}{conn.port ? ` :${conn.port}` : ""}</text>
                    </g>
                  );
                })}
                {connecting && (() => {
                  const from = positions.get(connecting.from);
                  if (!from) return null;
                  const x1 = from.x + NODE_W;
                  const y1 = from.y + NODE_H / 2;
                  const mid = (x1 + connecting.x) / 2;
                  return <path className="wish-edge is-temp" d={`M ${x1} ${y1} C ${mid} ${y1}, ${mid} ${connecting.y}, ${connecting.x} ${connecting.y}`} fill="none" stroke="currentColor" strokeWidth="1.5" strokeDasharray="5 4" />;
                })()}
              </svg>

              {Array.from(groups.entries()).map(([name, members]) => {
                const points = members.map((r) => positions.get(r.id)).filter(Boolean) as NodePoint[];
                if (points.length === 0) return null;
                const minX = Math.min(...points.map((p) => p.x)) - 24;
                const minY = Math.min(...points.map((p) => p.y)) - 34;
                const maxX = Math.max(...points.map((p) => p.x)) + NODE_W + 24;
                const maxY = Math.max(...points.map((p) => p.y)) + NODE_H + 24;
                return (
                  <div key={name} className="wish-group" style={{ left: minX, top: minY, width: maxX - minX, height: maxY - minY }}>
                    <span className="wish-group-label">{name}</span>
                  </div>
                );
              })}

              {visibleResources.map((resource) => {
                const p = positions.get(resource.id) ?? { x: 80, y: 100 };
                const isSelected = selectedIds.includes(resource.id);
                const isConnectSource = connectMode === resource.id;
                const dimmed = Boolean(searchNorm) && !matchingIds.has(resource.id);
                const icon = TYPE_ICONS[resource.resource_type] ?? "box";
                return (
                  <div
                    key={resource.id}
                    data-infra-node={resource.id}
                    className={cx("wish-node", isSelected && "is-selected", isConnectSource && "is-source", dimmed && "is-dim")}
                    style={{ left: p.x, top: p.y, width: NODE_W, height: NODE_H }}
                    onPointerDown={(event) => {
                      if (connectMode === "__pick__") {
                        event.stopPropagation();
                        setConnectMode(resource.id);
                        setSelectedIds([resource.id]);
                        return;
                      }
                      startNodeDrag(event, resource.id);
                    }}
                    onClick={() => {
                      if (connectMode === "__pick__" || connectMode) return;
                      if (selectedIds.length <= 1) selectResource(resource.id);
                    }}
                    title={`${resource.name} · ${resource.resource_type} · ${resource.status}`}
                  >
                    <span
                      className="wish-port is-in"
                      data-port="in"
                      aria-hidden="true"
                    />
                    <div className="wish-node-top">
                      <span className="wish-node-ico"><Icon name={icon} size={14} /></span>
                      <span className="wish-node-copy">
                        <strong>{resource.name}</strong>
                        <small>{resource.resource_type.replace(/_/g, " ")}</small>
                      </span>
                      <span className={cx("mind-dot", resource.status === "verified" || resource.status === "connected" ? "is-ok" : "is-idle")} title={resource.status} />
                    </div>
                    <div className="wish-node-bottom">
                      <span>{resource.provider}</span>
                      <span className="wish-node-layer">{resource.layer}</span>
                    </div>
                    <span
                      className="wish-port is-out"
                      data-port="out"
                      aria-hidden="true"
                      onPointerDown={(event) => {
                        event.stopPropagation();
                        const rect = canvasRef.current?.getBoundingClientRect();
                        if (!rect) return;
                        setConnecting({
                          from: resource.id,
                          x: (event.clientX - rect.left - viewport.x) / viewport.zoom,
                          y: (event.clientY - rect.top - viewport.y) / viewport.zoom,
                        });
                        event.currentTarget.setPointerCapture?.(event.pointerId);
                      }}
                    />
                  </div>
                );
              })}

              {visibleResources.length === 0 && (
                <div className="wish-canvas-empty">
                  <Icon name="cloud" size={20} />
                  <strong>{resources.length === 0 ? "No infrastructure resources yet." : "No resources in this view."}</strong>
                  <span>{resources.length === 0 ? "Drag a resource from the palette, or parse a docker-compose.yml file." : "Switch to All Topology or add a resource to this layer."}</span>
                </div>
              )}
            </div>

            <div className="wish-canvas-hint" aria-hidden="true">
              Drag to pan · Wheel to zoom · Drag ports to connect · Shift-click to multi-select
            </div>

            <div className="wish-minimap" data-ui="minimap" aria-label="Topology minimap">
              <svg viewBox="0 0 160 100" width="160" height="100">
                {visibleResources.length > 0 && (() => {
                  const pts = visibleResources.map((r) => positions.get(r.id) ?? { x: 0, y: 0 });
                  const minX = Math.min(...pts.map((p) => p.x)) - 20;
                  const minY = Math.min(...pts.map((p) => p.y)) - 20;
                  const maxX = Math.max(...pts.map((p) => p.x + NODE_W)) + 20;
                  const maxY = Math.max(...pts.map((p) => p.y + NODE_H)) + 20;
                  const scale = Math.min(160 / (maxX - minX), 100 / (maxY - minY));
                  return visibleResources.map((r) => {
                    const p = positions.get(r.id) ?? { x: 0, y: 0 };
                    return (
                      <rect
                        key={r.id}
                        x={(p.x - minX) * scale}
                        y={(p.y - minY) * scale}
                        width={Math.max(3, NODE_W * scale)}
                        height={Math.max(2, NODE_H * scale)}
                        fill={selectedIds.includes(r.id) ? "#f2f0ea" : "#6f6e69"}
                        onClick={() => { selectResource(r.id); centerOn(p); }}
                      />
                    );
                  });
                })()}
              </svg>
              <span>MINIMAP</span>
            </div>
          </div>

          <div className="wish-bottom">
            {notice && (
              <div className={cx("wish-notice", `is-${notice.tone}`)} role="status">
                <Icon name={notice.tone === "error" ? "alert" : "check"} size={13} />
                <span>{notice.text}</span>
                <button type="button" aria-label="Dismiss notice" onClick={() => setNotice(null)}><Icon name="close" size={12} /></button>
              </div>
            )}
            <div className="wish-tools">
              <div className="mind-actions">
                <button type="button" className={cx("mind-icon-btn", snapEnabled && "is-on")} onClick={() => setSnapEnabled((v) => !v)} title={snapEnabled ? "Snap to grid: on" : "Snap to grid: off"} aria-pressed={snapEnabled} data-tip="Snap to grid"><Icon name="sliders" size={14} /></button>
                <button type="button" className="mind-icon-btn" onClick={() => setViewport((v) => ({ ...v, zoom: Math.max(0.3, v.zoom * 0.9) }))} title="Zoom out" aria-label="Zoom out"><Icon name="minus" size={14} /></button>
                <span className="wish-zoom">{Math.round(viewport.zoom * 100)}%</span>
                <button type="button" className="mind-icon-btn" onClick={() => setViewport((v) => ({ ...v, zoom: Math.min(1.8, v.zoom * 1.1) }))} title="Zoom in" aria-label="Zoom in"><Icon name="plus" size={14} /></button>
                <button type="button" className="mind-icon-btn" onClick={fitToScreen} title="Fit to screen" aria-label="Fit to screen"><Icon name="fit" size={14} /></button>
                <button type="button" className="mind-icon-btn" onClick={autoArrange} title="Automatic layout" aria-label="Automatic layout"><Icon name="layers" size={14} /></button>
                <button type="button" className="mind-icon-btn" onClick={undo} disabled={historyCounts.undo === 0} title="Undo (Ctrl+Z)" aria-label="Undo"><Icon name="rotate-ccw" size={14} /></button>
                <button type="button" className="mind-icon-btn" onClick={redo} disabled={historyCounts.redo === 0} title="Redo (Ctrl+Y)" aria-label="Redo"><Icon name="redo" size={14} /></button>
              </div>
              <div className="mind-actions">
                <button type="button" className="mind-btn" onClick={() => setComposeOpen((v) => !v)}><Icon name="note" size={13} /> Parse Compose</button>
                <button type="button" className="mind-btn" onClick={validateTopology}><Icon name="check" size={13} /> Validate topology</button>
                <button type="button" className="mind-btn" onClick={exportDiagram}><Icon name="download" size={13} /> Export SVG</button>
              </div>
            </div>
          </div>

          {composeOpen && (
            <div className="wish-modal" role="dialog" aria-label="Parse docker-compose.yml">
              <div className="wish-modal-head">
                <div>
                  <span className="mind-kicker">PARSE DOCKER-COMPOSE</span>
                  <strong>Replace the topology from compose services</strong>
                </div>
                <button type="button" className="mind-icon-btn" onClick={() => setComposeOpen(false)} aria-label="Close compose dialog"><Icon name="close" size={13} /></button>
              </div>
              <textarea
                className="mind-textarea"
                rows={9}
                placeholder={"services:\n  api:\n    image: node:20\n    ports:\n      - \"8000:8000\"\n  db:\n    image: postgres:17"}
                value={composeInput}
                onChange={(event) => setComposeInput(event.target.value)}
                aria-label="docker-compose.yml content"
              />
              <p className="wish-modal-note">Parsing replaces the current resources with services and depends_on links from this file. Existing manual positions are not kept.</p>
              <div className="mind-actions">
                <button type="button" className="mind-btn is-primary" disabled={busy || !composeInput.trim()} onClick={() => void parseCompose()}>
                  {busy ? "Parsing…" : "Parse and apply"}
                </button>
                <button type="button" className="mind-btn" onClick={() => setComposeOpen(false)}>Cancel</button>
              </div>
            </div>
          )}
        </section>

        <aside className="wish-inspector" aria-label="Infrastructure inspector">
          {selected ? (
            <>
              <div className="wish-panel-head">
                <div>
                  <span className="mind-kicker">{selected.resource_type.replace(/_/g, " ").toUpperCase()} · {selected.layer.toUpperCase()}</span>
                  <strong>{selected.name}</strong>
                </div>
                <span className={cx("mind-pill", selected.status === "verified" || selected.status === "connected" ? "is-ok" : "is-muted")}>{selected.status}</span>
              </div>
              <div className="wish-inspector-scroll">
                <div className="wish-field">
                  <label htmlFor="wish-name">Resource name</label>
                  <input id="wish-name" className="mind-input" value={selected.name} onChange={(event) => updateSelected({ name: event.target.value })} />
                </div>
                <div className="wish-field-row">
                  <div className="wish-field">
                    <label htmlFor="wish-provider">Provider</label>
                    <input id="wish-provider" className="mind-input" value={selected.provider} onChange={(event) => updateSelected({ provider: event.target.value })} />
                  </div>
                  <div className="wish-field">
                    <label htmlFor="wish-status">Status</label>
                    <select id="wish-status" className="mind-input" value={selected.status} onChange={(event) => updateSelected({ status: event.target.value }, "Status updated.")}>
                      <option value="proposed">Proposed</option>
                      <option value="configured">Configured</option>
                      <option value="connected">Connected</option>
                      <option value="verified">Verified</option>
                      <option value="failed">Failed</option>
                    </select>
                  </div>
                </div>
                <div className="wish-field">
                  <label htmlFor="wish-description">Description</label>
                  <textarea id="wish-description" className="mind-textarea" rows={2} value={selected.description} onChange={(event) => updateSelected({ description: event.target.value })} />
                </div>

                <section className="wish-section">
                  <span className="mind-kicker">CONFIGURATION</span>
                  <textarea
                    className={cx("mind-textarea wish-code-input", jsonError && "is-invalid")}
                    rows={7}
                    value={jsonDraft}
                    onChange={(event) => { setJsonDraft(event.target.value); setJsonError(""); }}
                    aria-label="Resource configuration JSON"
                  />
                  {jsonError && <p className="wish-error">{jsonError}</p>}
                  <div className="mind-actions">
                    <button type="button" className="mind-btn" onClick={applyConfigDraft}><Icon name="check" size={13} /> Apply configuration</button>
                  </div>
                </section>

                <section className="wish-section">
                  <span className="mind-kicker">ENVIRONMENT · SECRET VALUES MASKED</span>
                  {selected.env_vars.length === 0 ? (
                    <p className="wish-muted">No environment variables recorded.</p>
                  ) : (
                    <ul className="wish-env-list">
                      {selected.env_vars.map((name) => (
                        <li key={name}><code>{maskEnv(name)}</code></li>
                      ))}
                    </ul>
                  )}
                  <p className="wish-muted">Mind stores variable names only. Real values stay in your deployment environment.</p>
                </section>

                <section className="wish-section">
                  <span className="mind-kicker">DEPENDENCIES · {linkedConnections.outbound.length + linkedConnections.inbound.length}</span>
                  {linkedConnections.inbound.length === 0 && linkedConnections.outbound.length === 0 ? (
                    <p className="wish-muted">No connections. Drag from the right port to another resource.</p>
                  ) : (
                    <div className="wish-links">
                      {linkedConnections.inbound.map(({ conn, other }) => (
                        <button key={`in-${conn.id}`} type="button" className="wish-link" onClick={() => selectResource(other.id)}>
                          <span>← {other.name}</span>
                          <small>{conn.protocol}{conn.port ? ` :${conn.port}` : ""}</small>
                        </button>
                      ))}
                      {linkedConnections.outbound.map(({ conn, other }) => (
                        <button key={`out-${conn.id}`} type="button" className="wish-link" onClick={() => selectResource(other.id)}>
                          <span>{other.name} →</span>
                          <small>{conn.protocol}{conn.port ? ` :${conn.port}` : ""}</small>
                        </button>
                      ))}
                    </div>
                  )}
                </section>

                <section className="wish-section">
                  <span className="mind-kicker">SECURITY &amp; DEPLOYMENT</span>
                  <textarea
                    className="mind-textarea"
                    rows={2}
                    value={selected.security_notes}
                    onChange={(event) => updateSelected({ security_notes: event.target.value })}
                    aria-label="Security notes"
                  />
                  <dl className="wish-facts">
                    <div><dt>Deployment status</dt><dd>{selected.status}</dd></div>
                    <div><dt>Provider</dt><dd>{selected.provider}</dd></div>
                    <div><dt>Layer</dt><dd>{selected.layer}</dd></div>
                    <div><dt>Resource type</dt><dd>{selected.resource_type}</dd></div>
                  </dl>
                </section>

                <section className="wish-section">
                  <span className="mind-kicker">VALIDATION</span>
                  {validation.length === 0 ? (
                    <p className="wish-ok">No topology issues found.</p>
                  ) : (
                    <ul className="wish-issues">
                      {validation.map((issue) => (
                        <li key={issue.text} className={cx(`is-${issue.severity}`)}>
                          <Icon name={issue.severity === "error" ? "alert" : "shield"} size={12} />
                          <span>{issue.text}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>

                {archRefs.length > 0 && (
                  <section className="wish-section">
                    <span className="mind-kicker">ARCHITECTURE REFERENCES</span>
                    <ul className="wish-refs">
                      {archRefs.map((name) => <li key={name}>{name}</li>)}
                    </ul>
                  </section>
                )}

                <section className="wish-section">
                  <span className="mind-kicker">GENERATE IAC CONFIG</span>
                  <div className="mind-actions">
                    <button type="button" className="mind-btn" disabled={busy} onClick={() => void generateIac("docker-compose")}>docker-compose.yml</button>
                    <button type="button" className="mind-btn" disabled={busy} onClick={() => void generateIac("nginx")}>nginx.conf</button>
                    <button type="button" className="mind-btn" disabled={busy} onClick={() => void generateIac("env")}>.env.example</button>
                  </div>
                  {iacOutput && (
                    <div className="wish-iac">
                      <div className="wish-iac-head">
                        <code>{iacOutput.target}</code>
                        <button type="button" className="mind-icon-btn" onClick={() => void navigator.clipboard.writeText(iacOutput.content).then(() => onToast("Configuration copied.")).catch(() => onToast("Could not copy."))} aria-label="Copy generated config"><Icon name="copy" size={12} /></button>
                      </div>
                      <pre tabIndex={0}><code>{iacOutput.content}</code></pre>
                    </div>
                  )}
                </section>

                <div className="wish-inspector-actions">
                  <button type="button" className="mind-btn" onClick={() => { const p = positions.get(selected.id); if (p) centerOn(p); }}><Icon name="fit" size={13} /> Focus</button>
                  <button type="button" className="mind-btn" onClick={() => { setConnectMode(selected.id); onToast("Select a target resource to connect."); }}><Icon name="link" size={13} /> Connect from here</button>
                </div>
              </div>
            </>
          ) : hasSelection ? (
            <div className="wish-selection-summary">
              <span className="mind-kicker">SELECTION</span>
              <strong>{selectedIds.length} resources selected</strong>
              <p>Drag to move them together, or use the toolbar to group, duplicate, or delete them.</p>
              <div className="mind-actions">
                <button type="button" className="mind-btn" onClick={groupSelected}><Icon name="group" size={13} /> Group</button>
                <button type="button" className="mind-btn" onClick={duplicateSelected}><Icon name="copy" size={13} /> Duplicate</button>
                <button type="button" className="mind-btn" onClick={deleteSelected}><Icon name="trash" size={13} /> Delete</button>
              </div>
            </div>
          ) : (
            <div className="wish-inspector-empty">
              <Icon name="cloud" size={20} />
              <strong>Select a resource</strong>
              <p>Inspect configuration, masked environment variables, dependencies, deployment details, validation results, and generated IaC.</p>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
