"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import ForceGraph3D, {
  type ForceGraphMethods,
  type LinkObject,
  type NodeObject,
} from "react-force-graph-3d";
import * as THREE from "three";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { Icon, type IconName } from "@/components/icon";
import { PixelMark, cx, EASE_OUT } from "@/components/ui";
import {
  CATEGORY_META,
  GRAPH_CATEGORIES,
  GRAPH_NODE_TYPE_LABELS,
  PROVENANCE_LABELS,
  RELATIONSHIP_LABELS,
  STATUS_LABELS,
  buildProjectContextGraph,
  type ContextEdge,
  type ContextNode,
  type ContextRelationship,
  type GraphCategory,
  type GraphChangeProposal,
  type GraphEngineInfo,
  type GraphNodeType,
  type ProjectContextGraph,
} from "@/lib/context-graph";
import { useAuth } from "@/lib/auth-context";
import {
  GraphServiceError,
  graphService,
  type ActionProposal,
  type GraphQueryResult,
} from "@/lib/graph-service";
import { useSelection } from "@/lib/selection-context";
import type { Project } from "@/lib/types";

/* ------------------------------------------------------------------ */
/* Types                                                               */
/* ------------------------------------------------------------------ */

type GNode = NodeObject<ContextNode> & {
  id: string;
  x?: number;
  y?: number;
  z?: number;
  vx?: number;
  vy?: number;
  vz?: number;
  fx?: number | null;
  fy?: number | null;
  fz?: number | null;
};

type GLink = LinkObject<GNode, ContextEdge> & {
  id: string;
  source: string | GNode;
  target: string | GNode;
  sourceNodeId: string;
  targetNodeId: string;
  relationshipType: ContextRelationship;
  description: string;
  proposedAction?: "add" | "remove";
};

type Mat = THREE.MeshStandardMaterial | THREE.MeshBasicMaterial | THREE.LineBasicMaterial;

type VisualPart = {
  material: Mat;
  kind: "solid" | "wire" | "line";
  baseColor: THREE.Color;
  baseOpacity: number;
};

type LabelStyle = {
  weight: number;
  color: string;
  scale: number;
};

type NodeVisual = {
  group: THREE.Group;
  body: THREE.Group;
  parts: VisualPart[];
  label: THREE.Sprite;
  labelStyle: LabelStyle;
  radius: number;
  ring: THREE.Mesh;
  ringMaterial: THREE.MeshBasicMaterial;
  proposedRing: THREE.Mesh;
  proposedRingMaterial: THREE.MeshBasicMaterial;
};

type GraphProps = {
  project: Project;
  onOpenView: (viewId: string) => void;
  onApplyProposal: (
    proposal: GraphChangeProposal,
  ) => Promise<{ ok: boolean; note: string; appliedNodeIds?: string[] }>;
  onStartPlanning: () => void;
  onToast: (message: string) => void;
  onProjectReload?: () => Promise<void>;
};

type Subset = { nodes: Set<string>; edges: Set<string>; mode: "selected" | "ai" } | null;

type MapPoint = { id: string; name: string; x: number; y: number; category: GraphCategory };

const GRAPH_PROMPTS = [
  "Trace the dependencies of the selected component.",
  "Find missing relationships in this architecture.",
  "Identify potential architecture issues or risks.",
  "What is the implementation impact of changing the selected component?",
  "Propose a change: add Redis caching between the API and the database.",
];

/* ------------------------------------------------------------------ */
/* Constants and small helpers                                         */
/* ------------------------------------------------------------------ */

const TYPE_COLORS: Record<GraphNodeType, string> = {
  project: "#f2f0ea",
  cluster: "#a9a8a2",
  service: "#dedcd6",
  frontend: "#d2d0ca",
  database: "#b9b7b0",
  table: "#b0aea8",
  api: "#d5d3cd",
  endpoint: "#c7c5bf",
  auth: "#f2f0ea",
  security: "#e2e0da",
  infrastructure: "#98978f",
  ai: "#f6f4ee",
  integration: "#a5a49e",
  documentation: "#85847e",
  decision: "#e2e0da",
  requirement: "#c2c0ba",
  test: "#9c9b95",
  module: "#aeada7",
  monitoring: "#93928c",
  custom: "#aeada7",
};

const PROPOSED_COLOR = "#e2dac6";
const DIM_COLOR = "#262624";
const BODY_SCALE = 1.28;

const ICON_BY_TYPE: Record<GraphNodeType, IconName> = {
  project: "relation",
  cluster: "layers",
  service: "server",
  frontend: "layout",
  database: "database",
  table: "database",
  api: "plug",
  endpoint: "plug",
  auth: "key",
  security: "shield",
  infrastructure: "cloud",
  ai: "spark",
  integration: "link",
  documentation: "book",
  decision: "sliders",
  requirement: "check",
  test: "check",
  module: "box",
  monitoring: "eye",
  custom: "box",
};

const WORKSPACE_TYPE_BY_CATEGORY: Record<GraphCategory, string[]> = {
  architecture: ["architecture", "custom"],
  frontend: ["frontend"],
  backend: ["architecture", "custom"],
  database: ["database"],
  apis: ["apis"],
  security: ["security", "auth"],
  infrastructure: ["infrastructure"],
  ai: ["ai"],
  integrations: ["integrations"],
  testing: ["testing"],
  monitoring: ["monitoring", "infrastructure"],
  documentation: ["documentation"],
  requirements: [],
  decisions: ["architecture", "custom"],
};

const LEGACY_VIEW_BY_CATEGORY: Partial<Record<GraphCategory, string>> = {
  architecture: "architecture",
  frontend: "architecture",
  backend: "architecture",
  database: "database",
  apis: "apis",
  security: "security",
  infrastructure: "infrastructure",
  integrations: "architecture",
  testing: "architecture",
  ai: "architecture",
  monitoring: "infrastructure",
  documentation: "documentation",
  requirements: "architecture",
  decisions: "architecture",
};

function hashString(value: string): number {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return Math.abs(hash);
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function shortText(value: string, max: number): string {
  const clean = value.replace(/\s+/g, " ").trim();
  if (clean.length <= max) return clean;
  return `${clean.slice(0, Math.max(0, max - 1)).trimEnd()}…`;
}

function formatUpdated(value: string): string {
  if (!value) return "Not recorded";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Not recorded";
  return date.toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

function nodeBaseColor(node: ContextNode): string {
  if (node.status === "proposed" || node.proposedAction === "add") return PROPOSED_COLOR;
  if (node.type === "cluster") return CATEGORY_META[node.category].color;
  return TYPE_COLORS[node.type] ?? TYPE_COLORS.custom;
}

function isNodeVisibleIn(
  node: GNode,
  filter: "all" | GraphCategory,
  collapsed: Set<string>,
  allNodes: GNode[],
): boolean {
  if (node.type === "project") return true;
  if (node.type === "cluster") {
    if (filter === "all") return true;
    if (node.category === filter) return true;
    if (collapsed.has(node.id)) return false;
    return allNodes.some(
      (child) => child.parentId === node.id && child.category === filter,
    );
  }
  if (filter !== "all" && node.category !== filter) return false;
  if (node.parentId && collapsed.has(node.parentId)) return false;
  return true;
}

function isTypingTarget(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.tagName === "INPUT" ||
      target.tagName === "TEXTAREA" ||
      target.tagName === "SELECT" ||
      target.isContentEditable)
  );
}

function workspaceViewFor(
  node: ContextNode,
  project: Project,
): { id: string; label: string } | null {
  const workspaces = project.workspaces ?? [];
  if (workspaces.length === 0) {
    const legacy = LEGACY_VIEW_BY_CATEGORY[node.category];
    if (!legacy) return null;
    return {
      id: legacy,
      label: legacy === "apis" ? "APIs" : legacy.charAt(0).toUpperCase() + legacy.slice(1),
    };
  }
  const wanted = WORKSPACE_TYPE_BY_CATEGORY[node.category] ?? [];
  for (const type of wanted) {
    const found = workspaces.find((workspace) => workspace.type === type);
    if (found) return { id: found.id, label: found.name };
  }
  const fallback = workspaces[0];
  return fallback ? { id: fallback.id, label: fallback.name } : null;
}

/* ------------------------------------------------------------------ */
/* Three.js node objects                                               */
/* ------------------------------------------------------------------ */

function makeLabelSprite(
  text: string,
  style: LabelStyle,
  yOffset: number,
): THREE.Sprite {
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
    transparent: true,
    depthWrite: false,
    depthTest: false,
    opacity: 0.92,
    fog: false,
  }));
  sprite.position.set(0, yOffset, 0);
  sprite.renderOrder = 20;
  paintLabel(sprite, text, style);
  return sprite;
}

function paintLabel(sprite: THREE.Sprite, text: string, style: LabelStyle): void {
  if (typeof document === "undefined") return;
  const canvas = document.createElement("canvas");
  const bodyFont =
    (typeof window !== "undefined" && window.getComputedStyle(document.body).fontFamily) ||
    '"Instrument Sans", "Inter", system-ui, sans-serif';
  const fontSize = 34;
  const font = `${style.weight} ${fontSize}px ${bodyFont}`;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const shown = shortText(text, 32);
  ctx.font = font;
  const padX = 14;
  const padY = 8;
  const width = Math.max(8, Math.ceil(ctx.measureText(shown).width) + padX * 2);
  const height = fontSize + padY * 2;
  canvas.width = width;
  canvas.height = height;
  const draw = canvas.getContext("2d");
  if (!draw) return;
  draw.font = font;
  draw.textBaseline = "middle";
  draw.shadowColor = "rgba(0, 0, 0, 0.9)";
  draw.shadowBlur = 8;
  draw.fillStyle = style.color;
  draw.fillText(shown, padX, height / 2 + 1);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.minFilter = THREE.LinearFilter;
  texture.generateMipmaps = false;
  const material = sprite.material as THREE.SpriteMaterial;
  const previous = material.map;
  material.map = texture;
  material.needsUpdate = true;
  if (previous) previous.dispose();
  sprite.userData.baseScale = style.scale;
  sprite.userData.labelW = width;
  sprite.userData.labelH = height;
  sprite.scale.set(width * style.scale, height * style.scale, 1);
}

function disposeVisual(visual: NodeVisual): void {
  visual.group.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (mesh.geometry) mesh.geometry.dispose();
    const material = (mesh as unknown as { material?: THREE.Material | THREE.Material[] }).material;
    if (Array.isArray(material)) material.forEach((entry) => entry.dispose());
    else if (material) material.dispose();
  });
  const spriteMaterial = visual.label.material as THREE.SpriteMaterial;
  if (spriteMaterial.map) spriteMaterial.map.dispose();
  spriteMaterial.dispose();
}

function createNodeVisual(node: GNode): NodeVisual {
  const group = new THREE.Group();
  const body = new THREE.Group();
  group.add(body);
  const parts: VisualPart[] = [];
  const base = new THREE.Color(nodeBaseColor(node));
  const isCluster = node.type === "cluster";
  const isProposed = node.status === "proposed" || node.proposedAction === "add";

  const addSolid = (
    geometry: THREE.BufferGeometry,
    color: THREE.Color,
    opacity = 1,
    wireframe = false,
  ) => {
    const material = new THREE.MeshStandardMaterial({
      color,
      roughness: 0.56,
      metalness: 0.18,
      transparent: true,
      opacity,
      wireframe,
      flatShading: true,
    });
    const mesh = new THREE.Mesh(geometry, material);
    body.add(mesh);
    parts.push({ material, kind: "solid", baseColor: color, baseOpacity: opacity });
    return mesh;
  };

  const addWire = (
    geometry: THREE.BufferGeometry,
    color: string,
    opacity: number,
  ) => {
    const material = new THREE.LineBasicMaterial({
      color,
      transparent: true,
      opacity,
      depthWrite: false,
    });
    const lines = new THREE.LineSegments(geometry, material);
    body.add(lines);
    parts.push({
      material,
      kind: "line",
      baseColor: new THREE.Color(color),
      baseOpacity: opacity,
    });
    return lines;
  };

  let radius = 6.5;
  let labelStyle: LabelStyle = { weight: 500, color: "#d9d7d1", scale: 0.225 };

  switch (node.type) {
    case "project": {
      radius = 19;
      addSolid(new THREE.IcosahedronGeometry(12, 0), base, 1);
      addWire(new THREE.EdgesGeometry(new THREE.IcosahedronGeometry(18.5, 1)), "#9d9c96", 0.72);
      const orbit = new THREE.Mesh(
        new THREE.TorusGeometry(25, 0.28, 6, 64),
        new THREE.MeshBasicMaterial({ color: "#75746f", transparent: true, opacity: 0.55, depthWrite: false }),
      );
      orbit.rotation.x = Math.PI / 2.25;
      body.add(orbit);
      parts.push({
        material: orbit.material as THREE.MeshBasicMaterial,
        kind: "line",
        baseColor: new THREE.Color("#75746f"),
        baseOpacity: 0.55,
      });
      labelStyle = { weight: 600, color: "#f6f4ee", scale: 0.29 };
      break;
    }
    case "cluster": {
      radius = 11.5;
      addSolid(new THREE.SphereGeometry(7.6, 20, 14), base, isProposed ? 0.85 : 0.5, true);
      addSolid(new THREE.SphereGeometry(3.6, 16, 12), base, 0.32);
      addWire(new THREE.EdgesGeometry(new THREE.SphereGeometry(11.2, 12, 8)), nodeBaseColor(node), 0.3);
      labelStyle = { weight: 600, color: "#e7e5df", scale: 0.23 };
      break;
    }
    case "service":
      radius = 7.5;
      addSolid(new THREE.BoxGeometry(9.6, 9.6, 9.6), base, isProposed ? 0.85 : 1, isProposed);
      break;
    case "frontend":
      radius = 7.5;
      addSolid(new THREE.BoxGeometry(11.5, 7.4, 2.4), base, isProposed ? 0.85 : 1, isProposed);
      break;
    case "database":
      radius = 7.2;
      addSolid(new THREE.CylinderGeometry(5.8, 5.8, 9, 20), base, isProposed ? 0.85 : 1, isProposed);
      break;
    case "table":
      radius = 5.6;
      addSolid(new THREE.CylinderGeometry(4.7, 4.7, 6.8, 16), base, isProposed ? 0.85 : 1, isProposed);
      break;
    case "api":
      radius = 6.4;
      addSolid(new THREE.OctahedronGeometry(6.4), base, isProposed ? 0.85 : 1, isProposed);
      break;
    case "endpoint":
      radius = 4.2;
      addSolid(new THREE.OctahedronGeometry(4.4), base, isProposed ? 0.85 : 1, isProposed);
      break;
    case "auth": {
      radius = 6.6;
      addSolid(new THREE.SphereGeometry(5.8, 18, 12), base, isProposed ? 0.85 : 0.55, true);
      addSolid(new THREE.SphereGeometry(2.9, 14, 10), base, isProposed ? 0.7 : 0.9, isProposed);
      break;
    }
    case "security":
      radius = 6.6;
      addSolid(new THREE.DodecahedronGeometry(6.4), base, isProposed ? 0.85 : 1, isProposed);
      break;
    case "infrastructure":
      radius = 7;
      addSolid(new THREE.BoxGeometry(11, 4, 11), base, isProposed ? 0.85 : 1, isProposed);
      break;
    case "ai":
      radius = 7;
      addSolid(new THREE.IcosahedronGeometry(6.8, 0), base, isProposed ? 0.85 : 1, isProposed);
      addWire(new THREE.EdgesGeometry(new THREE.IcosahedronGeometry(8.6, 0)), nodeBaseColor(node), 0.35);
      break;
    case "integration":
      radius = 6.4;
      {
        const torus = addSolid(new THREE.TorusGeometry(5.6, 1.6, 10, 24), base, isProposed ? 0.85 : 1, isProposed);
        torus.rotation.x = Math.PI / 2;
      }
      break;
    case "documentation":
      radius = 6;
      addSolid(new THREE.BoxGeometry(7.4, 9.2, 1), base, isProposed ? 0.85 : 1, isProposed);
      break;
    case "decision":
      radius = 6.6;
      {
        const diamond = addSolid(new THREE.OctahedronGeometry(6.2), base, isProposed ? 0.85 : 1, isProposed);
        diamond.scale.set(1, 1.35, 1);
      }
      break;
    case "requirement":
      radius = 6.2;
      addSolid(new THREE.TetrahedronGeometry(7), base, isProposed ? 0.85 : 1, isProposed);
      break;
    case "test":
      radius = 5.2;
      addSolid(new THREE.SphereGeometry(5, 10, 8), base, isProposed ? 0.85 : 1, isProposed);
      break;
    case "monitoring":
      radius = 5.8;
      addSolid(new THREE.ConeGeometry(5.6, 9, 8), base, isProposed ? 0.85 : 1, isProposed);
      break;
    default:
      radius = 6.4;
      addSolid(new THREE.BoxGeometry(8.2, 8.2, 8.2), base, isProposed ? 0.85 : 1, isProposed);
      break;
  }

  if (isCluster && isProposed) {
    /* Cluster nodes are never proposed by the assistant. */
  }

  const displayRadius = radius * BODY_SCALE;
  const labelY = node.type === "project" ? 44 : displayRadius + 15;
  const label = makeLabelSprite(node.name, labelStyle, labelY);
  group.add(label);

  const ringMaterial = new THREE.MeshBasicMaterial({
    color: "#f6f4ee",
    transparent: true,
    opacity: 0,
    depthWrite: false,
    fog: false,
  });
  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(displayRadius + 5.2, 0.42, 6, 56),
    ringMaterial,
  );
  ring.visible = false;
  group.add(ring);

  const proposedRingMaterial = new THREE.MeshBasicMaterial({
    color: PROPOSED_COLOR,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    fog: false,
  });
  const proposedRing = new THREE.Mesh(
    new THREE.TorusGeometry(displayRadius + 6.8, 0.24, 6, 56),
    proposedRingMaterial,
  );
  proposedRing.rotation.x = Math.PI / 2.6;
  proposedRing.visible = false;
  group.add(proposedRing);

  return {
    group,
    body,
    parts,
    label,
    labelStyle,
    radius,
    ring,
    ringMaterial,
    proposedRing,
    proposedRingMaterial,
  };
}

/* ------------------------------------------------------------------ */
/* Component                                                           */
/* ------------------------------------------------------------------ */

export function ProjectContextGraph({
  project,
  onOpenView,
  onApplyProposal,
  onStartPlanning,
  onToast,
  onProjectReload,
}: GraphProps) {
  const { user } = useAuth();
  const { selections, selectSingle, removeSelection, clearSelection } = useSelection();
  const reduce = useReducedMotion();
  const reduceRef = useRef(Boolean(reduce));
  reduceRef.current = Boolean(reduce);

  const [buildAttempt, setBuildAttempt] = useState(0);
  const [graphKey, setGraphKey] = useState(0);
  const [webgl, setWebgl] = useState<boolean | null>(null);
  const [ready, setReady] = useState(false);

  const built = useMemo(() => {
    void buildAttempt;
    try {
      const base = buildProjectContextGraph(project);
      return { base, error: "" };
    } catch (cause) {
      return {
        base: null as ProjectContextGraph | null,
        error:
          cause instanceof Error
            ? cause.message
            : "The graph could not be built from this project.",
      };
    }
  }, [project, buildAttempt]);

  /* Proposal overlay is merged by the component so the base graph stays pure. */
  const [proposal, setProposal] = useState<GraphChangeProposal | null>(null);
  const graph = useMemo(() => {
    if (!built.base) return null;
    try {
      return proposal ? buildProjectContextGraph(project, proposal) : built.base;
    } catch {
      return built.base;
    }
  }, [built, project, proposal]);

  const baseGraph = built.base;
  const graphRef = useRef<ProjectContextGraph | null>(graph);
  graphRef.current = graph;

  /* ---------- Interaction state ---------- */

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selectedIdRef = useRef<string | null>(null);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [highlightIds, setHighlightIds] = useState<Set<string>>(new Set());
  const highlightIdsRef = useRef<Set<string>>(new Set());
  const [highlightEdgeIds, setHighlightEdgeIds] = useState<Set<string>>(new Set());
  const highlightEdgeIdsRef = useRef<Set<string>>(new Set());
  const [filter, setFilter] = useState<"all" | GraphCategory>("all");
  const filterRef = useRef<"all" | GraphCategory>("all");
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const collapsedRef = useRef<Set<string>>(new Set());
  const [showLabels, setShowLabels] = useState(true);
  const showLabelsRef = useRef(true);
  const [showRelationships, setShowRelationships] = useState(true);
  const showRelationshipsRef = useRef(true);
  const hoveredRef = useRef<string | null>(null);
  selectedIdRef.current = selectedId;
  highlightIdsRef.current = highlightIds;
  highlightEdgeIdsRef.current = highlightEdgeIds;
  filterRef.current = filter;
  collapsedRef.current = collapsed;
  showLabelsRef.current = showLabels;
  showRelationshipsRef.current = showRelationships;

  const [query, setQuery] = useState("");
  const [resultsOpen, setResultsOpen] = useState(false);
  const [activeResult, setActiveResult] = useState(0);
  const searchWrapRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const [aiPrompt, setAiPrompt] = useState("");
  const [promptsOpen, setPromptsOpen] = useState(false);
  const [mapPoints, setMapPoints] = useState<MapPoint[]>([]);
  const [aiHistory, setAiHistory] = useState<Array<{ role: "user" | "assistant"; content: string }>>([]);
  const [aiBusy, setAiBusy] = useState(false);
  const [approveBusy, setApproveBusy] = useState(false);
  const [aiResult, setAiResult] = useState<GraphQueryResult | null>(null);
  const [actionProposal, setActionProposal] = useState<ActionProposal | null>(null);
  const [actionBusy, setActionBusy] = useState(false);
  const [aiError, setAiError] = useState("");
  const [aiNote, setAiNote] = useState("");
  const lastPromptRef = useRef("");

  const [isFullscreen, setIsFullscreen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const mountRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });

  /* ---------- Three refs ---------- */

  const fgRef = useRef<ForceGraphMethods | undefined>(undefined);
  const nodeObjsRef = useRef<Map<string, GNode>>(new Map());
  const visualsRef = useRef<Map<string, NodeVisual>>(new Map());
  const allNodesRef = useRef<GNode[]>([]);
  const nodesRef = useRef<Map<string, GNode>>(new Map());
  const layoutRef = useRef<Map<string, { x: number; y: number; z: number }>>(new Map());
  const sceneReadyRef = useRef(false);
  const didInitialFitRef = useRef(false);
  const fitSettledRef = useRef(false);
  const userCameraRef = useRef(false);
  const tickCountRef = useRef(0);
  const pendingSelectRef = useRef<string | null>(null);
  const [fgData, setFgData] = useState<{ nodes: GNode[]; links: GLink[] }>({
    nodes: [],
    links: [],
  });

  const isEmpty = Boolean(graph?.isEmpty);
  const buildError = built.error;

  /* ---------- WebGL probe ---------- */

  const probeWebgl = useCallback(() => {
    try {
      const canvas = document.createElement("canvas");
      const context =
        canvas.getContext("webgl2") ||
        canvas.getContext("webgl") ||
        canvas.getContext("experimental-webgl");
      setWebgl(Boolean(context));
    } catch {
      setWebgl(false);
    }
  }, []);

  useEffect(() => {
    probeWebgl();
  }, [probeWebgl]);

  /* ---------- Reset when the project changes ---------- */

  useEffect(() => {
    setSelectedId(null);
    setSelectedEdgeId(null);
    setHighlightIds(new Set());
    setHighlightEdgeIds(new Set());
    setFilter("all");
    setCollapsed(new Set());
    setShowLabels(true);
    setShowRelationships(true);
    setQuery("");
    setResultsOpen(false);
    setAiPrompt("");
    setAiResult(null);
    setAiError("");
    setAiNote("");
    setProposal(null);
    setReady(false);
    setFgData({ nodes: [], links: [] });
    didInitialFitRef.current = false;
    fitSettledRef.current = false;
    userCameraRef.current = false;
    sceneReadyRef.current = false;
    layoutRef.current.clear();
    for (const visual of visualsRef.current.values()) disposeVisual(visual);
    visualsRef.current.clear();
    nodeObjsRef.current.clear();
    allNodesRef.current = [];
    nodesRef.current = new Map();
    pendingSelectRef.current = null;
  }, [project.id]);

  /* ---------- Derived graph structures ---------- */

  const allGraphNodes = graph?.nodes ?? [];
  const nodeById = useMemo(
    () => new Map(allGraphNodes.map((node) => [node.id, node])),
    [allGraphNodes],
  );
  const selectedNode = selectedId ? nodeById.get(selectedId) ?? null : null;
  const selectedEdge = selectedEdgeId ? graph?.edges.find((edge) => edge.id === selectedEdgeId) ?? null : null;

  useEffect(() => {
    if (!selectedNode) return;
    selectSingle({
      id: selectedNode.id,
      kind: "pcg_node",
      module: "graph",
      name: selectedNode.name,
      description: selectedNode.description,
      metadata: {
        type: selectedNode.type,
        category: selectedNode.category,
        status: selectedNode.status,
        provenance: selectedNode.provenance,
      },
    });
  }, [selectedNode, selectSingle]);

  const presentCategories = useMemo(() => {
    const counts = new Map<GraphCategory, number>();
    for (const node of allGraphNodes) {
      if (node.type === "project") continue;
      counts.set(node.category, (counts.get(node.category) ?? 0) + 1);
    }
    return GRAPH_CATEGORIES.filter((category) => counts.has(category)).map((category) => ({
      category,
      count: counts.get(category) ?? 0,
    }));
  }, [allGraphNodes]);

  const visibleIds = useMemo(() => {
    const ids = new Set<string>();
    for (const node of allGraphNodes) {
      if (node.type === "cluster" || node.type === "project") {
        if (node.type === "project") ids.add(node.id);
        else if (
          filter === "all" ||
          node.category === filter ||
          (!collapsed.has(node.id) &&
            allGraphNodes.some(
              (child) => child.parentId === node.id && child.category === filter,
            ))
        ) {
          ids.add(node.id);
        }
        continue;
      }
      if (filter !== "all" && node.category !== filter) continue;
      if (node.parentId && collapsed.has(node.parentId)) continue;
      ids.add(node.id);
    }
    return ids;
  }, [allGraphNodes, filter, collapsed]);
  const visibleIdsRef = useRef<Set<string>>(new Set());
  visibleIdsRef.current = visibleIds;

  const active: Subset = useMemo(() => {
    if (highlightIds.size > 0 || highlightEdgeIds.size > 0) {
      const nodes = new Set<string>(highlightIds);
      for (const edge of graph?.edges ?? []) {
        if (highlightEdgeIds.has(edge.id)) {
          nodes.add(edge.sourceNodeId);
          nodes.add(edge.targetNodeId);
        }
      }
      return { nodes, edges: new Set(highlightEdgeIds), mode: "ai" };
    }
    if (selectedId) {
      const selected = nodeById.get(selectedId);
      if (!selected) return null;
      const nodes = new Set<string>([selectedId]);
      const edges = new Set<string>();
      if (selected.type === "cluster") {
        if (selected.parentId) nodes.add(selected.parentId);
        for (const child of allGraphNodes) {
          if (child.parentId === selectedId && child.type !== "cluster") nodes.add(child.id);
        }
        for (const edge of graph?.edges ?? []) {
          if (edge.relationshipType === "contains") {
            if (
              (edge.sourceNodeId === selectedId && nodes.has(edge.targetNodeId)) ||
              (edge.targetNodeId === selectedId && nodes.has(edge.sourceNodeId))
            ) {
              edges.add(edge.id);
            }
          } else if (nodes.has(edge.sourceNodeId) && nodes.has(edge.targetNodeId)) {
            edges.add(edge.id);
          }
        }
      } else {
        if (selected.parentId) nodes.add(selected.parentId);
        for (const edge of graph?.edges ?? []) {
          if (edge.relationshipType === "contains") continue;
          if (edge.sourceNodeId === selectedId) {
            nodes.add(edge.targetNodeId);
            edges.add(edge.id);
          } else if (edge.targetNodeId === selectedId) {
            nodes.add(edge.sourceNodeId);
            edges.add(edge.id);
          }
        }
      }
      return { nodes, edges, mode: "selected" };
    }
    return null;
  }, [allGraphNodes, graph, highlightEdgeIds, highlightIds, nodeById, selectedId]);
  const activeRef = useRef<Subset>(null);
  activeRef.current = active;

  /* ---------- Visual state ---------- */

  const applyVisuals = useCallback(() => {
    const currentActive = activeRef.current;
    const selected = selectedIdRef.current;
    const hovered = hoveredRef.current;
    const map = nodesRef.current;
    const dim = new THREE.Color(DIM_COLOR);
    for (const [id, visual] of visualsRef.current) {
      const node = map.get(id);
      if (!node) continue;
      const isSelected = selected === id;
      const isHovered = hovered === id;
      const isActive = !currentActive || currentActive.nodes.has(id);
      const isProposed =
        node.status === "proposed" || node.proposedAction === "add";
      const isRemoval = node.proposedAction === "remove";
      const base = new THREE.Color(nodeBaseColor(node));
      for (const part of visual.parts) {
        const material = part.material;
        if (material instanceof THREE.MeshStandardMaterial) {
          if (part.kind === "solid") {
            material.color.copy(isActive ? base : dim);
            material.opacity =
              part.baseOpacity *
              (isActive ? (isRemoval ? 0.34 : 1) : 0.14);
            material.emissive.copy(isSelected && isActive ? base : new THREE.Color("#000000"));
            material.emissiveIntensity = isSelected ? 0.38 : isHovered ? 0.16 : 0;
          } else {
            material.color.copy(isActive ? part.baseColor : dim);
            material.opacity = part.baseOpacity * (isActive ? 1 : 0.2);
          }
        } else if (material instanceof THREE.MeshBasicMaterial) {
          material.color.copy(isActive ? part.baseColor : dim);
          material.opacity = part.baseOpacity * (isActive ? 1 : 0.25);
        } else if (material instanceof THREE.LineBasicMaterial) {
          material.color.copy(isActive ? part.baseColor : dim);
          material.opacity = part.baseOpacity * (isActive ? 1 : 0.2);
        }
      }
      const scale = isSelected ? 1.13 : isHovered ? 1.06 : 1;
      visual.body.scale.setScalar(scale * BODY_SCALE);
      visual.ring.visible = isSelected && !isRemoval;
      visual.ringMaterial.opacity = isSelected ? 0.95 : 0;
      const showProposed = isProposed || isRemoval;
      visual.proposedRing.visible = showProposed;
      visual.proposedRingMaterial.color.set(isRemoval ? "#b9a37e" : PROPOSED_COLOR);
      visual.proposedRingMaterial.opacity = showProposed
        ? isActive
          ? 0.8
          : 0.15
        : 0;
    }
  }, []);

  const refreshLabels = useCallback(() => {
    const camera = fgRef.current?.camera();
    const map = nodesRef.current;
    const selected = selectedIdRef.current;
    const hovered = hoveredRef.current;
    const showAll = showLabelsRef.current;
    const activeSet = activeRef.current;
    const filterNow = filterRef.current;
    const collapsedNow = collapsedRef.current;
    const all = allNodesRef.current;
    for (const [id, visual] of visualsRef.current) {
      const node = map.get(id);
      if (!node) continue;
      if (!isNodeVisibleIn(node, filterNow, collapsedNow, all)) {
        visual.label.visible = false;
        continue;
      }
      const forced =
        id === selected ||
        id === hovered ||
        (activeSet?.mode === "ai" && activeSet.nodes.has(id));
      let visible = false;
      if (forced) visible = true;
      else if (!showAll) visible = false;
      else if (node.type === "project" || node.type === "cluster") visible = true;
      else if (camera) {
        /* Item labels appear when zoomed in or focused near a cluster. */
        const controls = fgRef.current?.controls() as
          | { target?: THREE.Vector3 }
          | undefined;
        const target = controls?.target ?? new THREE.Vector3(0, 0, 0);
        const zoomDistance = camera.position.distanceTo(target);
        const dx = (node.x ?? 0) - camera.position.x;
        const dy = (node.y ?? 0) - camera.position.y;
        const dz = (node.z ?? 0) - camera.position.z;
        const nodeDistance = Math.sqrt(dx * dx + dy * dy + dz * dz);
        visible = zoomDistance < 620 || nodeDistance < 360;
      }
      /* Show every visible node label so dense clusters stay readable. */
      if (showAll && visibleIdsRef.current.has(id)) visible = true;
      visual.label.visible = visible;
      const material = visual.label.material as THREE.SpriteMaterial;
      const isDimmed = Boolean(activeSet) && !activeSet!.nodes.has(id);
      material.opacity = forced
        ? 1
        : isDimmed
          ? 0.22
          : node.type === "project"
            ? 0.96
            : node.type === "cluster"
              ? 0.9
              : 0.82;
      if (visible && camera) {
        /* Keep labels at a steady screen size while orbiting and zooming. */
        const lx = (node.x ?? 0) - camera.position.x;
        const ly = (node.y ?? 0) - camera.position.y;
        const lz = (node.z ?? 0) - camera.position.z;
        const labelDistance = Math.sqrt(lx * lx + ly * ly + lz * lz);
        const viewHeight =
          (fgRef.current?.renderer?.() as { domElement?: HTMLCanvasElement } | undefined)
            ?.domElement?.clientHeight ||
          (typeof window !== "undefined" ? window.innerHeight : 900);
        const factor = THREE.MathUtils.clamp(
          labelDistance / Math.max(320, viewHeight * 0.95),
          0.3,
          2.6,
        );
        const baseScale = Number(visual.label.userData.baseScale) || 0.2;
        const labelW = Number(visual.label.userData.labelW) || 50;
        const labelH = Number(visual.label.userData.labelH) || 50;
        visual.label.scale.set(
          labelW * baseScale * factor,
          labelH * baseScale * factor,
          1,
        );
      }
    }
  }, []);

  const refreshClusterLabels = useCallback(() => {
    const collapsedNow = collapsedRef.current;
    const map = nodesRef.current;
    const all = allNodesRef.current;
    for (const [id, visual] of visualsRef.current) {
      const node = map.get(id);
      if (!node || node.type !== "cluster") continue;
      const count = all.filter(
        (child) => child.parentId === id && child.type !== "cluster",
      ).length;
      const text = collapsedNow.has(id) ? `${node.name} · ${count}` : node.name;
      paintLabel(visual.label, text, visual.labelStyle);
    }
  }, []);

  const frameNodes = useCallback((ids: string[]) => {
    const fg = fgRef.current;
    if (!fg) return;
    const nodes = ids
      .map((id) => nodeObjsRef.current.get(id))
      .filter((node): node is GNode => Boolean(node));
    if (nodes.length === 0) return;
    const duration = reduceRef.current ? 0 : 750;
    if (nodes.length === 1) {
      const node = nodes[0];
      const x = node.x ?? 0;
      const y = node.y ?? 0;
      const z = node.z ?? 0;
      const dist =
        node.type === "project" ? 700 : node.type === "cluster" ? 420 : 300;
      const dir = new THREE.Vector3(0.36, 0.4, 1).normalize();
      fg.cameraPosition(
        { x: x + dir.x * dist, y: y + dir.y * dist, z: z + dir.z * dist },
        { x, y, z },
        duration,
      );
      return;
    }
    let cx = 0;
    let cy = 0;
    let cz = 0;
    for (const node of nodes) {
      cx += node.x ?? 0;
      cy += node.y ?? 0;
      cz += node.z ?? 0;
    }
    cx /= nodes.length;
    cy /= nodes.length;
    cz /= nodes.length;
    let spread = 0;
    for (const node of nodes) {
      const dx = (node.x ?? 0) - cx;
      const dy = (node.y ?? 0) - cy;
      const dz = (node.z ?? 0) - cz;
      spread = Math.max(spread, Math.sqrt(dx * dx + dy * dy + dz * dz));
    }
    const dist = Math.min(1150, Math.max(560, spread * 2.5 + 260));
    const dir = new THREE.Vector3(0.32, 0.38, 1).normalize();
    fg.cameraPosition(
      { x: cx + dir.x * dist, y: cy + dir.y * dist, z: cz + dir.z * dist },
      { x: cx, y: cy, z: cz },
      duration,
    );
  }, []);

  const zoomToFitVisible = useCallback((duration = 650) => {
    const fg = fgRef.current;
    if (!fg) return;
    fg.zoomToFit(reduceRef.current ? 0 : duration, 48, (node) =>
      visibleIdsRef.current.has(String((node as NodeObject).id)),
    );
  }, []);

  const resetCamera = useCallback(() => {
    const fg = fgRef.current;
    if (!fg) return;
    fg.cameraPosition(
      { x: 250, y: 180, z: 620 },
      { x: 0, y: 0, z: 0 },
      reduceRef.current ? 0 : 700,
    );
  }, []);

  const zoomBy = useCallback((factor: number) => {
    const fg = fgRef.current;
    if (!fg) return;
    const camera = fg.camera();
    const controls = fg.controls() as { target?: THREE.Vector3 };
    const target = controls?.target ?? new THREE.Vector3(0, 0, 0);
    const dir = new THREE.Vector3().subVectors(camera.position, target);
    if (dir.length() < 1) dir.set(0, 0, 1);
    dir.multiplyScalar(factor);
    const next = new THREE.Vector3().addVectors(target, dir);
    fg.cameraPosition(
      { x: next.x, y: next.y, z: next.z },
      { x: target.x, y: target.y, z: target.z },
      reduceRef.current ? 0 : 260,
    );
  }, []);

  /* ---------- Sync graph data into reusable node objects ---------- */

  const ensurePosition = useCallback((node: ContextNode, current: ProjectContextGraph) => {
    const cached = layoutRef.current.get(node.id);
    if (cached) return cached;
    let position: { x: number; y: number; z: number };
    if (node.type === "project") {
      position = { x: 0, y: 0, z: 0 };
    } else if (node.type === "cluster") {
      const clusters = current.nodes.filter((entry) => entry.type === "cluster");
      const index = Math.max(0, clusters.findIndex((entry) => entry.id === node.id));
      const angle = (index / Math.max(1, clusters.length)) * Math.PI * 2;
      const radius = 228 + Math.min(92, clusters.length * 8) + Math.sin(index * 2.1) * 26;
      position = {
        x: Math.cos(angle) * radius,
        y: Math.sin(index * 2.3) * 88,
        z: Math.sin(angle) * radius,
      };
    } else {
      const parent = node.parentId ? layoutRef.current.get(node.parentId) : null;
      const base = parent ?? { x: 0, y: 0, z: 0 };
      const hash = hashString(node.id);
      const angle = ((hash % 360) / 180) * Math.PI;
      const radius = 48 + (hash % 6) * 10;
      const yOffset = (((hash >> 4) % 9) - 4) * 13;
      position = {
        x: base.x + Math.cos(angle) * radius,
        y: base.y + yOffset + Math.sin(angle) * 12,
        z: base.z + Math.sin(angle) * radius,
      };
    }
    layoutRef.current.set(node.id, position);
    return position;
  }, []);

  const syncGraphData = useCallback((current: ProjectContextGraph) => {
    const present = new Set(current.nodes.map((node) => node.id));
    for (const [id, visual] of Array.from(visualsRef.current.entries())) {
      if (!present.has(id)) {
        disposeVisual(visual);
        visualsRef.current.delete(id);
      }
    }
    for (const id of Array.from(nodeObjsRef.current.keys())) {
      if (!present.has(id)) nodeObjsRef.current.delete(id);
    }

    const ordered: GNode[] = [];
    for (const node of current.nodes) {
      const existing = nodeObjsRef.current.get(node.id);
      if (existing) {
        const keep = {
          x: existing.x,
          y: existing.y,
          z: existing.z,
          vx: existing.vx,
          vy: existing.vy,
          vz: existing.vz,
          fx: existing.fx,
          fy: existing.fy,
          fz: existing.fz,
        };
        Object.assign(existing, node, keep);
        ordered.push(existing);
      } else {
        const position = ensurePosition(node, current);
        const created: GNode = { ...node, ...position };
        if (node.type === "project") {
          created.fx = 0;
          created.fy = 0;
          created.fz = 0;
        }
        nodeObjsRef.current.set(node.id, created);
        ordered.push(created);
      }
    }

    const visible = new Set(ordered.map((node) => node.id));
    const links: GLink[] = current.edges
      .filter((edge) => visible.has(edge.sourceNodeId) && visible.has(edge.targetNodeId))
      .map((edge) => ({
        ...edge,
        source: edge.sourceNodeId,
        target: edge.targetNodeId,
      }));

    allNodesRef.current = ordered;
    nodesRef.current = nodeObjsRef.current;
    setFgData({ nodes: ordered, links });
  }, [ensurePosition]);

  useEffect(() => {
    if (!graph || isEmpty || buildError || webgl === false) return;
    syncGraphData(graph);
  }, [graph, isEmpty, buildError, webgl, syncGraphData]);

  /* Node visuals are created once per node id and cached. */
  const nodeObjectFor = useCallback((node: object) => {
    const entry = node as GNode;
    let visual = visualsRef.current.get(entry.id);
    if (!visual) {
      visual = createNodeVisual(entry);
      visualsRef.current.set(entry.id, visual);
    }
    return visual.group;
  }, []);

  /* ---------- Visual refresh effects ---------- */

  useEffect(() => {
    applyVisuals();
    refreshLabels();
  }, [active, visibleIds, filter, collapsed, showLabels, showRelationships, graph, selectedId, applyVisuals, refreshLabels]);

  useEffect(() => {
    refreshClusterLabels();
    refreshLabels();
  }, [collapsed, graph, refreshClusterLabels, refreshLabels]);

  /* A fresh container object makes the force-graph digest node and link
     visibility again. The library does not bring back nodes that were hidden
     by a previous filter or collapse without this pass. */
  const fgDisplayData = useMemo(
    () => ({ nodes: fgData.nodes, links: fgData.links }),
    [fgData, filter, collapsed, showRelationships],
  );

  /* ---------- Scene setup: lights, fog, forces, controls ---------- */

  useEffect(() => {
    if (!ready && fgData.nodes.length === 0) return;
    const fg = fgRef.current;
    if (!fg) return;
    let boundControls: {
      addEventListener?: (type: string, listener: () => void) => void;
      removeEventListener?: (type: string, listener: () => void) => void;
    } | null = null;
    const onControlsChange = () => refreshLabels();
    const onControlsStart = () => {
      userCameraRef.current = true;
    };
    const timer = window.setTimeout(() => {
      const instance = fgRef.current;
      if (!instance) return;
      if (!sceneReadyRef.current) {
        sceneReadyRef.current = true;
        const scene = instance.scene();
        scene.fog = new THREE.FogExp2(0x070707, 0.00072);
        const key = new THREE.DirectionalLight(0xffffff, 2.1);
        key.position.set(190, 250, 280);
        const fill = new THREE.DirectionalLight(0xbfc0c4, 0.75);
        fill.position.set(-220, -140, -160);
        const rim = new THREE.DirectionalLight(0xffffff, 0.55);
        rim.position.set(-80, 180, -260);
        instance.lights([
          new THREE.AmbientLight(0xffffff, 1.15),
          key,
          fill,
          rim,
        ]);
        try {
          const controls = instance.controls() as {
            minDistance?: number;
            maxDistance?: number;
            enablePan?: boolean;
            enableDamping?: boolean;
            dampingFactor?: number;
            rotateSpeed?: number;
            zoomSpeed?: number;
          };
          controls.minDistance = 70;
          controls.maxDistance = 2400;
          controls.enablePan = true;
          controls.enableDamping = true;
          controls.dampingFactor = 0.12;
          controls.rotateSpeed = 0.72;
          controls.zoomSpeed = 0.85;
        } catch {
          /* Controls keep their defaults. */
        }
      }
      const charge = instance.d3Force("charge") as
        | { strength?: (value: number) => void; distanceMax?: (value: number) => void }
        | undefined;
      charge?.strength?.(-320);
      charge?.distanceMax?.(1400);
      const link = instance.d3Force("link") as
        | {
            distance?: (value: (link: GLink) => number) => void;
            strength?: (value: (link: GLink) => number) => void;
          }
        | undefined;
      link?.distance?.((entry) => {
        if (entry.relationshipType === "contains") {
          return entry.sourceNodeId.startsWith("project:") ? 390 : 82;
        }
        return 168;
      });
      link?.strength?.((entry) => (entry.relationshipType === "contains" ? 0.32 : 0.16));
      for (const axis of ["x", "y", "z"]) {
        const force = instance.d3Force(axis) as
          | { strength?: (value: number) => void }
          | undefined;
        force?.strength?.(0.028);
      }
      try {
        boundControls = instance.controls() as typeof boundControls;
        boundControls?.addEventListener?.("change", onControlsChange);
        boundControls?.addEventListener?.("start", onControlsStart);
      } catch {
        /* Camera label refresh stays on engine ticks. */
      }
    }, 0);
    return () => {
      window.clearTimeout(timer);
      boundControls?.removeEventListener?.("change", onControlsChange);
      boundControls?.removeEventListener?.("start", onControlsStart);
    };
  }, [fgData.nodes.length, ready, refreshLabels]);

  /* ---------- Container measurement ---------- */

  const showCanvas = !isEmpty && !buildError && webgl !== false;

  useEffect(() => {
    if (!showCanvas) return;
    const el = mountRef.current;
    if (!el) return;
    const update = () => {
      const rect = el.getBoundingClientRect();
      const w = Math.max(0, Math.round(rect.width));
      const h = Math.max(0, Math.round(rect.height));
      setSize((prev) => (prev.w === w && prev.h === h ? prev : { w, h }));
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, [showCanvas, graphKey, isEmpty, buildError, webgl]);

  /* ---------- Fullscreen ---------- */

  useEffect(() => {
    const onChange = () => setIsFullscreen(document.fullscreenElement === rootRef.current);
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);

  const toggleFullscreen = () => {
    const el = rootRef.current;
    if (!el) return;
    if (document.fullscreenElement === el) {
      void document.exitFullscreen().catch(() => undefined);
    } else if (el.requestFullscreen) {
      void el.requestFullscreen().catch(() => undefined);
    }
  };

  /* ---------- Engine callbacks ---------- */

  const refreshMinimap = useCallback(() => {
    const points: MapPoint[] = [];
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const node of nodeObjsRef.current.values()) {
      if (node.type === "project") continue;
      if (!visibleIdsRef.current.has(node.id)) continue;
      const x = Number(node.x ?? 0);
      const y = Number(node.y ?? 0);
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);
      points.push({ id: node.id, name: node.name, x, y, category: node.category });
    }
    if (points.length === 0) {
      setMapPoints([]);
      return;
    }
    const spanX = Math.max(1, maxX - minX);
    const spanY = Math.max(1, maxY - minY);
    setMapPoints(points.map((point) => ({ ...point, x: 8 + ((point.x - minX) / spanX) * 144, y: 8 + ((point.y - minY) / spanY) * 84 })));
  }, []);

  const handleEngineTick = () => {
    tickCountRef.current += 1;
    if (!ready) setReady(true);
    if (!didInitialFitRef.current) {
      didInitialFitRef.current = true;
      window.setTimeout(() => {
        const fg = fgRef.current;
        if (!fg) return;
        /* Start at a three-quarter angle so depth is visible in the fit. */
        fg.cameraPosition(
          { x: 250, y: 180, z: 640 },
          { x: 0, y: 0, z: 0 },
          0,
        );
        zoomToFitVisible(0);
      }, 70);
    }
    if (tickCountRef.current % 4 === 0) refreshLabels();
    if (tickCountRef.current % 20 === 0) refreshMinimap();
  };

  const handleEngineStop = () => {
    for (const node of nodeObjsRef.current.values()) {
      if (node.type === "project") {
        node.fx = 0;
        node.fy = 0;
        node.fz = 0;
      } else if (node.fx == null && node.x != null) {
        node.fx = node.x;
        node.fy = node.y;
        node.fz = node.z;
      }
    }
    refreshClusterLabels();
    refreshLabels();
    refreshMinimap();
    if (
      didInitialFitRef.current &&
      !fitSettledRef.current &&
      !userCameraRef.current &&
      !selectedIdRef.current
    ) {
      /* Fit once more after the forces settle so no node sits off-screen. */
      fitSettledRef.current = true;
      window.setTimeout(() => zoomToFitVisible(reduceRef.current ? 0 : 480), 30);
    }
    if (pendingSelectRef.current) {
      const id = pendingSelectRef.current;
      pendingSelectRef.current = null;
      if (nodeObjsRef.current.has(id)) {
        setSelection(id);
        window.setTimeout(() => frameNodes([id]), 40);
      }
    }
  };

  /* ---------- Selection, cluster, filter ---------- */

  const setSelection = useCallback((id: string | null) => {
    selectedIdRef.current = id;
    setSelectedId(id);
  }, []);

  const clearHighlights = useCallback(() => {
    highlightIdsRef.current = new Set();
    highlightEdgeIdsRef.current = new Set();
    setHighlightIds(new Set());
    setHighlightEdgeIds(new Set());
  }, []);

  const toggleCluster = useCallback((clusterId: string) => {
    const next = new Set(collapsedRef.current);
    if (next.has(clusterId)) next.delete(clusterId);
    else next.add(clusterId);
    collapsedRef.current = next;
    setCollapsed(next);
    const current = selectedIdRef.current;
    if (current) {
      const node = nodesRef.current.get(current);
      if (node?.parentId === clusterId && next.has(clusterId)) setSelection(null);
    }
  }, [setSelection]);

  const selectAndFocus = useCallback((id: string, focus = true) => {
    const node = nodeObjsRef.current.get(id);
    if (!node) return;
    const activeFilter = filterRef.current;
    if (activeFilter !== "all") {
      if (node.type === "cluster") {
        if (node.category !== activeFilter) {
          filterRef.current = "all";
          setFilter("all");
        }
      } else if (node.category !== activeFilter) {
        filterRef.current = "all";
        setFilter("all");
      }
    }
    if (node.parentId && collapsedRef.current.has(node.parentId)) {
      const next = new Set(collapsedRef.current);
      next.delete(node.parentId);
      collapsedRef.current = next;
      setCollapsed(next);
    }
    setSelectedEdgeId(null);
    setSelection(id);
    setResultsOpen(false);
    if (focus) {
      window.setTimeout(() => frameNodes([id]), 40);
    }
  }, [frameNodes, setSelection]);

  const handleNodeClick = (node: object, event: MouseEvent) => {
    const entry = node as GNode;
    if (event && event.detail >= 2) {
      if (entry.type === "cluster") {
        toggleCluster(entry.id);
        setSelection(entry.id);
        return;
      }
      if (entry.type === "project") {
        zoomToFitVisible();
        return;
      }
    }
    setSelectedEdgeId(null);
    setSelection(entry.id);
  };

  const handleLinkClick = (link: object) => {
    const entry = link as GLink;
    setSelection(null);
    setSelectedEdgeId(entry.id);
  };

  const handleNodeHover = (node: object | null) => {
    hoveredRef.current = node ? (node as GNode).id : null;
    applyVisuals();
    refreshLabels();
    if (mountRef.current) {
      mountRef.current.style.cursor = node ? "pointer" : "grab";
    }
  };

  const handleNodeDragEnd = (node: object) => {
    const entry = node as GNode;
    if (entry.type === "project") {
      entry.fx = 0;
      entry.fy = 0;
      entry.fz = 0;
      return;
    }
    if (entry.x != null) {
      entry.fx = entry.x;
      entry.fy = entry.y;
      entry.fz = entry.z;
    }
  };

  const handleBackgroundClick = () => {
    setSelection(null);
    setSelectedEdgeId(null);
  };

  /* ---------- Search ---------- */

  const searchResults = useMemo(() => {
    const term = query.trim().toLowerCase();
    if (!term) return [];
    const tokens = term.split(/\s+/).filter(Boolean);
    const list = allGraphNodes.filter((node) => {
      const haystack = `${node.name} ${node.description} ${GRAPH_NODE_TYPE_LABELS[node.type]} ${CATEGORY_META[node.category].label} ${nodeById.get(node.parentId ?? "")?.name ?? ""}`.toLowerCase();
      return tokens.every((token) => haystack.includes(token));
    });
    return list
      .map((node) => {
        const name = node.name.toLowerCase();
        let score = 0;
        if (name === term) score += 20;
        else if (name.startsWith(term)) score += 12;
        else if (name.includes(term)) score += 8;
        if (node.type === "project") score -= 6;
        if (node.type === "cluster") score -= 2;
        if (node.status === "proposed") score -= 1;
        return { node, score };
      })
      .sort((a, b) => b.score - a.score || a.node.name.localeCompare(b.node.name))
      .slice(0, 8)
      .map((entry) => entry.node);
  }, [allGraphNodes, nodeById, query]);

  const resultsVisible = resultsOpen && query.trim().length > 0;

  useEffect(() => {
    setActiveResult(0);
  }, [query]);

  useEffect(() => {
    if (!resultsOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (
        event.target instanceof Node &&
        searchWrapRef.current &&
        !searchWrapRef.current.contains(event.target)
      ) {
        setResultsOpen(false);
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [resultsOpen]);

  const handleSearchKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setResultsOpen(true);
      setActiveResult((index) =>
        searchResults.length === 0 ? 0 : (index + 1) % searchResults.length,
      );
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setResultsOpen(true);
      setActiveResult((index) =>
        searchResults.length === 0
          ? 0
          : (index - 1 + searchResults.length) % searchResults.length,
      );
    } else if (event.key === "Enter") {
      const target = searchResults[activeResult] ?? searchResults[0];
      if (target) {
        event.preventDefault();
        selectAndFocus(target.id, true);
      }
    } else if (event.key === "Escape") {
      setResultsOpen(false);
      event.currentTarget.blur();
    }
  };

  /* ---------- Filters ---------- */

  const changeFilter = (next: "all" | GraphCategory) => {
    filterRef.current = next;
    setFilter(next);
    const current = selectedIdRef.current;
    if (current && next !== "all") {
      const node = nodesRef.current.get(current);
      if (node) {
        if (node.type === "project") return;
        if (node.type === "cluster") {
          if (
            node.category !== next &&
            !allNodesRef.current.some(
              (child) => child.parentId === current && child.category === next,
            )
          ) {
            setSelection(null);
          }
        } else if (node.category !== next) {
          setSelection(null);
        }
      }
    }
  };

  /* ---------- Keyboard shortcuts ---------- */

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        if (resultsOpen) {
          setResultsOpen(false);
          return;
        }
        if (selectedIdRef.current) {
          setSelection(null);
          return;
        }
        if (highlightIdsRef.current.size > 0 || highlightEdgeIdsRef.current.size > 0) {
          clearHighlights();
        }
        return;
      }
      if (
        event.key === "/" &&
        !isTypingTarget(event.target) &&
        !event.metaKey &&
        !event.ctrlKey &&
        !event.altKey
      ) {
        event.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [clearHighlights, resultsOpen, setSelection]);

  /* ---------- Mind assistant ---------- */

  const nodeNameFor = useCallback((id: string) => {
    return (
      graphRef.current?.nodes.find((node) => node.id === id)?.name ??
      baseGraph?.nodes.find((node) => node.id === id)?.name ??
      "Unknown"
    );
  }, [baseGraph]);

  const runQuery = async (rawPrompt: string) => {
    const prompt = rawPrompt.trim();
    if (!prompt || aiBusy || !baseGraph) return;
    lastPromptRef.current = prompt;
    setAiBusy(true);
    setAiError("");
    setAiNote("");
    try {
      const result = await graphService.query(prompt, baseGraph, {
        userId: user?.id,
        projectId: project.id,
        history: aiHistory,
        selections,
        pendingProposal: actionProposal,
      });
      setAiHistory((prev) => [
        ...prev.slice(-8),
        { role: "user", content: prompt },
        { role: "assistant", content: result.answer },
      ]);
      setAiResult(result);
      setProposal(result.proposal);
      setActionProposal(result.actionProposal);
      const nodeIds = new Set(result.nodeIds);
      const edgeIds = new Set(result.edgeIds);
      highlightIdsRef.current = nodeIds;
      highlightEdgeIdsRef.current = edgeIds;
      setHighlightIds(nodeIds);
      setHighlightEdgeIds(edgeIds);
      setSelectedId(null);
      selectedIdRef.current = null;
      setAiPrompt("");
      const focusIds = [
        ...result.nodeIds,
        ...(result.proposal?.addNodes.map((node) => node.id) ?? []),
      ];
      if (focusIds.length > 0) {
        window.setTimeout(() => frameNodes(focusIds), result.proposal ? 140 : 40);
      }
    } catch (cause) {
      setAiResult(null);
      setProposal(null);
      clearHighlights();
      setAiError(
        cause instanceof GraphServiceError
          ? cause.message
          : "The graph assistant is not available right now.",
      );
    } finally {
      setAiBusy(false);
    }
  };

  const submitQuery = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (proposal || aiBusy) return;
    void runQuery(aiPrompt);
  };

  const approveProposal = async () => {
    if (!proposal || approveBusy) return;
    setApproveBusy(true);
    setAiError("");
    try {
      const result = await onApplyProposal(proposal);
      if (!result.ok) {
        setAiError(result.note || "The change could not be saved.");
        return;
      }
      pendingSelectRef.current = result.appliedNodeIds?.[0] ?? null;
      setProposal(null);
      setAiResult(null);
      const clearNodes = new Set<string>();
      highlightIdsRef.current = clearNodes;
      highlightEdgeIdsRef.current = new Set();
      setHighlightIds(clearNodes);
      setHighlightEdgeIds(new Set());
      setAiNote(result.note || "Change saved.");
      setSelectedId(null);
      selectedIdRef.current = null;
      onToast(result.note || "Change saved.");
    } catch {
      setAiError("The change could not be saved. Try again.");
    } finally {
      setApproveBusy(false);
    }
  };

  const rejectProposal = () => {
    if (!proposal || approveBusy) return;
    setProposal(null);
    setAiResult(null);
    clearHighlights();
    setAiNote("Proposed change rejected. The graph is unchanged.");
  };

  const dismissAnswer = () => {
    if (proposal) return;
    setAiResult(null);
    setAiError("");
    setAiNote("");
    clearHighlights();
  };

  const retryGraph = () => {
    setBuildAttempt((value) => value + 1);
    setGraphKey((value) => value + 1);
    setReady(false);
    sceneReadyRef.current = false;
    didInitialFitRef.current = false;
    fitSettledRef.current = false;
    userCameraRef.current = false;
    probeWebgl();
  };

  /* ---------- Inspector-derived data ---------- */

  const selectedChildren = useMemo(() => {
    if (!selectedNode || selectedNode.type !== "cluster") return [];
    return allGraphNodes.filter(
      (node) => node.parentId === selectedNode.id && node.type !== "cluster",
    );
  }, [allGraphNodes, selectedNode]);

  const connections = useMemo(() => {
    if (!selectedNode || !graph) return { outgoing: [], incoming: [] };
    const outgoing = graph.edges
      .filter(
        (edge) =>
          edge.sourceNodeId === selectedNode.id &&
          edge.relationshipType !== "contains" &&
          nodeById.has(edge.targetNodeId),
      )
      .map((edge) => ({ edge, other: nodeById.get(edge.targetNodeId)! }));
    const incoming = graph.edges
      .filter(
        (edge) =>
          edge.targetNodeId === selectedNode.id &&
          edge.relationshipType !== "contains" &&
          nodeById.has(edge.sourceNodeId),
      )
      .map((edge) => ({ edge, other: nodeById.get(edge.sourceNodeId)! }));
    return { outgoing, incoming };
  }, [graph, nodeById, selectedNode]);

  const inspectorActions = useMemo(() => {
    if (!selectedNode) return [] as Array<{ label: string; icon?: IconName; primary?: boolean; run: () => void }>;
    const actions: Array<{ label: string; icon?: IconName; primary?: boolean; run: () => void }> = [];
    const view = workspaceViewFor(selectedNode, project);
    const isProposed =
      selectedNode.status === "proposed" || Boolean(selectedNode.proposedAction);

    if (selectedNode.type === "project") {
      actions.push({ label: "Fit graph to screen", icon: "fit", primary: true, run: () => zoomToFitVisible() });
      actions.push({ label: "Reset camera", icon: "rotate-ccw", run: resetCamera });
      return actions;
    }

    if (selectedNode.type === "cluster") {
      const isCollapsed = collapsed.has(selectedNode.id);
      actions.push({
        label: isCollapsed ? `Expand cluster (${selectedChildren.length})` : `Collapse cluster (${selectedChildren.length})`,
        icon: isCollapsed ? "plus" : "minus",
        primary: true,
        run: () => toggleCluster(selectedNode.id),
      });
      actions.push({
        label: "Focus cluster",
        icon: "fit",
        run: () => frameNodes([selectedNode.id, ...selectedChildren.map((child) => child.id)]),
      });
      if (selectedNode.category !== "architecture") {
        actions.push({
          label: `Filter to ${CATEGORY_META[selectedNode.category].label}`,
          icon: "sliders",
          run: () => changeFilter(selectedNode.category),
        });
      }
      if (view && !isProposed) {
        actions.push({ label: `Open ${view.label}`, icon: "arrow-right", run: () => onOpenView(view.id) });
      }
      return actions;
    }

    if (view && !isProposed) {
      actions.push({
        label: `Open ${view.label}`,
        icon: "arrow-right",
        primary: true,
        run: () => onOpenView(view.id),
      });
    }

    if (selectedNode.type === "table") {
      const relatedTables = connections.outgoing
        .concat(connections.incoming)
        .map((entry) => entry.other)
        .filter((node) => node.type === "table");
      if (relatedTables.length > 0) {
        actions.push({
          label: `Inspect related table (${relatedTables.length})`,
          icon: "relation",
          run: () => selectAndFocus(relatedTables[0].id),
        });
      }
      actions.push({
        label: "View schema",
        icon: "database",
        run: () => {
          const fields = selectedNode.metadata.Fields ?? selectedNode.description;
          onToast(`${selectedNode.name}: ${fields}`);
        },
      });
    } else if (selectedNode.type === "endpoint") {
      const dependents = connections.incoming.map((entry) => entry.other);
      if (dependents.length > 0) {
        actions.push({
          label: `Highlight dependent services (${dependents.length})`,
          icon: "relation",
          run: () => {
            highlightIdsRef.current = new Set(dependents.map((node) => node.id));
            setHighlightIds(new Set(dependents.map((node) => node.id)));
            highlightEdgeIdsRef.current = new Set(connections.incoming.map((entry) => entry.edge.id));
            setHighlightEdgeIds(new Set(connections.incoming.map((entry) => entry.edge.id)));
            setSelection(null);
            frameNodes(dependents.map((node) => node.id));
          },
        });
      }
    } else if (selectedNode.type === "decision") {
      const related = connections.outgoing
        .concat(connections.incoming)
        .map((entry) => entry.other)
        .filter((node) => node.type !== "requirement");
      if (related.length > 0) {
        actions.push({
          label: `Highlight affected components (${related.length})`,
          icon: "relation",
          run: () => {
            const ids = new Set(related.map((node) => node.id));
            highlightIdsRef.current = ids;
            setHighlightIds(ids);
            highlightEdgeIdsRef.current = new Set();
            setHighlightEdgeIds(new Set());
            setSelection(null);
            frameNodes(Array.from(ids));
          },
        });
      }
    } else if (selectedNode.type === "documentation" || selectedNode.type === "requirement") {
      const related = connections.outgoing
        .concat(connections.incoming)
        .map((entry) => entry.other);
      if (related.length > 0) {
        actions.push({
          label: `Highlight related components (${related.length})`,
          icon: "relation",
          run: () => selectAndFocus(related[0].id),
        });
      }
    } else if (!isProposed) {
      const outgoing = connections.outgoing.map((entry) => entry.other);
      if (outgoing.length > 0) {
        actions.push({
          label: `Highlight dependencies (${outgoing.length})`,
          icon: "relation",
          run: () => {
            const ids = new Set(outgoing.map((node) => node.id));
            highlightIdsRef.current = ids;
            setHighlightIds(ids);
            highlightEdgeIdsRef.current = new Set(connections.outgoing.map((entry) => entry.edge.id));
            setHighlightEdgeIds(new Set(connections.outgoing.map((entry) => entry.edge.id)));
            setSelection(null);
            frameNodes(Array.from(ids));
          },
        });
      }
    }

    if (isProposed) {
      actions.push({
        label: "Focus node",
        icon: "fit",
        run: () => frameNodes([selectedNode.id]),
      });
    }
    return actions;
  }, [
    collapsed,
    connections,
    frameNodes,
    onOpenView,
    onToast,
    project,
    resetCamera,
    selectAndFocus,
    selectedChildren,
    selectedNode,
    toggleCluster,
    zoomToFitVisible,
  ]);

  /* ---------- Root attributes and states ---------- */

  const rootClassName = cx(
    "pcg-root",
    (selectedNode || selectedEdge) && "has-inspector",
  );

  /* Empty project state */
  if (isEmpty) {
    return (
      <div
        className={rootClassName}
        ref={rootRef}
        data-graph-empty="true"
        data-graph-nodes={allGraphNodes.length}
        data-graph-edges={0}
        data-graph-selected=""
        data-graph-filter={filter}
      >
        <div className="pcg-empty">
          <div className="pcg-empty-mark" aria-hidden="true">
            <span className="pcg-empty-core" />
            <span className="pcg-empty-ring" />
            <span className="pcg-empty-orbit" />
          </div>
          <span className="mono-label">PROJECT CONTEXT GRAPH</span>
          <h2>No project context yet.</h2>
          <p>
            This graph grows as you add architecture, data, APIs, and decisions.
            Start with Mind to plan the system, or add your first component on
            the Architecture canvas.
          </p>
          <div className="pcg-empty-actions">
            <button type="button" className="button button-light" onClick={onStartPlanning}>
              <Icon name="spark" size={15} />
              Start planning with Mind
            </button>
            <button
              type="button"
              className="button button-ghost"
              onClick={() => onOpenView(project.workspaces?.find((entry) => entry.type === "architecture")?.id ?? project.workspaces?.[0]?.id ?? "architecture")}
            >
              Open architecture canvas
            </button>
          </div>
        </div>
      </div>
    );
  }

  /* Error state (graph build failure or missing WebGL) */
  if (buildError || webgl === false) {
    return (
      <div
        className={rootClassName}
        ref={rootRef}
        data-graph-error="true"
        data-graph-nodes={0}
        data-graph-edges={0}
        data-graph-selected=""
      >
        <div className="pcg-state pcg-state-error" role="alert">
          <span className="pcg-state-icon" aria-hidden="true">
            <Icon name="alert" size={18} />
          </span>
          <span className="mono-label">CONTEXT GRAPH UNAVAILABLE</span>
          <h2>
            {buildError
              ? "This project's graph could not be built."
              : "3D rendering is not available in this browser."}
          </h2>
          <p>
            {buildError ||
              "Enable WebGL or hardware acceleration, then retry. The graph does not show placeholder data."}
          </p>
          <button type="button" className="button button-light" onClick={retryGraph}>
            <Icon name="rotate-ccw" size={14} />
            Retry
          </button>
        </div>
      </div>
    );
  }

  const proposalNodeNames = (proposal?.addNodes ?? []).reduce<Record<string, string>>(
    (accumulator, node) => {
      accumulator[node.id] = node.name;
      return accumulator;
    },
    {},
  );
  const nameForId = (id: string) =>
    proposalNodeNames[id] ?? baseGraph?.nodes.find((node) => node.id === id)?.name ?? "Unknown";
  const hasHighlights = highlightIds.size > 0 || highlightEdgeIds.size > 0;

  return (
    <div
      className={rootClassName}
      ref={rootRef}
      data-graph-empty="false"
      data-graph-ready={ready ? "true" : "false"}
      data-graph-nodes={allGraphNodes.length}
      data-graph-edges={graph?.edges.length ?? 0}
      data-graph-clusters={graph?.clusters.length ?? 0}
      data-graph-selected={selectedId ?? ""}
      data-graph-filter={filter}
      data-graph-visible={visibleIds.size}
      data-graph-collapsed={collapsed.size}
      data-graph-highlight={highlightIds.size}
      data-graph-proposed={
        proposal
          ? proposal.addNodes.length + proposal.removeNodes.length
          : 0
      }
    >
      <div className="pcg-canvas" ref={mountRef}>
        {showCanvas && size.w > 0 && size.h > 0 && (
          <ForceGraph3D
            key={`${project.id}:${graphKey}`}
            ref={fgRef as never}
            width={size.w}
            height={size.h}
            graphData={fgDisplayData as never}
            backgroundColor="#070707"
            showNavInfo={false}
            controlType="orbit"
            rendererConfig={{ antialias: true, alpha: false, powerPreference: "high-performance" }}
            nodeId="id"
            nodeVisibility={(node) => visibleIdsRef.current.has(String(node.id ?? ""))}
            nodeLabel={(node) => tooltipForNode(node as unknown as GNode)}
            nodeThreeObject={nodeObjectFor}
            nodeThreeObjectExtend={false}
            linkVisibility={(link) => {
              const entry = link as unknown as GLink;
              if (!showRelationshipsRef.current && entry.relationshipType !== "contains") return false;
              return (
                visibleIdsRef.current.has(entry.sourceNodeId) &&
                visibleIdsRef.current.has(entry.targetNodeId)
              );
            }}
            linkColor={(link) => linkColorFor(link as unknown as GLink)}
            linkWidth={(link) => linkWidthFor(link as unknown as GLink)}
            linkCurvature={(link) => {
              const entry = link as unknown as GLink;
              if (entry.relationshipType === "contains") return 0;
              if (entry.proposedAction === "add") return 0.18;
              return 0.055;
            }}
            linkOpacity={0.62}
            linkDirectionalArrowLength={(link) =>
              (link as unknown as GLink).relationshipType === "contains" ? 0 : 4.2
            }
            linkDirectionalArrowColor={(link) => linkColorFor(link as unknown as GLink)}
            linkDirectionalArrowRelPos={1}
            linkDirectionalParticles={0}
            linkLabel={(link) => tooltipForLink(link as unknown as GLink)}
            enableNodeDrag={true}
            enableNavigationControls={true}
            warmupTicks={60}
            cooldownTicks={reduce ? 20 : 45}
            cooldownTime={4000}
            d3AlphaDecay={0.045}
            d3VelocityDecay={0.42}
            onNodeClick={handleNodeClick}
            onLinkClick={handleLinkClick}
            onNodeHover={handleNodeHover}
            onNodeDragEnd={handleNodeDragEnd}
            onBackgroundClick={handleBackgroundClick}
            onEngineTick={handleEngineTick}
            onEngineStop={handleEngineStop}
          />
        )}
      </div>
      <div className="pcg-vignette" aria-hidden="true" />

      {!ready && (
        <div className="pcg-boot" role="status" aria-live="polite">
          <div className="pcg-boot-brand">
            <PixelMark />
            <span>mind</span>
          </div>
          <span className="mono-label">MAPPING PROJECT CONTEXT</span>
          <span className="pcg-boot-line" aria-hidden="true" />
        </div>
      )}

      <div className="pcg-top">
        <div className="pcg-search" ref={searchWrapRef}>
          <div className="pcg-search-box">
            <Icon name="search" size={14} />
            <input
              ref={searchInputRef}
              type="text"
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setResultsOpen(true);
              }}
              onFocus={() => setResultsOpen(true)}
              onKeyDown={handleSearchKeyDown}
              placeholder="Search nodes, tables, endpoints, decisions…"
              aria-label="Search graph nodes"
              role="combobox"
              aria-expanded={resultsVisible}
              aria-controls="pcg-search-results"
              aria-autocomplete="list"
              autoComplete="off"
            />
            {query && (
              <button
                type="button"
                className="pcg-search-clear"
                onClick={() => {
                  setQuery("");
                  searchInputRef.current?.focus();
                }}
                aria-label="Clear search"
              >
                <Icon name="close" size={12} />
              </button>
            )}
          </div>
          {resultsVisible && (
            <div className="pcg-results" id="pcg-search-results" role="listbox" aria-label="Search results">
              {searchResults.length === 0 ? (
                <div className="pcg-results-empty">
                  No nodes match “{shortText(query, 32)}”.
                </div>
              ) : (
                searchResults.map((node, index) => {
                  const parent = node.parentId ? nodeById.get(node.parentId)?.name : "";
                  return (
                    <button
                      key={node.id}
                      type="button"
                      role="option"
                      aria-selected={index === activeResult}
                      className={cx(
                        "pcg-result",
                        index === activeResult && "is-active",
                        node.status === "proposed" && "is-proposed",
                      )}
                      onMouseEnter={() => setActiveResult(index)}
                      onClick={() => selectAndFocus(node.id, true)}
                    >
                      <span className="pcg-result-icon">
                        <Icon name={ICON_BY_TYPE[node.type] ?? "box"} size={13} />
                      </span>
                      <span className="pcg-result-text">
                        <strong>{node.name}</strong>
                        <small>
                          {GRAPH_NODE_TYPE_LABELS[node.type]}
                          {parent ? ` · ${parent}` : ""}
                          {node.status === "proposed" ? " · Proposed" : ""}
                        </small>
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          )}
        </div>

        <div className="pcg-filters" role="group" aria-label="Filter graph by category">
          <button
            type="button"
            className={cx("pcg-filter", filter === "all" && "is-active")}
            aria-pressed={filter === "all"}
            onClick={() => changeFilter("all")}
          >
            All
            <span>{Math.max(0, allGraphNodes.length - 1)}</span>
          </button>
          {presentCategories.map((entry) => (
            <button
              key={entry.category}
              type="button"
              className={cx("pcg-filter", filter === entry.category && "is-active")}
              aria-pressed={filter === entry.category}
              onClick={() => changeFilter(entry.category)}
            >
              {CATEGORY_META[entry.category].short}
              <span>{entry.count}</span>
            </button>
          ))}
        </div>

        {hasHighlights && (
          <div className="pcg-highlight-pill" role="status">
            <Icon name="spark" size={12} />
            <span>
              {Math.max(highlightIds.size, 1)} node{highlightIds.size === 1 ? "" : "s"} highlighted
            </span>
            <button type="button" onClick={clearHighlights}>
              Clear
            </button>
          </div>
        )}
      </div>

      <div className="pcg-controls" role="toolbar" aria-label="Graph controls" aria-orientation="vertical">
        <button
          type="button"
          className="pcg-ctl"
          onClick={() => zoomBy(0.78)}
          aria-label="Zoom in"
          data-tip="Zoom in"
          data-tip-pos="left"
        >
          <Icon name="zoom-in" size={16} />
        </button>
        <button
          type="button"
          className="pcg-ctl"
          onClick={() => zoomBy(1.28)}
          aria-label="Zoom out"
          data-tip="Zoom out"
          data-tip-pos="left"
        >
          <Icon name="zoom-out" size={16} />
        </button>
        <span className="pcg-ctl-sep" aria-hidden="true" />
        <button
          type="button"
          className="pcg-ctl"
          onClick={() => zoomToFitVisible()}
          aria-label="Fit graph to screen"
          data-tip="Fit graph"
          data-tip-pos="left"
        >
          <Icon name="fit" size={16} />
        </button>
        <button
          type="button"
          className="pcg-ctl"
          onClick={resetCamera}
          aria-label="Reset camera"
          data-tip="Reset camera"
          data-tip-pos="left"
        >
          <Icon name="rotate-ccw" size={16} />
        </button>
        <span className="pcg-ctl-sep" aria-hidden="true" />
        <button
          type="button"
          className={cx("pcg-ctl", showLabels && "is-on")}
          onClick={() => setShowLabels((value) => !value)}
          aria-label={showLabels ? "Hide labels" : "Show labels"}
          aria-pressed={showLabels}
          data-tip={showLabels ? "Hide labels" : "Show labels"}
          data-tip-pos="left"
        >
          <Icon name={showLabels ? "eye" : "eye-off"} size={16} />
        </button>
        <button
          type="button"
          className={cx("pcg-ctl", showRelationships && "is-on")}
          onClick={() => setShowRelationships((value) => !value)}
          aria-label={showRelationships ? "Hide relationships" : "Show relationships"}
          aria-pressed={showRelationships}
          data-tip={showRelationships ? "Hide relationships" : "Show relationships"}
          data-tip-pos="left"
        >
          <Icon name="relation" size={16} />
        </button>
        <button
          type="button"
          className="pcg-ctl"
          onClick={toggleFullscreen}
          aria-label={isFullscreen ? "Exit fullscreen" : "Fullscreen graph"}
          data-tip={isFullscreen ? "Exit fullscreen" : "Fullscreen"}
          data-tip-pos="left"
        >
          <Icon name={isFullscreen ? "minimize" : "maximize"} size={16} />
        </button>
      </div>

      <div className="pcg-stats" aria-hidden="true">
        <span>{allGraphNodes.length} NODES</span>
        <span className="pcg-stats-dot" />
        <span>{graph?.edges.length ?? 0} LINKS</span>
        <span className="pcg-stats-dot" />
        <span>{graph?.clusters.length ?? 0} WORKSPACES</span>
      </div>

      {mapPoints.length > 0 && !selectedNode && (
        <div className="pcg-minimap" aria-label="Graph minimap">
          <div className="pcg-minimap-head">
            <span className="mono-label">OVERVIEW</span>
            <span className="mono-label">{mapPoints.length}</span>
          </div>
          <svg viewBox="0 0 160 100" role="img" aria-label="Mini map of graph nodes">
            {mapPoints.map((point) => (
              <circle
                key={point.id}
                cx={point.x}
                cy={point.y}
                r={highlightIds.has(point.id) ? 3.2 : 2.2}
                className={cx(
                  "pcg-minimap-dot",
                  point.id === selectedId && "is-selected",
                  highlightIds.has(point.id) && "is-hot",
                  highlightedDim(point.id, active, highlightIds, highlightEdgeIds),
                )}
                onClick={() => selectAndFocus(point.id)}
              >
                <title>{point.name}</title>
              </circle>
            ))}
          </svg>
        </div>
      )}

      <AnimatePresence>
        {selectedEdge && !selectedNode && (() => {
          const source = nodeById.get(selectedEdge.sourceNodeId);
          const target = nodeById.get(selectedEdge.targetNodeId);
          const label = RELATIONSHIP_LABELS[selectedEdge.relationshipType] ?? selectedEdge.relationshipType;
          return (
            <motion.aside
              key={selectedEdge.id}
              className="pcg-inspector"
              aria-label="Relationship details"
              initial={reduce ? false : { opacity: 0, x: 14 }}
              animate={{ opacity: 1, x: 0 }}
              exit={reduce ? undefined : { opacity: 0, x: 14 }}
              transition={{ duration: 0.22, ease: EASE_OUT }}
            >
              <header className="pcg-insp-head">
                <div className="pcg-insp-kicker">
                  <span className="mono-label">RELATIONSHIP</span>
                  <span className={cx("pcg-status", selectedEdge.status === "proposed" ? "is-proposed" : "is-confirmed")}>
                    {STATUS_LABELS[selectedEdge.status]}
                  </span>
                </div>
                <h2>{source?.name ?? "Unknown"} → {target?.name ?? "Unknown"}</h2>
                <button type="button" className="pcg-insp-close" onClick={() => setSelectedEdgeId(null)} aria-label="Close inspector">
                  <Icon name="close" size={14} />
                </button>
              </header>
              <div className="pcg-insp-body">
                <p className="pcg-insp-desc">{selectedEdge.description || `${source?.name ?? "Source"} ${label} ${target?.name ?? "target"}.`}</p>
                <dl className="pcg-facts">
                  <div><dt>Type</dt><dd>{label}</dd></div>
                  <div><dt>From</dt><dd>{source?.name ?? "Unknown"}</dd></div>
                  <div><dt>To</dt><dd>{target?.name ?? "Unknown"}</dd></div>
                  <div><dt>Status</dt><dd>{STATUS_LABELS[selectedEdge.status]}</dd></div>
                  <div><dt>Provenance</dt><dd>{PROVENANCE_LABELS[selectedEdge.provenance]}</dd></div>
                  {selectedEdge.proposedAction && <div><dt>Change</dt><dd>{selectedEdge.proposedAction === "add" ? "Proposed addition" : "Proposed removal"}</dd></div>}
                </dl>
                <section className="pcg-insp-section">
                  <h3>Connected components</h3>
                  <div className="pcg-rel-list">
                    {source && (
                      <button type="button" className="pcg-rel" onClick={() => selectAndFocus(source.id)}>
                        <span className="pcg-rel-arrow">←</span>
                        <span className="pcg-rel-meta"><small>From</small><strong>{source.name}</strong></span>
                      </button>
                    )}
                    {target && (
                      <button type="button" className="pcg-rel" onClick={() => selectAndFocus(target.id)}>
                        <span className="pcg-rel-arrow">→</span>
                        <span className="pcg-rel-meta"><small>To</small><strong>{target.name}</strong></span>
                      </button>
                    )}
                  </div>
                </section>
                <section className="pcg-insp-section">
                  <h3>Actions</h3>
                  <div className="pcg-insp-actions">
                    <button
                      type="button"
                      className="pcg-action is-primary"
                      onClick={() => {
                        highlightIdsRef.current = new Set([selectedEdge.sourceNodeId, selectedEdge.targetNodeId]);
                        highlightEdgeIdsRef.current = new Set([selectedEdge.id]);
                        setHighlightIds(new Set([selectedEdge.sourceNodeId, selectedEdge.targetNodeId]));
                        setHighlightEdgeIds(new Set([selectedEdge.id]));
                        setSelectedEdgeId(null);
                        frameNodes([selectedEdge.sourceNodeId, selectedEdge.targetNodeId]);
                      }}
                    >
                      <Icon name="relation" size={13} />
                      <span>Highlight this relationship</span>
                    </button>
                  </div>
                </section>
              </div>
            </motion.aside>
          );
        })()}
      </AnimatePresence>

      <AnimatePresence>
        {selectedNode && (
          <motion.aside
            key={selectedNode.id}
            className="pcg-inspector"
            aria-label={`${selectedNode.name} details`}
            initial={reduce ? false : { opacity: 0, x: 14 }}
            animate={{ opacity: 1, x: 0 }}
            exit={reduce ? undefined : { opacity: 0, x: 10 }}
            transition={{ duration: 0.22, ease: EASE_OUT }}
          >
            <header className="pcg-insp-head">
              <div className="pcg-insp-kicker">
                <span className="mono-label">
                  {GRAPH_NODE_TYPE_LABELS[selectedNode.type]}
                  {selectedNode.type === "cluster"
                    ? ` · ${CATEGORY_META[selectedNode.category].label}`
                    : ""}
                </span>
                <span
                  className={cx(
                    "pcg-status",
                    selectedNode.proposedAction === "remove"
                      ? "is-remove"
                      : selectedNode.status === "proposed"
                        ? "is-proposed"
                        : selectedNode.status === "discovered"
                          ? "is-discovered"
                          : selectedNode.status === "deprecated"
                            ? "is-deprecated"
                            : "is-confirmed",
                  )}
                >
                  {selectedNode.proposedAction === "remove"
                    ? "Proposed removal"
                    : STATUS_LABELS[selectedNode.status]}
                </span>
              </div>
              <h2>{selectedNode.name}</h2>
              <button
                type="button"
                className="pcg-insp-close"
                onClick={() => setSelection(null)}
                aria-label="Close inspector"
              >
                <Icon name="close" size={14} />
              </button>
            </header>
            <div className="pcg-insp-body">
              <p className="pcg-insp-desc">{selectedNode.description}</p>
              {selectedNode.provenance === "design-import" && (
                <p className="pcg-insp-desc">
                  This entity comes from an approved design import. The Design Importer is the source of the full
                  DesignSpec, license and adaptation history. Anything not shown here is unknown in the project
                  record.
                </p>
              )}
              {selectedNode.proposedAction && (
                <div className="pcg-insp-proposed">
                  <Icon name="spark" size={12} />
                  <span>
                    {selectedNode.proposedAction === "add"
                      ? "Proposed addition. Approve the change in the Mind assistant below to save it."
                      : "Proposed removal. Approve the change in the Mind assistant below to apply it."}
                  </span>
                </div>
              )}
              <dl className="pcg-facts">
                <div>
                  <dt>Type</dt>
                  <dd>{GRAPH_NODE_TYPE_LABELS[selectedNode.type]}</dd>
                </div>
                <div>
                  <dt>Workspace</dt>
                  <dd>
                    {selectedNode.parentId
                      ? nodeById.get(selectedNode.parentId)?.name ?? "Project root"
                      : "Project root"}
                  </dd>
                </div>
                <div>
                  <dt>Status</dt>
                  <dd>
                    {selectedNode.proposedAction === "remove"
                      ? "Proposed removal"
                      : STATUS_LABELS[selectedNode.status]}
                  </dd>
                </div>
                <div>
                  <dt>Source</dt>
                  <dd>{selectedNode.source || PROVENANCE_LABELS[selectedNode.provenance]}</dd>
                </div>
                <div>
                  <dt>Provenance</dt>
                  <dd>{PROVENANCE_LABELS[selectedNode.provenance]}</dd>
                </div>
                {Object.entries(selectedNode.metadata)
                  .slice(0, 6)
                  .map(([key, value]) => (
                    <div key={key}>
                      <dt>{key}</dt>
                      <dd>{value}</dd>
                    </div>
                  ))}
                <div>
                  <dt>Updated</dt>
                  <dd>{formatUpdated(selectedNode.updatedAt)}</dd>
                </div>
              </dl>

              {selectedNode.type === "cluster" && selectedChildren.length > 0 && (
                <section className="pcg-insp-section">
                  <h3>
                    Contains <span>{selectedChildren.length}</span>
                  </h3>
                  <div className="pcg-rel-list">
                    {selectedChildren.slice(0, 14).map((child) => (
                      <button
                        key={child.id}
                        type="button"
                        className="pcg-rel"
                        onClick={() => selectAndFocus(child.id)}
                      >
                        <span className="pcg-rel-arrow">→</span>
                        <span className="pcg-rel-meta">
                          <strong>{child.name}</strong>
                          <small>{GRAPH_NODE_TYPE_LABELS[child.type]}</small>
                        </span>
                      </button>
                    ))}
                  </div>
                </section>
              )}

              {(connections.outgoing.length > 0 || connections.incoming.length > 0) && (
                <section className="pcg-insp-section">
                  <h3>
                    Relationships{" "}
                    <span>{connections.outgoing.length + connections.incoming.length}</span>
                  </h3>
                  {connections.outgoing.length > 0 && (
                    <>
                      <h4 className="pcg-rel-group">Outgoing</h4>
                      <div className="pcg-rel-list">
                        {connections.outgoing.map(({ edge, other }) => (
                          <button
                            key={edge.id}
                            type="button"
                            className="pcg-rel"
                            onClick={() => selectAndFocus(other.id)}
                          >
                            <span className="pcg-rel-arrow">→</span>
                            <span className="pcg-rel-meta">
                              <small>{RELATIONSHIP_LABELS[edge.relationshipType]}</small>
                              <strong>{other.name}</strong>
                            </span>
                          </button>
                        ))}
                      </div>
                    </>
                  )}
                  {connections.incoming.length > 0 && (
                    <>
                      <h4 className="pcg-rel-group">Incoming</h4>
                      <div className="pcg-rel-list">
                        {connections.incoming.map(({ edge, other }) => (
                          <button
                            key={edge.id}
                            type="button"
                            className="pcg-rel"
                            onClick={() => selectAndFocus(other.id)}
                          >
                            <span className="pcg-rel-arrow">←</span>
                            <span className="pcg-rel-meta">
                              <small>{RELATIONSHIP_LABELS[edge.relationshipType]}</small>
                              <strong>{other.name}</strong>
                            </span>
                          </button>
                        ))}
                      </div>
                    </>
                  )}
                </section>
              )}

              {inspectorActions.length > 0 && (
                <section className="pcg-insp-section">
                  <h3>Actions</h3>
                  <div className="pcg-insp-actions">
                    {inspectorActions.map((action) => (
                      <button
                        key={action.label}
                        type="button"
                        className={cx("pcg-action", action.primary && "is-primary")}
                        onClick={action.run}
                      >
                        {action.icon && <Icon name={action.icon} size={13} />}
                        <span>{action.label}</span>
                      </button>
                    ))}
                  </div>
                </section>
              )}
            </div>
          </motion.aside>
        )}
      </AnimatePresence>

      <div className="pcg-ai">
        {promptsOpen && (
          <div className="pcg-prompts" role="group" aria-label="Suggested questions">
            <div className="pcg-prompts-head">
              <span className="mono-label">ASK MIND ABOUT</span>
              <button type="button" onClick={() => setPromptsOpen(false)} aria-label="Close suggested questions">
                <Icon name="close" size={12} />
              </button>
            </div>
            {selectedNode && (
              <button
                type="button"
                className="pcg-prompt"
                onClick={() => {
                  setPromptsOpen(false);
                  void runQuery(`Explain the selected component: ${selectedNode.name}.`);
                }}
              >
                <Icon name="spark" size={12} /> Explain {selectedNode.name}
              </button>
            )}
            {GRAPH_PROMPTS.map((prompt) => (
              <button
                key={prompt}
                type="button"
                className="pcg-prompt"
                onClick={() => {
                  setPromptsOpen(false);
                  void runQuery(prompt);
                }}
              >
                <Icon name="spark" size={12} /> {prompt}
              </button>
            ))}
          </div>
        )}
        {selections.length > 0 && (
          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              alignItems: "center",
              gap: "6px",
              padding: "6px 10px",
              fontSize: "12px",
              borderBottom: "1px solid rgba(255,255,255,0.08)",
            }}
          >
            <span className="mono-label" style={{ opacity: 0.7 }}>
              Working with:
            </span>
            {selections.map((sel) => (
              <span
                key={sel.id}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "4px",
                  padding: "2px 8px",
                  borderRadius: "999px",
                  background: "rgba(255,255,255,0.08)",
                }}
              >
                <span>{sel.name}</span>
                <button
                  type="button"
                  aria-label={`Remove ${sel.name} from context`}
                  onClick={() => removeSelection(sel.id)}
                  style={{ background: "none", border: 0, color: "inherit", cursor: "pointer" }}
                >
                  ×
                </button>
              </span>
            ))}
            {selections.length > 1 && (
              <button
                type="button"
                className="text-button"
                onClick={clearSelection}
                style={{ fontSize: "11px" }}
              >
                Clear
              </button>
            )}
          </div>
        )}
        {(aiError || aiResult || aiNote || proposal || actionProposal) && (
          <div className="pcg-ai-response" role="status">
            {aiError ? (
              <div className="pcg-ai-error">
                <Icon name="alert" size={13} />
                <span>{aiError}</span>
                <button
                  type="button"
                  onClick={() => {
                    if (lastPromptRef.current) void runQuery(lastPromptRef.current);
                  }}
                >
                  Try again
                </button>
              </div>
            ) : (
              <>
                {(aiResult || aiNote) && (
                  <div className="pcg-ai-answer">
                    {aiResult?.engine && (
                      <div className="pcg-ai-engine">
                        <Icon name="spark" size={12} />
                        <span>{aiResult.engine.label}</span>
                        <small>
                          {aiResult.engine.mode === "local"
                            ? "No AI model connected"
                            : aiResult.engine.model ?? ""}
                        </small>
                      </div>
                    )}
                    {aiNote && <p className="pcg-ai-note">{aiNote}</p>}
                    {aiResult && <p className="pcg-ai-text">{aiResult.answer}</p>}
                    {aiResult && !proposal && (
                      <button
                        type="button"
                        className="pcg-ai-dismiss"
                        onClick={dismissAnswer}
                        aria-label="Dismiss answer"
                      >
                        <Icon name="close" size={12} />
                      </button>
                    )}
                  </div>
                )}
                {actionProposal && (
                  <div className="pcg-proposal">
                    <div className="pcg-proposal-head">
                      <span className="mono-label">
                        ACTION PROPOSAL · {actionProposal.operation.toUpperCase()} ·{" "}
                        {actionProposal.reversible ? "REVERSIBLE" : "DESTRUCTIVE"}
                      </span>
                      <strong>{actionProposal.target_name}</strong>
                      <p>{actionProposal.summary}</p>
                    </div>
                    <div className="pcg-proposal-scroll">
                      <div className="pcg-proposal-block">
                        <h4>Proposed State Diff</h4>
                        <pre style={{ fontSize: "11px", whiteSpace: "pre-wrap", margin: 0 }}>
                          {JSON.stringify(
                            {
                              current: actionProposal.current_state,
                              proposed: actionProposal.proposed_state,
                              affected_fields: actionProposal.affected_fields,
                              conflicts: actionProposal.conflicts,
                            },
                            null,
                            2,
                          )}
                        </pre>
                      </div>
                    </div>
                    <div style={{ display: "flex", gap: "8px", paddingTop: "8px" }}>
                      <button
                        type="button"
                        className="button button-light"
                        disabled={actionBusy}
                        onClick={async () => {
                          if (!user?.id) return;
                          setActionBusy(true);
                          setAiError("");
                          try {
                            await graphService.approveAction(
                              user.id,
                              project.id,
                              actionProposal.id,
                            );
                            setActionProposal(null);
                            setAiNote(`Applied: ${actionProposal.summary}`);
                            onToast(`Applied: ${actionProposal.summary}`);
                            await onProjectReload?.();
                          } catch (cause) {
                            setAiError(
                              cause instanceof Error ? cause.message : "Failed to apply action.",
                            );
                          } finally {
                            setActionBusy(false);
                          }
                        }}
                      >
                        {actionBusy ? "Applying…" : "Approve"}
                      </button>
                      <button
                        type="button"
                        className="button button-dark"
                        disabled={actionBusy}
                        onClick={async () => {
                          if (!user?.id) return;
                          setActionBusy(true);
                          try {
                            await graphService.rejectAction(
                              user.id,
                              project.id,
                              actionProposal.id,
                            );
                            setActionProposal(null);
                            setAiNote("Proposal rejected. No changes were made.");
                          } finally {
                            setActionBusy(false);
                          }
                        }}
                      >
                        Reject
                      </button>
                      <button
                        type="button"
                        className="text-button"
                        disabled={actionBusy}
                        onClick={() => {
                          setAiPrompt("Revise this proposal: ");
                        }}
                      >
                        Revise
                      </button>
                    </div>
                  </div>
                )}
                {proposal && (
                  <div className="pcg-proposal">
                    <div className="pcg-proposal-head">
                      <span className="mono-label">PROPOSED CHANGE · NOT SAVED</span>
                      <strong>{proposal.title}</strong>
                      <p>{proposal.summary}</p>
                    </div>
                    <div className="pcg-proposal-scroll">
                      {proposal.addNodes.length > 0 && (
                        <div className="pcg-proposal-block">
                          <h4>Will add</h4>
                          <ul>
                            {proposal.addNodes.map((node) => (
                              <li key={node.id}>
                                <span className="pcg-chip pcg-chip-add">+</span>
                                <span>
                                  <strong>{node.name}</strong>
                                  <small>
                                    {GRAPH_NODE_TYPE_LABELS[node.type]} ·{" "}
                                    {CATEGORY_META[node.category].short}
                                  </small>
                                </span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}
                      {proposal.addEdges.length > 0 && (
                        <div className="pcg-proposal-block">
                          <h4>New relationships</h4>
                          <ul>
                            {proposal.addEdges.map((edge) => (
                              <li key={edge.id}>
                                <span className="pcg-chip pcg-chip-link">→</span>
                                <span>
                                  <strong>
                                    {nameForId(edge.sourceNodeId)} → {nameForId(edge.targetNodeId)}
                                  </strong>
                                  <small>
                                    {RELATIONSHIP_LABELS[edge.relationshipType]}
                                    {edge.description ? ` · ${edge.description}` : ""}
                                  </small>
                                </span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}
                      {proposal.modifyNodes.length > 0 && (
                        <div className="pcg-proposal-block">
                          <h4>Will modify</h4>
                          <ul>
                            {proposal.modifyNodes.map((entry) => (
                              <li key={entry.nodeId}>
                                <span className="pcg-chip pcg-chip-mod">~</span>
                                <span>
                                  <strong>{nameForId(entry.nodeId)}</strong>
                                  <small>{entry.change}</small>
                                </span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}
                      {proposal.removeNodes.length + proposal.removeEdges.length > 0 && (
                        <div className="pcg-proposal-block is-remove">
                          <h4>Will remove</h4>
                          <ul>
                            {proposal.removeNodes.map((id) => (
                              <li key={id}>
                                <span className="pcg-chip pcg-chip-remove">−</span>
                                <span>
                                  <strong>{nameForId(id)}</strong>
                                  <small>
                                    {GRAPH_NODE_TYPE_LABELS[
                                      baseGraph?.nodes.find((node) => node.id === id)?.type ??
                                        "custom"
                                    ]}
                                  </small>
                                </span>
                              </li>
                            ))}
                            {proposal.removeEdges.map((id) => {
                              const edge = graph?.edges.find((entry) => entry.id === id);
                              if (!edge) return null;
                              return (
                                <li key={id}>
                                  <span className="pcg-chip pcg-chip-link">→</span>
                                  <span>
                                    <strong>
                                      {nameForId(edge.sourceNodeId)} → {nameForId(edge.targetNodeId)}
                                    </strong>
                                    <small>
                                      {RELATIONSHIP_LABELS[edge.relationshipType]} · will be removed
                                    </small>
                                  </span>
                                </li>
                              );
                            })}
                          </ul>
                        </div>
                      )}
                      <div className="pcg-proposal-impact">
                        <span className="mono-label">IMPACT</span>
                        <p>{proposal.impact}</p>
                      </div>
                    </div>
                    <div className="pcg-proposal-foot">
                      <span className="pcg-proposal-engine">
                        {proposal.engine.label}
                      </span>
                      <button
                        type="button"
                        className="pcg-proposal-reject"
                        onClick={rejectProposal}
                        disabled={approveBusy}
                      >
                        Reject
                      </button>
                      <button
                        type="button"
                        className="pcg-proposal-approve"
                        onClick={() => void approveProposal()}
                        disabled={approveBusy}
                      >
                        {approveBusy ? (
                          <span className="spinner" aria-hidden="true" />
                        ) : (
                          <Icon name="check" size={13} />
                        )}
                        <span>{approveBusy ? "Saving…" : "Approve change"}</span>
                      </button>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        )}

        <form className="pcg-ai-form" onSubmit={submitQuery} noValidate>
          <Icon name="spark" size={15} className="pcg-ai-spark" />
          <input
            type="text"
            value={aiPrompt}
            onChange={(event) => {
              setAiPrompt(event.target.value);
              if (aiError) setAiError("");
            }}
            placeholder={
              proposal
                ? "Approve or reject the proposed change first…"
                : "Ask about this project or request a change…"
            }
            aria-label="Ask Mind about the project graph"
            disabled={aiBusy || Boolean(proposal)}
            maxLength={600}
            autoComplete="off"
          />
          <button
            type="button"
            className={cx("pcg-ai-prompts", promptsOpen && "is-on")}
            onClick={() => setPromptsOpen((value) => !value)}
            aria-label="Suggested questions"
            aria-pressed={promptsOpen}
            data-tip="Suggested questions"
            data-tip-pos="top"
          >
            <Icon name="list" size={14} />
          </button>
          <button
            type="submit"
            className="pcg-ai-send"
            aria-label="Ask Mind"
            disabled={aiBusy || Boolean(proposal) || !aiPrompt.trim()}
            data-tip="Ask Mind"
            data-tip-pos="top"
          >
            {aiBusy ? (
              <span className="spinner" aria-hidden="true" />
            ) : (
              <Icon name="send" size={14} />
            )}
          </button>
        </form>
      </div>
    </div>
  );

  /* ---------- Tooltip builders and link styling ---------- */

  function tooltipForNode(node: GNode): string {
    const parent = node.parentId
      ? allNodesRef.current.find((entry) => entry.id === node.parentId)?.name ?? ""
      : "";
    const kicker = `${
      node.status === "proposed" || node.proposedAction === "add"
        ? "PROPOSED · "
        : node.proposedAction === "remove"
          ? "PROPOSED REMOVAL · "
          : ""
    }${GRAPH_NODE_TYPE_LABELS[node.type]}`;
    return `<div class="pcg-tip"><span class="pcg-tip-kicker">${escapeHtml(kicker)}</span><strong>${escapeHtml(node.name)}</strong>${parent ? `<span class="pcg-tip-parent">${escapeHtml(parent)}</span>` : ""}<span class="pcg-tip-desc">${escapeHtml(shortText(node.description, 110))}</span></div>`;
  }

  function tooltipForLink(link: GLink): string {
    const source = allNodesRef.current.find((node) => node.id === link.sourceNodeId);
    const target = allNodesRef.current.find((node) => node.id === link.targetNodeId);
    const label =
      RELATIONSHIP_LABELS[link.relationshipType] ?? link.relationshipType;
    const kicker = `${source?.name ?? "Unknown"} → ${label} → ${target?.name ?? "Unknown"}${link.status === "proposed" ? " · PROPOSED" : ""}`;
    return `<div class="pcg-tip is-link"><span class="pcg-tip-kicker">${escapeHtml(kicker)}</span><span class="pcg-tip-desc">${escapeHtml(shortText(link.description || label, 110))}</span></div>`;
  }

  function highlightedDim(
    id: string,
    current: Subset,
    nodes: Set<string>,
    edges: Set<string>,
  ): string {
    void edges;
    if (!current) return "";
    return current.nodes.has(id) || nodes.has(id) ? "" : "is-dim";
  }

  function linkColorFor(link: GLink): string {
    const isMembership = link.relationshipType === "contains";
    const isProposed =
      link.status === "proposed" || link.proposedAction === "add";
    const isRemoval = link.proposedAction === "remove";
    if (active) {
      const hit =
        active.edges.has(link.id) ||
        (isMembership &&
          active.mode === "selected" &&
          (link.sourceNodeId === selectedId || link.targetNodeId === selectedId));
      if (hit) return isProposed ? "#e9e1cd" : "#f6f4ee";
      return isMembership ? "#121211" : "#222220";
    }
    if (isProposed) return "#d6cdb6";
    if (isRemoval) return "#a48f6c";
    if (isMembership) return "#3a3a37";
    return "#6f6e69";
  }

  function linkWidthFor(link: GLink): number {
    const isMembership = link.relationshipType === "contains";
    const isProposed =
      link.status === "proposed" || link.proposedAction === "add";
    if (active) {
      const hit =
        active.edges.has(link.id) ||
        (isMembership &&
          active.mode === "selected" &&
          (link.sourceNodeId === selectedId || link.targetNodeId === selectedId));
      if (hit) return isMembership ? 0.55 : 1.35;
      return isMembership ? 0.16 : 0.4;
    }
    if (isMembership) return 0.26;
    return isProposed ? 1 : 0.8;
  }
}
