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
import ForceGraph3D, { type ForceGraphMethods } from "react-force-graph-3d";
import * as THREE from "three";
import { useReducedMotion } from "motion/react";
import { Icon } from "@/components/icon";
import { cx } from "@/components/ui";
import {
  LICENSE_STATE_META,
  ProposalSheet,
  SourcePreview,
  type AppliedState,
} from "@/components/workspace/ose-proposal";
import { existingIntegrationPaths } from "@/lib/opensource/apply";
import { projectProfileFromProject } from "@/lib/opensource/compatibility";
import { useAuth } from "@/lib/auth-context";
import { openSourceService } from "@/lib/opensource-service";
import type { SelectionScope } from "@/lib/opensource/integration";
import type {
  IntegrationProposal,
  OpenSourceIntegration,
  ProjectProfile,
  RepoAnalysis,
  RepoAnswer,
  RepoEdgeType,
  RepoGraphEdge,
  RepoGraphNode,
  RepoNodeType,
  RepositorySummary,
  SourceEvidence,
} from "@/lib/opensource/types";
import type { Project } from "@/lib/types";

/* ------------------------------------------------------------------ */
/* Types                                                               */
/* ------------------------------------------------------------------ */

type Props = {
  project: Project;
  onApplyIntegration: (
    proposal: IntegrationProposal,
    analysis: RepoAnalysis,
  ) => Promise<{ ok: boolean; note: string }>;
  onRevertIntegration: (integrationId: string) => Promise<{ ok: boolean; note: string }>;
  onOpenView: (view: string) => void;
  onToast: (message: string) => void;
};

type Stage = "idle" | "searching" | "results" | "analyzing" | "explorer" | "error";

type FilterId = "all" | "code" | "tests" | "routes" | "packages";

const FILTERS: Array<{ id: FilterId; label: string }> = [
  { id: "all", label: "All" },
  { id: "code", label: "Code" },
  { id: "tests", label: "Tests" },
  { id: "routes", label: "Routes" },
  { id: "packages", label: "Packages" },
];

type ONode = {
  id: string;
  data: RepoGraphNode;
  x: number;
  y: number;
  z: number;
  fx?: number | null;
  fy?: number | null;
  fz?: number | null;
};

type OLink = {
  id: string;
  source: string;
  target: string;
  edge: RepoGraphEdge;
};

type ActiveSubset = { nodes: Set<string>; edges: Set<string> } | null;

type NodeVisual = {
  group: THREE.Group;
  parts: Array<{ material: THREE.MeshStandardMaterial; baseColor: THREE.Color }>;
  label: THREE.Sprite;
  labelScale: number;
  nodeType: RepoNodeType;
};

type ShapeKind =
  | "ico"
  | "ring"
  | "box"
  | "sphere"
  | "octa"
  | "cone"
  | "tetra"
  | "dodeca"
  | "cylinder"
  | "torus";

const TYPE_META: Record<RepoNodeType, { color: string; radius: number; shape: ShapeKind }> = {
  repository: { color: "#f4f2ec", radius: 13, shape: "ico" },
  cluster: { color: "#cfcdc6", radius: 10.5, shape: "ring" },
  file: { color: "#9c9b95", radius: 6, shape: "box" },
  function: { color: "#b5c3c9", radius: 3.8, shape: "sphere" },
  class: { color: "#c9bca2", radius: 4.8, shape: "octa" },
  method: { color: "#a9b8be", radius: 2.7, shape: "sphere" },
  interface: { color: "#a8a6a0", radius: 3.6, shape: "torus" },
  component: { color: "#c8c4b8", radius: 4.8, shape: "cylinder" },
  route: { color: "#e3ddd0", radius: 5.2, shape: "cone" },
  model: { color: "#c0b8a8", radius: 4.8, shape: "dodeca" },
  external: { color: "#84837d", radius: 4, shape: "tetra" },
};

const LABEL_SCALE: Record<RepoNodeType, number> = {
  repository: 0.54,
  cluster: 0.44,
  file: 0.34,
  function: 0.3,
  class: 0.31,
  method: 0.27,
  interface: 0.3,
  component: 0.31,
  route: 0.33,
  model: 0.31,
  external: 0.29,
};

const FOCUS_DISTANCE: Record<RepoNodeType, number> = {
  repository: 880,
  cluster: 470,
  file: 300,
  function: 220,
  class: 230,
  method: 200,
  interface: 220,
  component: 230,
  route: 250,
  model: 230,
  external: 280,
};

const NODE_TYPE_LABEL: Record<RepoNodeType, string> = {
  repository: "Repository",
  cluster: "Module group",
  file: "File",
  function: "Function",
  class: "Class",
  method: "Method",
  interface: "Interface / type",
  component: "Component",
  route: "API route",
  model: "Data model",
  external: "External package",
};

const EDGE_TYPE_LABEL: Record<RepoEdgeType, string> = {
  contains: "contains",
  imports: "imports",
  calls: "calls",
  extends: "extends",
  implements: "implements",
  "depends-on": "depends on",
  uses: "uses",
  "tested-by": "tested by",
};

const EVIDENCE_LABEL: Record<SourceEvidence, string> = {
  static: "Confirmed by static analysis",
  inferred: "Inferred (heuristic)",
  proposed: "Proposed by AI",
};

const EVIDENCE_SHORT: Record<SourceEvidence, string> = {
  static: "static",
  inferred: "inferred",
  proposed: "proposed",
};

const SEARCH_LANGUAGES = [
  "TypeScript",
  "JavaScript",
  "Python",
  "Go",
  "Rust",
  "Java",
  "C++",
  "Ruby",
  "PHP",
  "C#",
  "Kotlin",
  "Swift",
];

const SEARCH_EXAMPLES = [
  "React authentication",
  "Python document processing",
  "Vector database",
  "API rate limiting",
  "Payment integration",
  "WebSocket implementation",
  "3D visualization",
  "RAG pipeline",
];

const AI_SUGGESTIONS = [
  "What is this repository about?",
  "Show the complete request lifecycle",
  "Which component handles database connections?",
  "Is this module tightly coupled to other modules?",
];

const EXTERNAL_CLUSTER_ID = "cluster:external-dependencies";

/* ------------------------------------------------------------------ */
/* Small helpers                                                       */
/* ------------------------------------------------------------------ */

function errorMessage(cause: unknown, fallback: string): string {
  if (cause instanceof Error && cause.message) return cause.message;
  return fallback;
}

function shortText(text: string, max: number): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= max) return clean;
  return `${clean.slice(0, Math.max(0, max - 1))}…`;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function formatCount(value: number): string {
  if (value >= 1000) return `${(value / 1000).toFixed(value >= 10000 ? 0 : 1)}k`;
  return String(value);
}

function friendlyDate(iso: string): string {
  if (!iso) return "unknown";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "unknown";
  return date.toISOString().slice(0, 10);
}

function githubFileUrl(
  url: string,
  sha: string,
  path: string,
  lineStart?: number,
  lineEnd?: number,
): string {
  const encoded = path
    .split("/")
    .map((part) => encodeURIComponent(part))
    .join("/");
  const anchor =
    lineStart && lineStart > 0
      ? `#L${lineStart}${lineEnd && lineEnd > lineStart ? `-L${lineEnd}` : ""}`
      : "";
  return `${url}/blob/${sha}/${encoded}${anchor}`;
}

function labelFromUrl(value: string): string {
  const clean = value.trim().replace(/\.git$/, "").replace(/\/+$/, "");
  const parts = clean.split(/[/:]/).filter(Boolean);
  if (parts.length >= 2) return `${parts[parts.length - 2]}/${parts[parts.length - 1]}`;
  return clean;
}

/* ------------------------------------------------------------------ */
/* Structural index (independent of the renderer)                      */
/* ------------------------------------------------------------------ */

type Structures = {
  repoNode: RepoGraphNode;
  clusterNodes: RepoGraphNode[];
  externalCluster: RepoGraphNode | null;
  nodeById: Map<string, RepoGraphNode>;
  fileByPath: Map<string, RepoGraphNode>;
  filesByCluster: Map<string, RepoGraphNode[]>;
  files: RepoGraphNode[];
  symbolsByFile: Map<string, RepoGraphNode[]>;
  externalPackages: RepoGraphNode[];
  routes: RepoGraphNode[];
  edges: RepoGraphEdge[];
  edgesOut: Map<string, RepoGraphEdge[]>;
  edgesIn: Map<string, RepoGraphEdge[]>;
  positions: Map<string, { x: number; y: number; z: number }>;
};

function buildStructures(analysis: RepoAnalysis | null): Structures | null {
  if (!analysis) return null;
  const nodeById = new Map<string, RepoGraphNode>();
  const clusterNodes: RepoGraphNode[] = [];
  const files: RepoGraphNode[] = [];
  const externalPackages: RepoGraphNode[] = [];
  const routes: RepoGraphNode[] = [];
  const fileByPath = new Map<string, RepoGraphNode>();
  let repoNode: RepoGraphNode | null = null;
  let externalCluster: RepoGraphNode | null = null;

  for (const node of analysis.nodes) {
    nodeById.set(node.id, node);
    if (node.type === "repository") repoNode = node;
    else if (node.type === "cluster") {
      clusterNodes.push(node);
      if (node.id === EXTERNAL_CLUSTER_ID) externalCluster = node;
    } else if (node.type === "external") externalPackages.push(node);
    else if (node.type === "file") {
      files.push(node);
      if (node.path) fileByPath.set(node.path, node);
    } else if (node.type === "route") routes.push(node);
  }
  const rootRepo: RepoGraphNode =
    repoNode ?? {
      id: "repository",
      type: "repository",
      name: analysis.repository.fullName,
      description: analysis.repository.description,
      evidence: "static",
      confidence: "high",
    };

  const filesByCluster = new Map<string, RepoGraphNode[]>();
  for (const file of files) {
    const key = file.clusterId ?? rootRepo.id;
    const list = filesByCluster.get(key) ?? [];
    list.push(file);
    filesByCluster.set(key, list);
  }
  const symbolsByFile = new Map<string, RepoGraphNode[]>();
  for (const node of analysis.nodes) {
    if (node.type === "file" || node.type === "cluster" || node.type === "repository" || node.type === "external") continue;
    if (!node.filePath) continue;
    const fileNode = fileByPath.get(node.filePath);
    if (!fileNode) continue;
    const list = symbolsByFile.get(fileNode.id) ?? [];
    list.push(node);
    symbolsByFile.set(fileNode.id, list);
  }
  const edgesOut = new Map<string, RepoGraphEdge[]>();
  const edgesIn = new Map<string, RepoGraphEdge[]>();
  for (const edge of analysis.edges) {
    const out = edgesOut.get(edge.source) ?? [];
    out.push(edge);
    edgesOut.set(edge.source, out);
    const incoming = edgesIn.get(edge.target) ?? [];
    incoming.push(edge);
    edgesIn.set(edge.target, incoming);
  }

  /* Deterministic positions: repository -> clusters -> files -> symbols. */
  const positions = new Map<string, { x: number; y: number; z: number }>();
  positions.set(rootRepo.id, { x: 0, y: 24, z: 0 });
  const clusterPositions = new Map<string, { x: number; y: number; z: number }>();
  const totalClusters = Math.max(1, clusterNodes.length);
  clusterNodes.forEach((cluster, index) => {
    const angle = (index / totalClusters) * Math.PI * 2 + 0.4;
    const radius = 200 + (index % 3) * 28;
    const pos = {
      x: Math.cos(angle) * radius,
      y: Math.sin(index * 1.7) * 64 + (index % 2 === 0 ? 18 : -18),
      z: Math.sin(angle) * radius,
    };
    clusterPositions.set(cluster.id, pos);
    positions.set(cluster.id, pos);
  });
  for (const [clusterId, list] of filesByCluster) {
    const base = clusterPositions.get(clusterId) ?? positions.get(rootRepo.id)!;
    const count = Math.max(1, list.length);
    list.forEach((file, index) => {
      const angle = (index / count) * Math.PI * 2 + 0.2;
      const radius = 30 + Math.min(46, count * 1.5) + (index % 3) * 8;
      const pos = {
        x: base.x + Math.cos(angle) * radius,
        y: base.y + Math.sin(index * 2.1) * 17 + (index % 2) * 5,
        z: base.z + Math.sin(angle) * radius,
      };
      positions.set(file.id, pos);
      const symbols = symbolsByFile.get(file.id) ?? [];
      const symbolCount = Math.max(1, symbols.length);
      symbols.forEach((symbol, sIndex) => {
        const sAngle = sIndex * 2.399 + 0.7;
        const sRadius = 13 + Math.min(26, symbolCount * 1.1) + (sIndex % 2) * 6;
        positions.set(symbol.id, {
          x: pos.x + Math.cos(sAngle) * sRadius,
          y: pos.y + Math.sin(sIndex * 1.9) * 11,
          z: pos.z + Math.sin(sAngle) * sRadius,
        });
      });
    });
  }
  const extBase = externalCluster ? positions.get(externalCluster.id) : null;
  if (extBase) {
    const count = Math.max(1, externalPackages.length);
    externalPackages.forEach((pkg, index) => {
      const angle = index * 2.399 + 0.3;
      const radius = 32 + Math.min(50, count * 1.5) + (index % 3) * 8;
      positions.set(pkg.id, {
        x: extBase.x + Math.cos(angle) * radius,
        y: extBase.y + Math.sin(index * 1.6) * 16,
        z: extBase.z + Math.sin(angle) * radius,
      });
    });
  }

  return {
    repoNode: rootRepo,
    clusterNodes,
    externalCluster,
    nodeById,
    fileByPath,
    filesByCluster,
    files,
    symbolsByFile,
    externalPackages,
    routes,
    edges: analysis.edges,
    edgesOut,
    edgesIn,
    positions,
  };
}

/* ------------------------------------------------------------------ */
/* Three.js helpers                                                    */
/* ------------------------------------------------------------------ */

function makeLabelSprite(text: string, color: string, weight: number): THREE.Sprite {
  const sprite = new THREE.Sprite(
    new THREE.SpriteMaterial({
      transparent: true,
      depthWrite: false,
      depthTest: false,
      opacity: 0.95,
      fog: false,
      toneMapped: false,
    }),
  );
  sprite.renderOrder = 30;
  if (typeof document === "undefined") return sprite;
  const canvas = document.createElement("canvas");
  const bodyFont =
    (typeof window !== "undefined" && window.getComputedStyle(document.body).fontFamily) ||
    '"Instrument Sans", "Inter", system-ui, sans-serif';
  const fontSize = 32;
  const font = `${weight} ${fontSize}px ${bodyFont}`;
  const ctx = canvas.getContext("2d");
  if (!ctx) return sprite;
  const shown = text.length > 34 ? `${text.slice(0, 31)}…` : text;
  ctx.font = font;
  const padX = 12;
  const padY = 7;
  const width = Math.max(8, Math.ceil(ctx.measureText(shown).width) + padX * 2);
  const height = fontSize + padY * 2;
  canvas.width = width;
  canvas.height = height;
  const draw = canvas.getContext("2d");
  if (!draw) return sprite;
  draw.font = font;
  draw.textBaseline = "middle";
  draw.shadowColor = "rgba(0, 0, 0, 0.95)";
  draw.shadowBlur = 8;
  draw.fillStyle = color;
  draw.fillText(shown, padX, height / 2 + 1);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.minFilter = THREE.LinearFilter;
  texture.generateMipmaps = false;
  const material = sprite.material as THREE.SpriteMaterial;
  material.map = texture;
  material.needsUpdate = true;
  sprite.userData.labelW = width;
  sprite.userData.labelH = height;
  return sprite;
}

function createVisual(node: RepoGraphNode): NodeVisual {
  const meta = TYPE_META[node.type] ?? TYPE_META.file;
  const group = new THREE.Group();
  const parts: NodeVisual["parts"] = [];
  const addMesh = (geometry: THREE.BufferGeometry, hex: string, wireframe = false, geometryScale = 1) => {
    const material = new THREE.MeshStandardMaterial({
      color: hex,
      emissive: hex,
      emissiveIntensity: 0.12,
      roughness: 0.48,
      metalness: 0.28,
      transparent: true,
      opacity: 1,
      wireframe,
      fog: false,
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.scale.setScalar(geometryScale);
    group.add(mesh);
    parts.push({ material, baseColor: new THREE.Color(hex) });
  };
  const r = meta.radius;
  switch (meta.shape) {
    case "ico":
      addMesh(new THREE.IcosahedronGeometry(r, 0), meta.color, true);
      addMesh(new THREE.SphereGeometry(r * 0.4, 18, 12), "#f6f4ee");
      break;
    case "ring":
      addMesh(new THREE.SphereGeometry(r * 0.48, 16, 12), meta.color);
      addMesh(new THREE.TorusGeometry(r, r * 0.15, 8, 32), meta.color, false);
      group.children[group.children.length - 1].rotation.x = Math.PI / 2.4;
      break;
    case "box":
      addMesh(new THREE.BoxGeometry(r * 1.5, r * 1.5, r * 1.5), meta.color);
      break;
    case "octa":
      addMesh(new THREE.OctahedronGeometry(r, 0), meta.color);
      break;
    case "cone":
      addMesh(new THREE.ConeGeometry(r * 0.85, r * 1.9, 14), meta.color);
      break;
    case "tetra":
      addMesh(new THREE.TetrahedronGeometry(r, 0), meta.color);
      break;
    case "dodeca":
      addMesh(new THREE.DodecahedronGeometry(r, 0), meta.color);
      break;
    case "cylinder":
      addMesh(new THREE.CylinderGeometry(r * 0.8, r * 0.8, r * 1.5, 16), meta.color);
      break;
    case "torus":
      addMesh(new THREE.TorusGeometry(r * 0.8, r * 0.26, 8, 22), meta.color);
      break;
    default:
      addMesh(new THREE.SphereGeometry(r, 18, 12), meta.color);
  }
  const labelColor =
    node.type === "repository"
      ? "#faf8f3"
      : node.type === "cluster"
        ? "#e6e4dd"
        : node.type === "route"
          ? "#f1eee6"
          : "#d2d0c9";
  const weight = node.type === "repository" ? 650 : node.type === "cluster" ? 600 : 500;
  const label = makeLabelSprite(node.name, labelColor, weight);
  label.position.set(0, r + (node.type === "cluster" || node.type === "repository" ? 5.6 : 4), 0);
  label.visible = false;
  group.add(label);
  return { group, parts, label, labelScale: LABEL_SCALE[node.type] ?? 0.27, nodeType: node.type };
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

/* ------------------------------------------------------------------ */
/* Component                                                           */
/* ------------------------------------------------------------------ */

export function OpenSourceExplorer({
  project,
  onApplyIntegration,
  onRevertIntegration,
  onOpenView,
  onToast,
}: Props) {
  const { user } = useAuth();
  const reduce = Boolean(useReducedMotion());
  const profile: ProjectProfile = useMemo(() => projectProfileFromProject(project), [project]);
  const integrations: OpenSourceIntegration[] = project.openSourceIntegrations ?? [];

  /* ---------- Discovery state ---------- */
  const [stage, setStage] = useState<Stage>("idle");
  const [urlInput, setUrlInput] = useState("");
  const [urlError, setUrlError] = useState("");
  const [query, setQuery] = useState("");
  const [language, setLanguage] = useState("");
  const [results, setResults] = useState<RepositorySummary[]>([]);
  const [searchTotal, setSearchTotal] = useState(0);
  const [searchError, setSearchError] = useState("");
  const [searchedFor, setSearchedFor] = useState("");
  const [searchingRepo, setSearchingRepo] = useState("");
  const [analyzingRepo, setAnalyzingRepo] = useState("");
  const [lastAnalyzedUrl, setLastAnalyzedUrl] = useState("");
  const [analyzeError, setAnalyzeError] = useState("");

  /* ---------- Analysis state ---------- */
  const [analysis, setAnalysis] = useState<RepoAnalysis | null>(null);
  const structures = useMemo(() => buildStructures(analysis), [analysis]);

  /* ---------- Graph state ---------- */
  const [expandedClusters, setExpandedClusters] = useState<Set<string>>(new Set());
  const [expandedFiles, setExpandedFiles] = useState<Set<string>>(new Set());
  const [filter, setFilter] = useState<FilterId>("all");
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [showLabels, setShowLabels] = useState(true);
  const [showRelationships, setShowRelationships] = useState(true);
  const [graphQuery, setGraphQuery] = useState("");
  const [graphResultsOpen, setGraphResultsOpen] = useState(false);
  const [webglOk, setWebglOk] = useState(true);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [graphNudge, setGraphNudge] = useState(0);

  /* ---------- Selection / scope state ---------- */
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [includeOptional, setIncludeOptional] = useState(false);
  const [scope, setScope] = useState<SelectionScope | null>(null);
  const [scopeBusy, setScopeBusy] = useState(false);
  const [scopeError, setScopeError] = useState("");
  const [scopeAttempt, setScopeAttempt] = useState(0);

  /* ---------- AI state ---------- */
  const [aiQuestion, setAiQuestion] = useState("");
  const [aiBusy, setAiBusy] = useState(false);
  const [aiError, setAiError] = useState("");
  const [aiResult, setAiResult] = useState<RepoAnswer | null>(null);
  const [aiHistory, setAiHistory] = useState<Array<{ role: "user" | "assistant"; content: string }>>([]);

  /* ---------- Proposal / apply state ---------- */
  const [proposal, setProposal] = useState<IntegrationProposal | null>(null);
  const [proposalBusy, setProposalBusy] = useState(false);
  const [proposalError, setProposalError] = useState("");
  const [approving, setApproving] = useState(false);
  const [applied, setApplied] = useState<AppliedState>(null);
  const [applyError, setApplyError] = useState("");

  /* ---------- Integration history state ---------- */
  const [importsOpen, setImportsOpen] = useState(false);
  const [revertBusy, setRevertBusy] = useState("");
  const [revertError, setRevertError] = useState("");

  /* ---------- Refs ---------- */
  const rootRef = useRef<HTMLDivElement | null>(null);
  const mountRef = useRef<HTMLDivElement | null>(null);
  const gRef = useRef<HTMLDivElement | null>(null);
  const fgRef = useRef<ForceGraphMethods | undefined>(undefined);
  const nodeCacheRef = useRef<Map<string, ONode>>(new Map());
  const visualsRef = useRef<Map<string, NodeVisual>>(new Map());
  const sceneRef = useRef<THREE.Scene | null>(null);
  const didFitRef = useRef<string | null>(null);
  const aiInputRef = useRef<HTMLInputElement | null>(null);
  const selectedNodeIdRef = useRef<string | null>(null);
  const selectedIdsRef = useRef<string[]>([]);
  const selectedIdsSetRef = useRef<Set<string>>(new Set());
  const hoveredIdRef = useRef<string | null>(null);
  const showLabelsRef = useRef(true);
  const showRelationshipsRef = useRef(true);
  const selectionModeRef = useRef(false);
  const activeSubsetRef = useRef<ActiveSubset>(null);
  const visibleIdSetRef = useRef<Set<string>>(new Set());
  const narrowRef = useRef(false);
  const linkGroupRef = useRef<THREE.Group | null>(null);
  const linkGeoRef = useRef<{ cyl: THREE.CylinderGeometry; cone: THREE.ConeGeometry } | null>(null);
  const linkMatCacheRef = useRef<Map<string, THREE.MeshBasicMaterial>>(new Map());
  const lastAiQuestionRef = useRef("");
  const labelVectorRef = useRef(new THREE.Vector3());
  const engineTicksRef = useRef(0);

  /* ---------- Derived node lookup ---------- */
  const nodeById = structures?.nodeById ?? new Map<string, RepoGraphNode>();
  const selectedNode = selectedNodeId ? nodeById.get(selectedNodeId) ?? null : null;

  /* ---------- Visible nodes (progressive exploration + filter) ---------- */
  const visibleNodes = useMemo<RepoGraphNode[]>(() => {
    if (!analysis || !structures) return [];
    const out: RepoGraphNode[] = [];
    const seen = new Set<string>();
    const add = (node: RepoGraphNode) => {
      if (seen.has(node.id)) return;
      seen.add(node.id);
      out.push(node);
    };
    add(structures.repoNode);
    for (const cluster of structures.clusterNodes) add(cluster);
    const ext = structures.externalCluster;

    if (filter === "all" || filter === "code" || filter === "tests") {
      for (const cluster of structures.clusterNodes) {
        if (cluster.id === EXTERNAL_CLUSTER_ID) continue;
        const files = structures.filesByCluster.get(cluster.id) ?? [];
        const forced =
          filter === "code"
            ? files.some((file) => file.meta?.Kind === "code")
            : filter === "tests"
              ? files.some((file) => file.meta?.Kind === "test")
              : false;
        if (!expandedClusters.has(cluster.id) && !forced) continue;
        for (const file of files) {
          const kind = file.meta?.Kind ?? "";
          if (filter === "code" && kind !== "code") continue;
          if (filter === "tests" && kind !== "test") continue;
          add(file);
          const symbols = structures.symbolsByFile.get(file.id) ?? [];
          if (expandedFiles.has(file.id) || filter !== "all") {
            if (filter !== "all") continue;
            for (const symbol of symbols) add(symbol);
          }
        }
      }
      if (filter === "all" && ext) {
        if (expandedClusters.has(ext.id)) {
          for (const pkg of structures.externalPackages) add(pkg);
        }
      }
    } else if (filter === "routes") {
      const fileIds = new Set<string>();
      for (const route of structures.routes) {
        if (route.filePath) fileIds.add(route.filePath);
      }
      for (const file of structures.files) {
        if (file.path && fileIds.has(file.path)) add(file);
      }
      for (const route of structures.routes) add(route);
    } else if (filter === "packages" && ext) {
      add(ext);
      for (const pkg of structures.externalPackages) add(pkg);
    }
    return out;
  }, [analysis, structures, expandedClusters, expandedFiles, filter]);

  /* ---------- Visible edges ---------- */
  const visibleNodeIds = useMemo(
    () => new Set(visibleNodes.map((node) => node.id)),
    [visibleNodes],
  );
  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);

  const activeSubset = useMemo<ActiveSubset>(() => {
    if (!structures || !selectedNodeId) return null;
    const nodes = new Set<string>([selectedNodeId]);
    const edges = new Set<string>();
    for (const edge of structures.edges) {
      const touches = edge.source === selectedNodeId || edge.target === selectedNodeId;
      if (!touches) continue;
      edges.add(edge.id);
      const other = edge.source === selectedNodeId ? edge.target : edge.source;
      if (edge.type === "contains") nodes.add(other);
      else if (nodes.size < 90) nodes.add(other);
    }
    return { nodes, edges };
  }, [structures, selectedNodeId]);

  const visibleLinks = useMemo<RepoGraphEdge[]>(() => {
    if (!structures) return [];
    const out: RepoGraphEdge[] = [];
    for (const edge of structures.edges) {
      if (!visibleNodeIds.has(edge.source) || !visibleNodeIds.has(edge.target)) continue;
      if (edge.type === "contains") {
        if (edge.source === EXTERNAL_CLUSTER_ID && filter !== "all" && filter !== "packages") continue;
        out.push(edge);
        continue;
      }
      const active = activeSubset?.edges.has(edge.id) ?? false;
      if (!showRelationships && !active) continue;
      out.push(edge);
    }
    return out;
  }, [structures, visibleNodeIds, showRelationships, activeSubset, filter]);

  /* ---------- Graph data (stable node objects, fresh arrays) ---------- */
  const visibleSig = `${visibleNodes.map((node) => node.id).join(",")}|${visibleLinks
    .map((edge) => edge.id)
    .join(",")}`;
  const styleSig = `${selectedNodeId ?? ""}|${selectedIds.join(",")}|${hoveredId ?? ""}|${
    selectionMode ? "1" : "0"
  }|${showLabels ? "1" : "0"}|${showRelationships ? "1" : "0"}`;

  const ensureNodeObject = useCallback(
    (node: RepoGraphNode): ONode => {
      const cached = nodeCacheRef.current.get(node.id);
      if (cached) return cached;
      const pos = structures?.positions.get(node.id) ?? { x: 0, y: 0, z: 0 };
      const object: ONode = {
        id: node.id,
        data: node,
        x: pos.x,
        y: pos.y,
        z: pos.z,
        fx: pos.x,
        fy: pos.y,
        fz: pos.z,
      };
      nodeCacheRef.current.set(node.id, object);
      return object;
    },
    [structures],
  );

  const fgGraphData = useMemo(() => {
    /* Relationships are drawn by our own Three.js layer (see rebuildSceneLinks);
       the force graph only carries nodes, whose positions are fixed. */
    const nodes = visibleNodes.map((node) => ensureNodeObject(node));
    return { nodes, links: [] as OLink[] };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visibleSig, styleSig, ensureNodeObject, graphNudge]);

  /* ---------- Refs kept in sync for Three.js callbacks ---------- */
  selectedNodeIdRef.current = selectedNodeId;
  selectedIdsRef.current = selectedIds;
  selectedIdsSetRef.current = selectedSet;
  hoveredIdRef.current = hoveredId;
  showLabelsRef.current = showLabels;
  showRelationshipsRef.current = showRelationships;
  selectionModeRef.current = selectionMode;
  activeSubsetRef.current = activeSubset;
  visibleIdSetRef.current = visibleNodeIds;

  /* ---------- Reset the explorer for a new analysis ---------- */
  const disposeAllVisuals = useCallback(() => {
    for (const visual of visualsRef.current.values()) disposeVisual(visual);
    visualsRef.current.clear();
    nodeCacheRef.current.clear();
  }, []);

  const resetExplorerFor = useCallback(
    (next: RepoAnalysis) => {
      disposeAllVisuals();
      didFitRef.current = null;
      setExpandedClusters(new Set());
      setExpandedFiles(new Set());
      setFilter("all");
      setSelectedNodeId(null);
      setHoveredId(null);
      setShowLabels(true);
      setShowRelationships(true);
      setGraphQuery("");
      setGraphResultsOpen(false);
      setSelectionMode(false);
      setSelectedIds([]);
      setIncludeOptional(false);
      setScope(null);
      setScopeError("");
      setScopeBusy(false);
      setAiQuestion("");
      setAiResult(null);
      setAiError("");
      setAiBusy(false);
      setProposal(null);
      setProposalError("");
      setProposalBusy(false);
      setApproving(false);
      setApplied(null);
      setApplyError("");
      setImportsOpen(false);
      setAnalyzeError("");
      void next;
    },
    [disposeAllVisuals],
  );

  useEffect(() => {
    return () => {
      disposeAllVisuals();
    };
  }, [disposeAllVisuals]);

  /* ---------- WebGL probe ---------- */
  useEffect(() => {
    try {
      const canvas = document.createElement("canvas");
      const context = canvas.getContext("webgl2") ?? canvas.getContext("webgl");
      setWebglOk(Boolean(context));
    } catch {
      setWebglOk(false);
    }
  }, []);

  /* ---------- Graph container size ---------- */
  useEffect(() => {
    if (stage !== "explorer") return;
    const element = mountRef.current;
    if (!element) return;
    const measure = () => {
      const rect = element.getBoundingClientRect();
      narrowRef.current = rect.width < 520;
      setSize((previous) => {
        const next = { w: Math.round(rect.width), h: Math.round(rect.height) };
        return previous.w === next.w && previous.h === next.h ? previous : next;
      });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [stage]);

  /* ---------- Visual refresh (selection, hover, dimming) ---------- */
  const refreshVisuals = useCallback(() => {
    const selected = selectedNodeIdRef.current;
    const picked = selectedIdsSetRef.current;
    const hovered = hoveredIdRef.current;
    const active = activeSubsetRef.current;
    for (const [id, visual] of visualsRef.current) {
      /* Keep node visibility in sync even when the engine is not ticking. */
      const shouldShow = visibleIdSetRef.current.has(id);
      if (visual.group.visible !== shouldShow) visual.group.visible = shouldShow;
      const baseHex = `#${visual.parts[0]?.baseColor.getHexString() ?? "ffffff"}`;
      let color = baseHex;
      let emissive = baseHex;
      let intensity = visual.nodeType === "repository" || visual.nodeType === "cluster" ? 0.18 : 0.11;
      let opacity = 1;
      let scale = 1;
      let labelOpacity = 0.95;
      if (id === selected) {
        color = "#fbf9f3";
        emissive = "#fbf9f3";
        intensity = 0.6;
        scale = 1.28;
      } else if (picked.has(id)) {
        color = "#ecd9a8";
        emissive = "#e6c987";
        intensity = 0.46;
        scale = 1.16;
      } else if (active && !active.nodes.has(id)) {
        opacity = 0.14;
        scale = 0.82;
        labelOpacity = 0.2;
      }
      if (id === hovered) intensity = Math.max(intensity, 0.42);
      for (const part of visual.parts) {
        part.material.color.set(color);
        part.material.emissive.set(emissive);
        part.material.emissiveIntensity = intensity;
        part.material.opacity = opacity;
        part.material.transparent = opacity < 1;
        part.material.depthWrite = opacity >= 1;
      }
      visual.group.scale.setScalar(scale);
      const labelMaterial = visual.label.material as THREE.SpriteMaterial;
      labelMaterial.opacity = labelOpacity;
    }
  }, []);

  /* ---------- Zoom-dependent labels ---------- */
  const refreshLabels = useCallback(() => {
    const fg = fgRef.current;
    if (!fg) return;
    const camera = fg.camera();
    const controls = fg.controls() as unknown as { target?: THREE.Vector3 } | undefined;
    const target = controls?.target ?? new THREE.Vector3(0, 0, 0);
    const zoomDist = camera.position.distanceTo(target);
    const selected = selectedNodeIdRef.current;
    const hovered = hoveredIdRef.current;
    const picked = selectedIdsSetRef.current;
    const active = activeSubsetRef.current;
    const show = showLabelsRef.current;
    const visible = visibleIdSetRef.current;
    const vec = labelVectorRef.current;
    for (const [id, visual] of visualsRef.current) {
      if (!visible.has(id)) {
        visual.label.visible = false;
        continue;
      }
      const node = nodeCacheRef.current.get(id);
      if (!node) continue;
      vec.set(node.x ?? 0, node.y ?? 0, node.z ?? 0);
      const dist = camera.position.distanceTo(vec);
      const forced = id === selected || id === hovered || picked.has(id);
      let shown = false;
      if (forced) shown = true;
      else if (show) {
        const type = node.data.type;
        const inActive = !active || active.nodes.has(id);
        /* Narrow canvases cannot fit many labels at once; reveal them on zoom. */
        const narrow = narrowRef.current;
        if (type === "repository") shown = zoomDist < 1900;
        else if (type === "cluster") shown = zoomDist < (narrow ? 520 : 1900);
        else if (type === "external") shown = !narrow && zoomDist < 820 && dist < 600;
        else if (type === "file") shown = inActive && dist < (narrow ? 340 : 560) && zoomDist < (narrow ? 460 : 760);
        else if (type === "route") shown = inActive && !narrow && zoomDist < 700 && dist < 460;
        else shown = inActive && dist < (narrow ? 260 : 330) && zoomDist < (narrow ? 330 : 390);
      }
      visual.label.visible = shown;
      if (!shown) continue;
      const factor = THREE.MathUtils.clamp(dist / 640, 0.55, 3.6);
      const widthPx = Number(visual.label.userData.labelW ?? 200);
      const heightPx = Number(visual.label.userData.labelH ?? 46);
      const scale = visual.labelScale * factor;
      visual.label.scale.set(widthPx * scale, heightPx * scale, 1);
    }
  }, []);

  useEffect(() => {
    refreshVisuals();
    refreshLabels();
  }, [
    refreshVisuals,
    refreshLabels,
    selectedNodeId,
    selectedIds,
    hoveredId,
    selectionMode,
    activeSubset,
    visibleSig,
    showLabels,
    showRelationships,
    filter,
  ]);

  /* ---------- Scene relationships (own Three.js layer) ---------- */

  const ensureLinkGroup = useCallback(() => {
    const fg = fgRef.current;
    if (!fg) return null;
    const scene = fg.scene();
    if (!scene) return null;
    let group = scene.getObjectByName("ose-relationships") as THREE.Group | undefined;
    if (!group) {
      group = new THREE.Group();
      group.name = "ose-relationships";
      scene.add(group);
    }
    linkGroupRef.current = group;
    return group;
  }, []);

  const rebuildSceneLinks = useCallback(() => {
    const group = ensureLinkGroup();
    if (!group) return;
    for (const child of [...group.children]) group.remove(child);
    if (!linkGeoRef.current) {
      linkGeoRef.current = {
        cyl: new THREE.CylinderGeometry(1, 1, 1, 6, 1, true),
        cone: new THREE.ConeGeometry(1, 2.6, 8),
      };
    }
    const { cyl, cone } = linkGeoRef.current;
    const materialFor = (color: string, opacity: number) => {
      const key = `${color}|${opacity.toFixed(2)}`;
      const cache = linkMatCacheRef.current;
      let material = cache.get(key);
      if (!material) {
        material = new THREE.MeshBasicMaterial({
          color,
          transparent: opacity < 1,
          opacity,
          depthWrite: opacity >= 1,
          fog: false,
        });
        cache.set(key, material);
      }
      return material;
    };
    const active = activeSubsetRef.current;
    const selected = selectedNodeIdRef.current;
    const hovered = hoveredIdRef.current;
    const up = new THREE.Vector3(0, 1, 0);
    const start = new THREE.Vector3();
    const end = new THREE.Vector3();
    const dir = new THREE.Vector3();
    const mid = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    let arrows = 0;
    for (const edge of visibleLinks) {
      const from = nodeCacheRef.current.get(edge.source);
      const to = nodeCacheRef.current.get(edge.target);
      if (!from || !to) continue;
      start.set(from.x, from.y, from.z);
      end.set(to.x, to.y, to.z);
      dir.subVectors(end, start);
      const length = dir.length();
      if (length < 2) continue;
      dir.divideScalar(length);
      const fromR = TYPE_META[from.data.type]?.radius ?? 3;
      const toR = TYPE_META[to.data.type]?.radius ?? 3;
      const startPad = Math.min(length * 0.3, Math.max(1.4, fromR * 1.02));
      const endPad = Math.min(length * 0.3, Math.max(1.4, toR * 1.1));
      const segLen = Math.max(0.6, length - startPad - endPad);
      start.addScaledVector(dir, startPad);
      mid.copy(start).addScaledVector(dir, segLen / 2);
      const isRelated = !active || active.edges.has(edge.id);
      const isFocusEdge = Boolean(active && active.edges.has(edge.id));
      const touchesHover = hovered === edge.source || hovered === edge.target;
      let color: string;
      let radius: number;
      let opacity: number;
      if (!isRelated) {
        color = edge.type === "contains" ? "#141413" : "#1b1b1a";
        radius = edge.type === "contains" ? 0.2 : 0.26;
        opacity = 0.5;
      } else {
        switch (edge.type) {
          case "contains":
            color = "#3c3c38";
            radius = 0.32;
            break;
          case "imports":
            color = edge.evidence === "inferred" ? "#8d8c86" : "#c8c6bf";
            radius = edge.evidence === "inferred" ? 0.32 : 0.48;
            break;
          case "calls":
            color = "#8f8d85";
            radius = 0.3;
            break;
          case "depends-on":
            color = "#787670";
            radius = 0.28;
            break;
          case "tested-by":
            color = "#5e5d58";
            radius = 0.24;
            break;
          case "extends":
          case "implements":
            color = "#aaa8a0";
            radius = 0.32;
            break;
          default:
            color = "#75736d";
            radius = 0.28;
        }
        opacity = edge.type === "contains" ? 0.85 : 0.9;
        if (isFocusEdge) {
          color = "#efece4";
          radius += 0.28;
          opacity = 1;
        } else if (touchesHover && !selected) {
          color = "#d5d2ca";
          radius += 0.1;
        }
      }
      const material = materialFor(color, opacity);
      const mesh = new THREE.Mesh(cyl, material);
      mesh.position.copy(mid);
      quat.setFromUnitVectors(up, dir);
      mesh.quaternion.copy(quat);
      mesh.scale.set(radius, segLen, radius);
      group.add(mesh);
      if (
        edge.type !== "contains" &&
        isRelated &&
        (isFocusEdge || !active) &&
        arrows < 220
      ) {
        const arrow = new THREE.Mesh(cone, material);
        arrow.position.copy(start).addScaledVector(dir, segLen - 0.4);
        arrow.quaternion.copy(quat);
        const size = Math.max(1.05, radius * 2.5);
        arrow.scale.set(size, size * 1.2, size);
        group.add(arrow);
        arrows += 1;
      }
    }
  }, [visibleLinks, ensureLinkGroup]);

  useEffect(() => {
    rebuildSceneLinks();
  }, [
    rebuildSceneLinks,
    styleSig,
    selectedNodeId,
    selectedIds,
    hoveredId,
    visibleSig,
    showRelationships,
    filter,
  ]);

  useEffect(() => {
    return () => {
      for (const material of linkMatCacheRef.current.values()) material.dispose();
      linkMatCacheRef.current.clear();
      linkGeoRef.current?.cyl.dispose();
      linkGeoRef.current?.cone.dispose();
      linkGeoRef.current = null;
      linkGroupRef.current = null;
    };
  }, []);

  /* ---------- Camera helpers ---------- */
  const focusNode = useCallback(
    (id: string, distanceOverride?: number) => {
      const fg = fgRef.current;
      if (!fg) return;
      const object = nodeCacheRef.current.get(id);
      if (!object) return;
      const data = object.data;
      const distance = distanceOverride ?? FOCUS_DISTANCE[data.type] ?? 340;
      const target = { x: object.x ?? 0, y: object.y ?? 0, z: object.z ?? 0 };
      const dir = new THREE.Vector3(0.42, 0.34, 1).normalize().multiplyScalar(distance);
      fg.cameraPosition(
        { x: target.x + dir.x, y: target.y + dir.y, z: target.z + dir.z },
        target,
        reduce ? 0 : 700,
      );
    },
    [reduce],
  );

  const frameAll = useCallback(() => {
    const fg = fgRef.current;
    if (!fg) return;
    fg.zoomToFit(
      reduce ? 0 : 650,
      narrowRef.current ? 14 : 72,
      (node: object) => visibleIdSetRef.current.has(String((node as ONode).id)),
    );
  }, [reduce]);

  const resetCamera = useCallback(() => {
    const fg = fgRef.current;
    if (!fg) return;
    fg.cameraPosition({ x: 210, y: 165, z: 780 }, { x: 0, y: 0, z: 0 }, reduce ? 0 : 600);
  }, [reduce]);

  const zoomBy = useCallback(
    (factor: number) => {
      const fg = fgRef.current;
      if (!fg) return;
      const camera = fg.camera();
      const controls = fg.controls() as unknown as { target?: THREE.Vector3 } | undefined;
      const target = controls?.target ?? new THREE.Vector3(0, 0, 0);
      const position = camera.position.clone().sub(target).multiplyScalar(factor).add(target);
      fg.cameraPosition(
        { x: position.x, y: position.y, z: position.z },
        { x: target.x, y: target.y, z: target.z },
        reduce ? 0 : 240,
      );
    },
    [reduce],
  );

  /* ---------- Engine nudge after mount ----------
     Node positions are fixed (fx/fy/fz) for spatial stability, so the force
     engine cools down quickly. The renderer syncs custom node/link objects only
     while the engine ticks. Re-sending the graph data once after mount restarts
     a short tick cycle, which makes every object visible without moving nodes. */
  useEffect(() => {
    if (stage !== "explorer" || !analysis || !webglOk || size.w < 20) return;
    const sync = () => {
      refreshVisuals();
      refreshLabels();
      rebuildSceneLinks();
    };
    const first = window.setTimeout(() => setGraphNudge((value) => value + 1), 220);
    const second = window.setTimeout(() => setGraphNudge((value) => value + 1), 1100);
    const syncA = window.setTimeout(sync, 500);
    const syncB = window.setTimeout(sync, 1900);
    const syncC = window.setTimeout(sync, 3200);
    return () => {
      window.clearTimeout(first);
      window.clearTimeout(second);
      window.clearTimeout(syncA);
      window.clearTimeout(syncB);
      window.clearTimeout(syncC);
    };
  }, [stage, analysis, webglOk, size.w, size.h, refreshVisuals, refreshLabels, rebuildSceneLinks]);

  /* ---------- Three.js scene setup (fog, lights, controls) ---------- */
  useEffect(() => {
    if (stage !== "explorer" || !analysis) return;
    const fg = fgRef.current;
    if (!fg) return;
    const scene = fg.scene();
    if (sceneRef.current !== scene) {
      sceneRef.current = scene;
      scene.fog = new THREE.FogExp2(0x070707, 0.00042);
      const ambient = new THREE.AmbientLight(0xffffff, 1.45);
      const key = new THREE.DirectionalLight(0xffffff, 1.7);
      key.position.set(420, 520, 480);
      const fill = new THREE.DirectionalLight(0x9fb2c2, 0.55);
      fill.position.set(-480, -220, -420);
      fg.lights([ambient, key, fill]);
      /* Relationships live in their own group inside the same scene. */
      const linkGroup = new THREE.Group();
      linkGroup.name = "ose-relationships";
      scene.add(linkGroup);
      linkGroupRef.current = linkGroup;
    }
    const controls = fg.controls() as unknown as {
      minDistance?: number;
      maxDistance?: number;
      addEventListener?: (type: string, listener: () => void) => void;
      removeEventListener?: (type: string, listener: () => void) => void;
    } | undefined;
    if (controls) {
      controls.minDistance = 22;
      controls.maxDistance = 2600;
    }
    const onChange = () => refreshLabels();
    controls?.addEventListener?.("change", onChange);
    refreshLabels();
    refreshVisuals();
    return () => {
      controls?.removeEventListener?.("change", onChange);
    };
  }, [stage, analysis, size.w, size.h, refreshLabels, refreshVisuals]);

  /* ---------- Initial camera framing per analysis ---------- */
  useEffect(() => {
    if (stage !== "explorer" || !analysis || !webglOk) return;
    if (size.w < 20 || size.h < 20) return;
    if (didFitRef.current === analysis.id) return;
    const timer = window.setTimeout(() => {
      const fg = fgRef.current;
      if (!fg) return;
      didFitRef.current = analysis.id;
      resetCamera();
      window.setTimeout(() => {
        frameAll();
        refreshLabels();
      }, reduce ? 20 : 120);
    }, 380);
    return () => window.clearTimeout(timer);
  }, [stage, analysis, size.w, size.h, webglOk, reduce, resetCamera, frameAll, refreshLabels]);

  /* ---------- Ratio updates when the side column opens or closes ---------- */
  useEffect(() => {
    // ResizeObserver on the mount element handles this; labels refresh on resize.
    const timer = window.setTimeout(() => refreshLabels(), 120);
    return () => window.clearTimeout(timer);
  }, [selectedNodeId, selectedIds.length, refreshLabels]);

  /* ---------- Analysis cache diagnostics ---------- */
  useEffect(() => {
    if (!analysis) return;
    const label = `${analysis.repository.fullName}@${analysis.commitSha.slice(0, 7)}`;
    rootRef.current?.setAttribute("data-ose-repo", label);
  }, [analysis]);

  /* ---------- Discovery actions ---------- */
  const runSearch = useCallback(
    async (raw?: string, options?: { language?: string }) => {
      const term = (raw ?? query).trim();
      if (term.length < 2) {
        setSearchError("Type at least two characters to search GitHub.");
        return;
      }
      if (raw !== undefined) setQuery(raw);
      const chosenLanguage = options?.language ?? language;
      setSearchError("");
      setSearchedFor(term);
      setStage("searching");
      try {
        const response = await openSourceService.searchRepositories(term, {
          language: chosenLanguage || undefined,
        });
        setResults(response.items);
        setSearchTotal(response.total);
        setStage("results");
      } catch (cause) {
        setResults([]);
        setSearchError(errorMessage(cause, "GitHub search failed. Try again."));
        setStage("results");
      }
    },
    [query, language],
  );

  const analyzeTarget = useCallback(
    async (raw: string) => {
      const target = raw.trim();
      if (!target) {
        setUrlError("Enter a GitHub repository URL, for example https://github.com/owner/repo.");
        return;
      }
      setUrlError("");
      setAnalyzeError("");
      setAnalyzingRepo(labelFromUrl(target));
      setLastAnalyzedUrl(target);
      setStage("analyzing");
      try {
        const next = await openSourceService.analyze(target);
        resetExplorerFor(next);
        setImportsOpen(false);
        setAnalysis(next);
        setStage("explorer");
        onToast(`Analyzed ${next.repository.fullName} at ${next.commitSha.slice(0, 7)}.`);
      } catch (cause) {
        setAnalyzeError(
          errorMessage(cause, "The repository could not be retrieved or analyzed."),
        );
        setStage("error");
      }
    },
    [onToast, resetExplorerFor],
  );

  const submitUrl = (event: FormEvent) => {
    event.preventDefault();
    void analyzeTarget(urlInput);
  };

  const submitSearch = (event: FormEvent) => {
    event.preventDefault();
    void runSearch();
  };

  const closeRepository = () => {
    disposeAllVisuals();
    nodeCacheRef.current.clear();
    sceneRef.current = null;
    didFitRef.current = null;
    setAnalysis(null);
    setStage("idle");
    setImportsOpen(false);
  };

  /* ---------- Selection actions ---------- */
  const toggleSelectId = useCallback((id: string) => {
    setSelectedIds((previous) =>
      previous.includes(id) ? previous.filter((entry) => entry !== id) : [...previous, id],
    );
  }, []);

  const toggleClusterExpanded = useCallback((clusterId: string) => {
    setExpandedClusters((previous) => {
      const next = new Set(previous);
      if (next.has(clusterId)) next.delete(clusterId);
      else next.add(clusterId);
      return next;
    });
  }, []);

  const toggleFileExpanded = useCallback((fileId: string) => {
    setExpandedFiles((previous) => {
      const next = new Set(previous);
      if (next.has(fileId)) next.delete(fileId);
      else next.add(fileId);
      return next;
    });
  }, []);

  /* ---------- Graph search + reveal ---------- */
  const graphResults = useMemo(() => {
    if (!analysis || !structures) return [];
    const term = graphQuery.trim().toLowerCase();
    if (term.length === 0) return [];
    const scored: Array<{ node: RepoGraphNode; score: number }> = [];
    for (const node of analysis.nodes) {
      const name = node.name.toLowerCase();
      const path = (node.path ?? node.filePath ?? "").toLowerCase();
      let score = -1;
      if (name.startsWith(term)) score = 0;
      else if (name.includes(term)) score = 1;
      else if (path.includes(term)) score = 2;
      if (score < 0) continue;
      if (path.includes("test") || path.includes("spec")) score += 4;
      if (node.type === "file") score += 0.5;
      if (node.type === "repository") score += 6;
      scored.push({ node, score });
    }
    scored.sort((a, b) => a.score - b.score || a.node.name.length - b.node.name.length);
    return scored.slice(0, 9).map((entry) => entry.node);
  }, [analysis, structures, graphQuery]);

  const revealNode = useCallback(
    (id: string) => {
      if (!structures) return;
      const node = structures.nodeById.get(id);
      if (!node) return;
      setFilter("all");
      const expandCluster = (clusterId?: string | null) => {
        if (!clusterId) return;
        setExpandedClusters((previous) => {
          if (previous.has(clusterId)) return previous;
          const next = new Set(previous);
          next.add(clusterId);
          return next;
        });
      };
      if (node.type === "cluster") {
        expandCluster(node.id);
      } else if (node.clusterId) {
        expandCluster(node.clusterId);
        if (node.type !== "file") {
          const fileNode = node.filePath ? structures.fileByPath.get(node.filePath) : undefined;
          if (fileNode) {
            expandCluster(fileNode.clusterId);
            setExpandedFiles((previous) => {
              if (previous.has(fileNode.id)) return previous;
              const next = new Set(previous);
              next.add(fileNode.id);
              return next;
            });
          }
        }
      }
      setGraphQuery("");
      setGraphResultsOpen(false);
      setSelectedNodeId(id);
      window.setTimeout(() => focusNode(id, node.type === "cluster" ? 560 : undefined), 140);
    },
    [structures, focusNode],
  );

  const revealPath = useCallback(
    (path: string) => {
      const file = structures?.fileByPath.get(path);
      if (file) revealNode(file.id);
    },
    [structures, revealNode],
  );

  /* ---------- Graph click handlers ---------- */
  const handleNodeClick = useCallback(
    (node: object, event: MouseEvent) => {
      const object = node as unknown as ONode;
      if (!object || !object.data) return;
      if (selectionModeRef.current) {
        toggleSelectId(object.id);
        return;
      }
      if (event && event.detail >= 2) {
        if (object.data.type === "cluster") {
          toggleClusterExpanded(object.id);
          return;
        }
        if (object.data.type === "file") {
          toggleFileExpanded(object.id);
          return;
        }
      }
      setSelectedNodeId(object.id);
    },
    [toggleClusterExpanded, toggleFileExpanded, toggleSelectId],
  );

  const handleNodeHover = useCallback((node: object | null) => {
    const next = node ? (node as unknown as ONode).id : null;
    setHoveredId((previous) => (previous === next ? previous : next));
  }, []);

  /* ---------- Node / link rendering callbacks ---------- */
  const objectForNode = useCallback((node: object) => {
    const object = node as unknown as ONode;
    const existing = visualsRef.current.get(object.id);
    if (existing && existing.group.userData.__oseNodeId === object.id) return existing.group;
    const visual = createVisual(object.data);
    visual.group.userData.__oseNodeId = object.id;
    visual.group.position.set(object.x, object.y, object.z);
    visualsRef.current.set(object.id, visual);
    const selected = selectedNodeIdRef.current;
    const picked = selectedIdsSetRef.current;
    const active = activeSubsetRef.current;
    const baseHex = `#${visual.parts[0]?.baseColor.getHexString() ?? "ffffff"}`;
    let color = baseHex;
    let emissive = baseHex;
    let intensity = visual.nodeType === "repository" || visual.nodeType === "cluster" ? 0.18 : 0.11;
    let opacity = 1;
    let scale = 1;
    if (object.id === selected) {
      color = "#fbf9f3";
      emissive = "#fbf9f3";
      intensity = 0.6;
      scale = 1.28;
    } else if (picked.has(object.id)) {
      color = "#ecd9a8";
      emissive = "#e6c987";
      intensity = 0.46;
      scale = 1.16;
    } else if (active && !active.nodes.has(object.id)) {
      opacity = 0.14;
      scale = 0.82;
    }
    for (const part of visual.parts) {
      part.material.color.set(color);
      part.material.emissive.set(emissive);
      part.material.emissiveIntensity = intensity;
      part.material.opacity = opacity;
      part.material.transparent = opacity < 1;
      part.material.depthWrite = opacity >= 1;
    }
    visual.group.scale.setScalar(scale);
    return visual.group;
  }, []);

  const tooltipForNode = useCallback((node: object) => {
    const object = node as unknown as ONode;
    const data = object?.data;
    if (!data) return "";
    const path = data.path ? `<small>${escapeHtml(shortText(data.path, 72))}${data.lineStart ? `:${data.lineStart}` : ""}</small>` : "";
    const note = data.type === "cluster" ? "Double-click to expand or collapse" : data.type === "file" ? "Double-click to show or hide symbols" : EVIDENCE_SHORT[data.evidence];
    return `<div class="ose-tip"><strong>${escapeHtml(data.name)}</strong><span>${escapeHtml(NODE_TYPE_LABEL[data.type])} · ${escapeHtml(note)}</span>${path}</div>`;
  }, []);

  const nodeVisibilityFor = useCallback(
    (node: object) => visibleIdSetRef.current.has(String((node as unknown as ONode).id)),
    [],
  );

  /* ---------- Scope analysis (debounced, stale-safe) ---------- */
  useEffect(() => {
    if (!analysis || selectedIds.length === 0) {
      setScope(null);
      setScopeBusy(false);
      setScopeError("");
      return;
    }
    let cancelled = false;
    setScopeBusy(true);
    setScopeError("");
    const timer = window.setTimeout(() => {
      openSourceService
        .scope({
          id: analysis.id,
          selectedIds,
          includeOptional,
          profile,
        })
        .then((next) => {
          if (cancelled) return;
          setScope(next);
          setScopeBusy(false);
        })
        .catch((cause) => {
          if (cancelled) return;
          setScope(null);
          setScopeBusy(false);
          setScopeError(errorMessage(cause, "Dependency analysis failed."));
        });
    }, 280);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [analysis, selectedIds, includeOptional, profile, scopeAttempt]);

  /* ---------- AI assistant ---------- */
  const askAi = useCallback(
    async (text?: string) => {
      if (!analysis) return;
      const question = (text ?? aiQuestion).trim();
      if (question.length < 2) return;
      lastAiQuestionRef.current = question;
      setAiQuestion(question);
      setAiBusy(true);
      setAiError("");
      setAiResult(null);
      try {
      const result = await openSourceService.ask(
        analysis.id,
        question,
        profile,
        selectedNodeIdRef.current,
        {
          userId: user?.id,
          projectId: project.id,
          analysis,
          history: aiHistory,
        },
      );
      setAiHistory((prev) => [
        ...prev.slice(-8),
        { role: "user", content: question },
        { role: "assistant", content: result.answer },
      ]);
      setAiResult(result);
      } catch (cause) {
        setAiError(errorMessage(cause, "The repository assistant could not answer."));
      } finally {
        setAiBusy(false);
      }
    },
    [analysis, aiQuestion, profile, user?.id, project.id, aiHistory],
  );

  const submitAi = (event: FormEvent) => {
    event.preventDefault();
    void askAi();
  };

  /* ---------- Proposal ---------- */
  const prepareProposal = useCallback(async () => {
    if (!analysis || selectedIds.length === 0) return;
    setProposalBusy(true);
    setProposalError("");
    setApplyError("");
    setApplied(null);
    try {
      const next = await openSourceService.prepareIntegration({
        id: analysis.id,
        selectedIds,
        includeOptional,
        profile,
        existingPaths: existingIntegrationPaths(project),
      });
      setProposal(next);
    } catch (cause) {
      setProposalError(errorMessage(cause, "The integration proposal could not be generated."));
    } finally {
      setProposalBusy(false);
    }
  }, [analysis, selectedIds, includeOptional, profile, project]);

  const approveProposal = useCallback(async () => {
    if (!proposal || !analysis) return;
    setApproving(true);
    setApplyError("");
    try {
      const result = await onApplyIntegration(proposal, analysis);
      if (result.ok) {
        setApplied({ ok: true, note: result.note });
        onToast(result.note);
        setSelectedIds([]);
        setSelectionMode(false);
        setScope(null);
      } else {
        setApplied(null);
        setApplyError(result.note || "The integration could not be applied.");
      }
    } catch (cause) {
      setApplied(null);
      setApplyError(errorMessage(cause, "The integration could not be applied."));
    } finally {
      setApproving(false);
    }
  }, [proposal, analysis, onApplyIntegration, onToast]);

  const closeProposal = useCallback(() => {
    if (applied?.ok) {
      setProposal(null);
      setApplied(null);
      setApplyError("");
      return;
    }
    setProposal(null);
    setApplied(null);
    setApplyError("");
    onToast("Proposal rejected. Nothing was changed.");
  }, [applied, onToast]);

  const downloadPatch = useCallback(() => {
    if (!proposal) return;
    const blob = new Blob([proposal.patch], { type: "text/x-patch;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `${proposal.source.owner}-${proposal.source.repo}-${proposal.source.commitSha.slice(0, 7)}.patch`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1200);
  }, [proposal]);

  /* ---------- Integration history ---------- */
  const rollbackIntegration = useCallback(
    async (integrationId: string) => {
      setRevertError("");
      setRevertBusy(integrationId);
      try {
        const result = await onRevertIntegration(integrationId);
        if (result.ok) onToast(result.note);
        else setRevertError(result.note || "The integration could not be rolled back.");
      } catch (cause) {
        setRevertError(errorMessage(cause, "The integration could not be rolled back."));
      } finally {
        setRevertBusy("");
      }
    },
    [onRevertIntegration, onToast],
  );

  /* ---------- Derived inspector data ---------- */
  const inspectorRelations = useMemo(() => {
    if (!selectedNode || !structures) {
      return { outgoing: [] as RepoGraphEdge[], incoming: [] as RepoGraphEdge[] };
    }
    const rank = (edge: RepoGraphEdge) => (edge.type === "contains" ? 1 : 0);
    const sort = (list: RepoGraphEdge[]) =>
      [...list].sort((a, b) => rank(a) - rank(b)).slice(0, 9);
    return {
      outgoing: sort(structures.edgesOut.get(selectedNode.id) ?? []),
      incoming: sort(structures.edgesIn.get(selectedNode.id) ?? []),
    };
  }, [selectedNode, structures]);

  const inspectorSymbols = useMemo(() => {
    if (!selectedNode || !structures) return [];
    if (selectedNode.type === "file") return structures.symbolsByFile.get(selectedNode.id) ?? [];
    return [];
  }, [selectedNode, structures]);

  const inspectorFiles = useMemo(() => {
    if (!selectedNode || !structures || selectedNode.type !== "cluster") return [];
    if (selectedNode.id === EXTERNAL_CLUSTER_ID) return structures.externalPackages.slice(0, 12);
    return structures.filesByCluster.get(selectedNode.id) ?? [];
  }, [selectedNode, structures]);

  const inspectorFileRecord = useMemo(() => {
    if (!analysis || !selectedNode) return null;
    const path = selectedNode.type === "file" ? selectedNode.path : selectedNode.filePath;
    if (!path) return null;
    return analysis.files.find((file) => file.path === path) ?? null;
  }, [analysis, selectedNode]);

  /* ---------- Derived counts ---------- */
  const clusterFileCounts = useMemo(() => {
    const counts = new Map<string, number>();
    if (!structures) return counts;
    for (const [clusterId, files] of structures.filesByCluster) counts.set(clusterId, files.length);
    return counts;
  }, [structures]);

  /* ---------- Render helpers ---------- */
  const selectionPanelVisible = selectionMode || selectedIds.length > 0;
  const sideVisible = Boolean(selectedNode) || selectionPanelVisible;
  const repo = analysis?.repository ?? null;
  const licenseMeta = analysis ? LICENSE_STATE_META[analysis.license.state] : null;

  const displayedSelected =
    selectedIds.length > 0 ? selectedIds.map((id) => nodeById.get(id)).filter((n): n is RepoGraphNode => Boolean(n)) : [];

  const stateAttr =
    stage === "explorer"
      ? "populated"
      : stage === "analyzing"
        ? "analyzing"
        : stage === "error"
          ? "error"
          : stage === "searching"
            ? "retrieving"
            : stage === "results"
              ? "results"
              : "empty";

  /* ---------- JSX ---------- */
  return (
    <div
      className={cx("ose-root", sideVisible && "has-side")}
      ref={rootRef}
      data-ose-state={stateAttr}
      data-ose-stage={stage}
      data-ose-analysis={analysis?.id ?? ""}
      data-ose-nodes={analysis?.nodes.length ?? 0}
      data-ose-edges={analysis?.edges.length ?? 0}
      data-ose-visible={visibleNodes.length}
      data-ose-expanded={expandedClusters.size}
      data-ose-filter={filter}
      data-ose-selected={selectedNodeId ?? ""}
      data-ose-select-mode={selectionMode ? "true" : "false"}
      data-ose-selected-count={selectedIds.length}
      data-ose-proposal={proposal ? "1" : "0"}
      data-ose-applied={applied?.ok ? "true" : "false"}
      data-ose-ai={aiResult ? "1" : "0"}
      data-ose-imports={integrations.length}
    >
      <header className="ose-top">
        <div className="ose-top-title">
          <span className="mono-label">OPEN SOURCE EXPLORER</span>
          {stage === "explorer" && repo && analysis ? (
            <div className="ose-repo-line">
              <a
                className="ose-repo-name"
                href={repo.url}
                target="_blank"
                rel="noreferrer"
              >
                {repo.fullName}
                <Icon name="external" size={12} />
              </a>
              <span className="ose-repo-meta">
                ★ {formatCount(repo.stars)} · forks {formatCount(repo.forks)} · updated{" "}
                {friendlyDate(repo.updatedAt)} · {repo.licenseName ?? "no license"} ·{" "}
                {repo.defaultBranch} · commit{" "}
                <code>{analysis.commitSha.slice(0, 7)}</code>
              </span>
            </div>
          ) : (
            <p className="ose-top-sub">
              Discover, understand, and reuse open-source code inside{" "}
              <strong>{project.name}</strong>.
            </p>
          )}
        </div>
        <div className="ose-top-actions">
          {stage !== "explorer" && stage !== "analyzing" && (
            <form className="ose-url-form" onSubmit={submitUrl}>
              <Icon name="source" size={14} />
              <input
                type="text"
                value={urlInput}
                onChange={(event) => setUrlInput(event.target.value)}
                placeholder="https://github.com/owner/repo"
                aria-label="GitHub repository URL"
                spellCheck={false}
                autoComplete="off"
              />
              <button type="submit">Analyze</button>
            </form>
          )}
          {integrations.length > 0 && (
            <div className="ose-imports-wrap">
              <button
                type="button"
                className="ose-imports-btn"
                onClick={() => {
                  setImportsOpen((value) => !value);
                  setRevertError("");
                }}
                aria-expanded={importsOpen}
                aria-label={`Imported open-source components (${integrations.length})`}
              >
                <Icon name="box" size={14} />
                Imports ({integrations.length})
              </button>
              {importsOpen && (
                <>
                  <button
                    type="button"
                    className="ose-pop-backdrop"
                    aria-label="Close import history"
                    onClick={() => setImportsOpen(false)}
                  />
                  <div className="ose-imports-pop" role="dialog" aria-label="Import history">
                    <span className="mono-label">INTEGRATION HISTORY</span>
                    {revertError && (
                      <div className="ose-inline-error" role="alert">
                        <span>{revertError}</span>
                      </div>
                    )}
                    <ul>
                      {integrations.map((entry) => (
                        <li key={entry.id} className="ose-import-item">
                          <div className="ose-import-main">
                            <strong>{entry.repository.fullName}</strong>
                            <small>
                              commit {entry.repository.commitSha.slice(0, 7)} ·{" "}
                              {friendlyDate(entry.appliedAt)} · {entry.files.length} files ·{" "}
                              {entry.license.spdx ?? entry.license.name}
                            </small>
                            {entry.adaptations.length > 0 && (
                              <small>Adaptations: {shortText(entry.adaptations[0], 90)}</small>
                            )}
                          </div>
                          <button
                            type="button"
                            className="ose-secondary ose-revert"
                            onClick={() => void rollbackIntegration(entry.id)}
                            disabled={revertBusy === entry.id}
                          >
                            {revertBusy === entry.id ? "Rolling back…" : "Roll back"}
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                </>
              )}
            </div>
          )}
          {stage === "explorer" && (
            <button
              type="button"
              className="ose-icon-btn"
              onClick={closeRepository}
              aria-label="Close repository"
              title="Close repository"
            >
              <Icon name="close" size={15} />
            </button>
          )}
        </div>
      </header>

      {/* ---------------- Discovery / empty / results ---------------- */}
      {(stage === "idle" || stage === "searching" || stage === "results") && (
        <div className="ose-discovery">
          <div className="ose-discovery-inner">
            <span className="mono-label">REPOSITORY INTELLIGENCE</span>
            <h1>Understand a repository before you use it.</h1>
            <p className="ose-discovery-lead">
              Analyze a public GitHub repository at a pinned commit, explore its architecture
              as a graph, select the code you need, and integrate it with full dependency,
              license, and compatibility review.
            </p>

            <form className="ose-url-form ose-url-form--hero" onSubmit={submitUrl}>
              <Icon name="source" size={16} />
              <input
                type="text"
                value={urlInput}
                onChange={(event) => {
                  setUrlInput(event.target.value);
                  if (urlError) setUrlError("");
                }}
                placeholder="Paste a GitHub repository URL, e.g. https://github.com/tiangolo/fastapi"
                aria-label="GitHub repository URL"
                spellCheck={false}
                autoComplete="off"
              />
              <button type="submit">Analyze repository</button>
            </form>
            {urlError && (
              <p className="ose-inline-error" role="alert">
                {urlError}
              </p>
            )}

            <div className="ose-or" aria-hidden="true">
              <span>or search GitHub</span>
            </div>

            <form className="ose-search-form ose-search-form--hero" onSubmit={submitSearch}>
              <select
                value={language}
                onChange={(event) => setLanguage(event.target.value)}
                aria-label="Programming language"
              >
                <option value="">Any language</option>
                {SEARCH_LANGUAGES.map((entry) => (
                  <option key={entry} value={entry}>
                    {entry}
                  </option>
                ))}
              </select>
              <input
                type="text"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Name, technology, or problem: React authentication, vector database…"
                aria-label="Search repositories"
                spellCheck={false}
                autoComplete="off"
              />
              <button type="submit">Search</button>
            </form>

            <div className="ose-examples" role="group" aria-label="Example searches">
              {SEARCH_EXAMPLES.map((example) => (
                <button
                  key={example}
                  type="button"
                  className="ose-example"
                  onClick={() => {
                    setQuery(example);
                    void runSearch(example);
                  }}
                >
                  {example}
                </button>
              ))}
            </div>

            {stage === "searching" && (
              <div className="ose-search-status" role="status" aria-live="polite">
                <span className="ose-spinner" aria-hidden="true" />
                Searching GitHub for “{searchedFor}”…
              </div>
            )}

            {stage === "results" && searchError && (
              <div className="ose-inline-error ose-search-error" role="alert">
                <span>{searchError}</span>
                <button type="button" onClick={() => void runSearch(searchedFor)}>
                  Try again
                </button>
              </div>
            )}

            {stage === "results" && !searchError && (
              <div className="ose-results">
                <div className="ose-results-head">
                  <span className="mono-label">GITHUB REPOSITORIES</span>
                  <span className="ose-results-count">
                    {results.length} shown{searchTotal > results.length ? ` of ~${formatCount(searchTotal)}` : ""} for “{searchedFor}”
                  </span>
                </div>
                {results.length === 0 ? (
                  <p className="ose-hint">
                    No repositories match that search. Try different words, or paste a repository
                    URL directly.
                  </p>
                ) : (
                  <ul className="ose-result-list">
                    {results.map((item) => (
                      <li key={item.id}>
                        <button
                          type="button"
                          className="ose-result"
                          data-repo={item.fullName}
                          onClick={() => {
                            setSearchingRepo(item.fullName);
                            void analyzeTarget(item.fullName);
                          }}
                        >
                          <div className="ose-result-main">
                            <div className="ose-result-title">
                              <strong>{item.fullName}</strong>
                              {item.archived && <span className="ose-badge ose-badge--muted">archived</span>}
                            </div>
                            <p>{item.description || "No description provided."}</p>
                            <div className="ose-result-meta">
                              {item.language && <span>{item.language}</span>}
                              <span>★ {formatCount(item.stars)}</span>
                              <span>forks {formatCount(item.forks)}</span>
                              <span>updated {friendlyDate(item.updatedAt)}</span>
                              <span>{item.licenseName ?? "no license detected"}</span>
                              <span>branch {item.defaultBranch}</span>
                            </div>
                          </div>
                          <span className="ose-result-action">
                            Analyze
                            <Icon name="arrow-right" size={13} />
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            {integrations.length > 0 && (
              <div className="ose-history">
                <span className="mono-label">IMPORTED IN THIS PROJECT</span>
                <ul>
                  {integrations.map((entry) => (
                    <li key={entry.id}>
                      <div>
                        <strong>{entry.repository.fullName}</strong>
                        <small>
                          commit {entry.repository.commitSha.slice(0, 7)} · {entry.files.length} files ·{" "}
                          {friendlyDate(entry.appliedAt)} · {entry.license.spdx ?? entry.license.name}
                        </small>
                      </div>
                      <button
                        type="button"
                        className="ose-secondary"
                        onClick={() => void rollbackIntegration(entry.id)}
                        disabled={revertBusy === entry.id}
                      >
                        {revertBusy === entry.id ? "Rolling back…" : "Roll back"}
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <p className="ose-note">
              Public repositories need no API key. Private repositories require a server-side
              GitHub integration; never paste tokens here. Mind fetches one pinned commit,
              never executes repository code, and treats repository text as untrusted data.
            </p>
          </div>
        </div>
      )}

      {/* ---------------- Analyzing ---------------- */}
      {stage === "analyzing" && (
        <div className="ose-analyzing" role="status" aria-live="polite">
          <PixelBoot />
          <span className="mono-label">ANALYZING REPOSITORY</span>
          <h2>{analyzingRepo || "GitHub repository"}</h2>
          <p>Retrieving metadata and one pinned commit, then parsing files into a graph. Large repositories can take up to a minute.</p>
          <span className="ose-progress" aria-hidden="true">
            <span />
          </span>
          <button
            type="button"
            className="ose-secondary"
            onClick={() => setStage("idle")}
          >
            Cancel
          </button>
        </div>
      )}

      {/* ---------------- Error + retry ---------------- */}
      {stage === "error" && (
        <div className="ose-error-state" role="alert">
          <span className="ose-error-icon" aria-hidden="true">
            <Icon name="alert" size={22} />
          </span>
          <span className="mono-label">RETRIEVAL FAILED</span>
          <h2>Could not analyze this repository</h2>
          <p>{analyzeError}</p>
          <p className="ose-hint">
            No placeholder repository data is shown when retrieval fails. Check the URL
            (https://github.com/owner/repo) or try again shortly.
          </p>
          <div className="ose-error-actions">
            <button type="button" className="ose-primary" onClick={() => void analyzeTarget(lastAnalyzedUrl)}>
              Try again
            </button>
            <button type="button" className="ose-secondary" onClick={() => setStage("idle")}>
              Try another repository
            </button>
          </div>
        </div>
      )}

      {/* ---------------- Explorer ---------------- */}
      {stage === "explorer" && analysis && structures && repo && (
        <div className="ose-body">
          <div className="ose-main">
            <div className="ose-canvas-wrap">
              <div
                className={cx("ose-canvas", hoveredId && "is-hovering", selectionMode && "is-selecting")}
                ref={mountRef}
              >
                {webglOk && size.w > 0 && size.h > 0 && (
                  <ForceGraph3D
                    key={analysis.id}
                    ref={fgRef as never}
                    width={size.w}
                    height={size.h}
                    graphData={fgGraphData as never}
                    backgroundColor="#070707"
                    showNavInfo={false}
                    controlType="orbit"
                    rendererConfig={{ antialias: true, alpha: false, powerPreference: "high-performance" }}
                    nodeId="id"
                    nodeLabel={(node: object) => tooltipForNode(node)}
                    nodeThreeObject={(node: object) => objectForNode(node)}
                    nodeThreeObjectExtend={false}
                    nodeVisibility={nodeVisibilityFor}
                    enableNodeDrag={true}
                    enableNavigationControls={true}
                    warmupTicks={0}
                    cooldownTicks={40}
                    cooldownTime={1600}
                    onNodeClick={handleNodeClick}
                    onNodeHover={handleNodeHover}
                    onNodeDrag={(node: object) => {
                      const object = node as unknown as ONode;
                      object.fx = object.x;
                      object.fy = object.y;
                      object.fz = object.z;
                    }}
                    onNodeDragEnd={(node: object) => {
                      const object = node as unknown as ONode;
                      object.fx = object.x;
                      object.fy = object.y;
                      object.fz = object.z;
                    }}
                    onBackgroundClick={() => {
                      setSelectedNodeId(null);
                      setGraphResultsOpen(false);
                    }}
                    onEngineTick={() => {
                      const tick = (engineTicksRef.current += 1);
                      /* Sync our own visuals on each tick; the engine only runs briefly. */
                      refreshVisuals();
                      if (tick % 3 === 0) refreshLabels();
                    }}
                    onEngineStop={() => {
                      refreshVisuals();
                      refreshLabels();
                    }}
                  />
                )}
                {!webglOk && (
                  <div className="ose-webgl-error" role="alert">
                    <Icon name="alert" size={18} />
                    <strong>3D graph is unavailable in this browser.</strong>
                    <p>
                      WebGL could not be started. The inspector, dependency analysis, license
                      review, and integration proposal still work through graph search.
                    </p>
                  </div>
                )}
              </div>

              {/* Graph bar: search, filters, selection mode */}
              <div className="ose-graph-bar">
                <div className="ose-graph-search">
                  <Icon name="search" size={13} />
                  <input
                    type="text"
                    value={graphQuery}
                    onChange={(event) => {
                      setGraphQuery(event.target.value);
                      setGraphResultsOpen(true);
                    }}
                    onFocus={() => setGraphResultsOpen(true)}
                    onBlur={() => setGraphResultsOpen(false)}
                    onKeyDown={(event: ReactKeyboardEvent<HTMLInputElement>) => {
                      if (event.key === "Enter" && graphResults.length > 0) {
                        event.preventDefault();
                        revealNode(graphResults[0].id);
                      }
                      if (event.key === "Escape") {
                        setGraphResultsOpen(false);
                        event.currentTarget.blur();
                      }
                    }}
                    placeholder="Search files, symbols, routes…"
                    aria-label="Search repository graph"
                    spellCheck={false}
                    autoComplete="off"
                  />
                  {graphResultsOpen && graphQuery.trim().length > 0 && (
                    <div
                      className="ose-graph-results"
                      role="listbox"
                      aria-label="Graph search results"
                      onMouseDown={(event) => event.preventDefault()}
                    >
                      {graphResults.length === 0 ? (
                        <div className="ose-graph-empty">
                          No node matches “{graphQuery.trim()}”.
                        </div>
                      ) : (
                        graphResults.map((node) => (
                          <button
                            key={node.id}
                            type="button"
                            role="option"
                            aria-selected="false"
                            className="ose-graph-result"
                            data-node={node.id}
                            onClick={() => revealNode(node.id)}
                          >
                            <span className="ose-graph-result-type">
                              {NODE_TYPE_LABEL[node.type]}
                            </span>
                            <strong>{node.name}</strong>
                            {(node.path ?? node.filePath) && (
                              <small>
                                {shortText(node.path ?? node.filePath ?? "", 52)}
                                {node.lineStart ? `:${node.lineStart}` : ""}
                              </small>
                            )}
                          </button>
                        ))
                      )}
                    </div>
                  )}
                </div>
                <div className="ose-filters" role="group" aria-label="Graph filters">
                  {FILTERS.map((entry) => (
                    <button
                      key={entry.id}
                      type="button"
                      className={cx("ose-filter", filter === entry.id && "is-active")}
                      onClick={() => setFilter(entry.id)}
                      aria-pressed={filter === entry.id}
                    >
                      {entry.label}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  className={cx("ose-select-toggle", selectionMode && "is-active")}
                  onClick={() => setSelectionMode((value) => !value)}
                  aria-pressed={selectionMode}
                >
                  <Icon name="layers" size={14} />
                  {selectionMode ? "Selecting components…" : "Select components"}
                </button>
              </div>

              {/* Graph controls */}
              <div className="ose-controls" role="toolbar" aria-label="Graph controls">
                <button type="button" className="ose-ctl" aria-label="Zoom in" title="Zoom in" onClick={() => zoomBy(0.8)}>
                  <Icon name="plus" size={15} />
                </button>
                <button type="button" className="ose-ctl" aria-label="Zoom out" title="Zoom out" onClick={() => zoomBy(1.25)}>
                  <Icon name="minus" size={15} />
                </button>
                <button type="button" className="ose-ctl" aria-label="Fit graph" title="Fit graph" onClick={frameAll}>
                  <Icon name="fit" size={15} />
                </button>
                <button type="button" className="ose-ctl" aria-label="Reset camera" title="Reset camera" onClick={resetCamera}>
                  <Icon name="undo" size={15} />
                </button>
                <span className="ose-ctl-sep" aria-hidden="true" />
                <button
                  type="button"
                  className={cx("ose-ctl", showLabels && "is-on")}
                  aria-label={showLabels ? "Hide labels" : "Show labels"}
                  title={showLabels ? "Hide labels" : "Show labels"}
                  aria-pressed={showLabels}
                  onClick={() => setShowLabels((value) => !value)}
                >
                  <Icon name="eye" size={15} />
                </button>
                <button
                  type="button"
                  className={cx("ose-ctl", showRelationships && "is-on")}
                  aria-label={showRelationships ? "Hide relationships" : "Show relationships"}
                  title={showRelationships ? "Hide relationship links" : "Show relationship links"}
                  aria-pressed={showRelationships}
                  onClick={() => setShowRelationships((value) => !value)}
                >
                  <Icon name="relation" size={15} />
                </button>
                <span className="ose-ctl-sep" aria-hidden="true" />
                <button
                  type="button"
                  className={cx("ose-ctl", selectionMode && "is-on")}
                  aria-label="Toggle selection mode"
                  title="Select components for integration"
                  aria-pressed={selectionMode}
                  onClick={() => setSelectionMode((value) => !value)}
                >
                  <Icon name="layers" size={15} />
                </button>
              </div>

              {/* Legend */}
              <div className="ose-legend" aria-hidden="true">
                <span><i className="ose-lg ose-lg--repo" />Repository</span>
                <span><i className="ose-lg ose-lg--cluster" />Module group</span>
                <span><i className="ose-lg ose-lg--file" />File</span>
                <span><i className="ose-lg ose-lg--symbol" />Symbol</span>
                <span><i className="ose-lg ose-lg--pkg" />Package</span>
                <span className="ose-legend-hint">Click a module to inspect · double-click to expand</span>
              </div>

              {/* Overview stats */}
              <div className="ose-overview" aria-label="Repository analysis summary">
                <span><strong>{analysis.stats.filesInRepo}</strong> files in repo</span>
                <span><strong>{analysis.stats.filesAnalyzed}</strong> parsed</span>
                <span><strong>{analysis.stats.symbolCount}</strong> symbols</span>
                <span><strong>{analysis.stats.edgeCount}</strong> relationships</span>
                <span><strong>{structures.clusterNodes.length}</strong> module groups</span>
                <span className="ose-overview-lang">
                  {analysis.languages.slice(0, 3).map((entry) => `${entry.name} ${entry.percent}%`).join(" · ")}
                </span>
                {licenseMeta && (
                  <button
                    type="button"
                    className={cx("ose-badge", `ose-badge--${licenseMeta.tone}`, "ose-overview-license")}
                    onClick={() => {
                      const rootNode = nodeById.get(structures.repoNode.id);
                      if (rootNode) revealNode(rootNode.id);
                    }}
                    title={analysis.license.reuse}
                  >
                    {licenseMeta.label}: {analysis.license.spdx ?? analysis.license.name}
                  </button>
                )}
              </div>

              {selectionMode && (
                <div className="ose-select-banner" role="status">
                  <span className="ose-select-dot" aria-hidden="true" />
                  Selection mode: click components or modules to add them. {selectedIds.length} selected.
                </div>
              )}
            </div>

            {/* AI assistant */}
            <div className="ose-ai-wrap">
              {aiBusy && (
                <div className="ose-ai-answer" role="status" aria-live="polite">
                  <div className="ose-ai-head">
                    <span className="mono-label">REPOSITORY ASSISTANT</span>
                    <span className="ose-ai-engine">Reading the repository snapshot…</span>
                  </div>
                  <p className="ose-loading-line">Searching files, symbols, and dependency paths…</p>
                </div>
              )}
              {aiError && !aiBusy && (
                <div className="ose-ai-answer" role="alert">
                  <div className="ose-ai-head">
                    <span className="mono-label">REPOSITORY ASSISTANT</span>
                    <button
                      type="button"
                      className="ose-ai-close"
                      aria-label="Dismiss answer"
                      onClick={() => setAiError("")}
                    >
                      <Icon name="close" size={12} />
                    </button>
                  </div>
                  <div className="ose-inline-error">
                    <span>{aiError}</span>
                    <button type="button" onClick={() => void askAi(lastAiQuestionRef.current)}>
                      Try again
                    </button>
                  </div>
                </div>
              )}
              {aiResult && !aiBusy && (
                <div className="ose-ai-answer" role="status" aria-live="polite" data-ose-answer="1">
                  <div className="ose-ai-head">
                    <span className="mono-label">REPOSITORY ASSISTANT</span>
                    <span className="ose-ai-engine" data-engine={aiResult.engine.mode}>
                      {aiResult.engine.label}
                      {aiResult.engine.mode === "local" ? " · no AI model connected" : aiResult.engine.model ? ` · ${aiResult.engine.model}` : ""}
                    </span>
                    <button
                      type="button"
                      className="ose-ai-close"
                      aria-label="Close answer"
                      onClick={() => setAiResult(null)}
                    >
                      <Icon name="close" size={12} />
                    </button>
                  </div>
                  <p className="ose-ai-text">{aiResult.answer}</p>
                  {aiResult.citations.length > 0 && (
                    <div className="ose-ai-cites">
                      {aiResult.citations.slice(0, 8).map((citation, index) => {
                        const targetId =
                          citation.nodeId ??
                          (citation.path ? structures.fileByPath.get(citation.path)?.id : undefined);
                        return (
                          <button
                            key={`${citation.path}:${citation.lineStart ?? 0}:${index}`}
                            type="button"
                            className="ose-ai-cite"
                            onClick={() => {
                              if (targetId) revealNode(targetId);
                            }}
                            disabled={!targetId}
                          >
                            <Icon name="note" size={11} />
                            {citation.label}
                          </button>
                        );
                      })}
                    </div>
                  )}
                  {aiResult.followUps && aiResult.followUps.length > 0 && (
                    <div className="ose-ai-follow">
                      {aiResult.followUps.slice(0, 4).map((followUp) => (
                        <button
                          key={followUp}
                          type="button"
                          className="ose-example"
                          onClick={() => void askAi(followUp)}
                        >
                          {followUp}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
              <div className="ose-ai-chips" role="group" aria-label="Suggested questions">
                {(selectedNode
                  ? [
                      `Explain how ${selectedNode.name} works in this repository`,
                      `Which files are required for ${selectedNode.name}?`,
                      "Can I use this component in my existing project?",
                    ]
                  : AI_SUGGESTIONS
                ).map((suggestion) => (
                  <button
                    key={suggestion}
                    type="button"
                    className="ose-example"
                    onClick={() => void askAi(suggestion)}
                    disabled={aiBusy}
                  >
                    {suggestion}
                  </button>
                ))}
              </div>
              <form className="ose-ai-form" onSubmit={submitAi}>
                <Icon name="spark" size={15} />
                {selectedNode && (
                  <span className="ose-ai-context">
                    Context: {shortText(selectedNode.name, 22)}
                    <button
                      type="button"
                      aria-label="Clear assistant context"
                      onClick={() => setSelectedNodeId(null)}
                    >
                      <Icon name="close" size={9} />
                    </button>
                  </span>
                )}
                <input
                  ref={aiInputRef}
                  type="text"
                  value={aiQuestion}
                  onChange={(event) => setAiQuestion(event.target.value)}
                  placeholder="Ask about this repository: request lifecycle, authentication, coupling…"
                  aria-label="Ask about this repository"
                  spellCheck={false}
                  autoComplete="off"
                />
                <button type="submit" aria-label="Ask repository assistant" disabled={aiBusy || aiQuestion.trim().length < 2}>
                  {aiBusy ? <span className="ose-spinner" aria-hidden="true" /> : <Icon name="send" size={14} />}
                </button>
              </form>
              <p className="ose-ai-note">
                Answers come from the pinned analysis of {repo.fullName} @ {analysis.commitSha.slice(0, 7)}.
                The local analyzer only reports files, symbols, and edges it found; it does not
                invent components. Engine: {analysis.analysisEngine.label}.
              </p>
            </div>
          </div>

          {/* Side column: selection + inspector */}
          {sideVisible && (
            <aside className="ose-side">
              {selectionPanelVisible && (
                <section className="ose-selection" aria-label="Integration selection">
                  <div className="ose-panel-head">
                    <span className="mono-label">INTEGRATION SELECTION</span>
                    <span className="ose-count" data-ose-selected-count={selectedIds.length}>
                      {selectedIds.length} selected
                    </span>
                  </div>
                  {displayedSelected.length === 0 ? (
                    <p className="ose-hint">
                      {selectionMode
                        ? "Click nodes in the graph to add components. Select a module group to bring its files. Selecting a component opens its dependencies here."
                        : "No components selected yet. Turn on selection mode to pick code to integrate."}
                    </p>
                  ) : (
                    <>
                      <div className="ose-sel-chips">
                        {displayedSelected.map((node) => (
                          <span key={node.id} className="ose-sel-chip">
                            <strong>{shortText(node.name, 26)}</strong>
                            <small>{NODE_TYPE_LABEL[node.type]}</small>
                            <button
                              type="button"
                              aria-label={`Remove ${node.name} from selection`}
                              onClick={() => toggleSelectId(node.id)}
                            >
                              <Icon name="close" size={10} />
                            </button>
                          </span>
                        ))}
                      </div>
                      <div className="ose-sel-actions">
                        <button type="button" className="ose-link-btn" onClick={() => setSelectedIds([])}>
                          Clear selection
                        </button>
                        {selectionMode && (
                          <button
                            type="button"
                            className="ose-link-btn"
                            onClick={() => setSelectionMode(false)}
                          >
                            Exit selection mode
                          </button>
                        )}
                      </div>
                      <label className="ose-check">
                        <input
                          type="checkbox"
                          checked={includeOptional}
                          onChange={(event) => setIncludeOptional(event.target.checked)}
                        />
                        <span>Include optional dependencies (tests and dynamic imports)</span>
                      </label>

                      <div className="ose-scope" data-ose-scope={scope ? "ready" : scopeError ? "error" : "loading"}>
                        {scopeError ? (
                          <div className="ose-inline-error" role="alert">
                            <span>{scopeError}</span>
                            <button type="button" onClick={() => setScopeAttempt((value) => value + 1)}>
                              Try again
                            </button>
                          </div>
                        ) : !scope ? (
                          <p className="ose-loading-line">Analyzing required and optional dependencies…</p>
                        ) : (
                          <>
                            <div className="ose-scope-grid">
                              <div><span>Required files</span><strong>{scope.counts.requiredFiles}</strong></div>
                              <div><span>Optional files</span><strong>{scope.counts.optionalFiles}</strong></div>
                              <div><span>External packages</span><strong>{scope.counts.external}</strong></div>
                              <div><span>Env vars</span><strong>{scope.counts.envVars}</strong></div>
                            </div>
                            <details className="ose-deplist" open>
                              <summary>
                                Required internal dependencies ({scope.requiredFiles.length})
                              </summary>
                              <p className="ose-deplist-note">
                                Required dependencies are always included. Mind does not silently
                                omit them.
                              </p>
                              <ul>
                                {scope.requiredFiles.slice(0, 24).map((file) => (
                                  <li key={file.path}>
                                    <button
                                      type="button"
                                      className="ose-dep-file"
                                      onClick={() => revealPath(file.path)}
                                    >
                                      {shortText(file.path, 46)}
                                    </button>
                                    <small>{file.reason}</small>
                                  </li>
                                ))}
                              </ul>
                              {scope.requiredFiles.length > 24 && (
                                <small className="ose-more">
                                  +{scope.requiredFiles.length - 24} more required files (all included)
                                </small>
                              )}
                            </details>
                            {scope.optionalFiles.length > 0 && (
                              <details className="ose-deplist">
                                <summary>
                                  Optional internal dependencies ({scope.optionalFiles.length}) ·{" "}
                                  {includeOptional ? "included" : "excluded"}
                                </summary>
                                <ul>
                                  {scope.optionalFiles.slice(0, 24).map((file) => (
                                    <li key={file.path}>
                                      <button
                                        type="button"
                                        className="ose-dep-file"
                                        onClick={() => revealPath(file.path)}
                                      >
                                        {shortText(file.path, 46)}
                                      </button>
                                      <small>{file.reason}</small>
                                    </li>
                                  ))}
                                </ul>
                                {scope.optionalFiles.length > 24 && (
                                  <small className="ose-more">+{scope.optionalFiles.length - 24} more</small>
                                )}
                              </details>
                            )}
                            {scope.externalPackages.length > 0 && (
                              <details className="ose-deplist">
                                <summary>External packages ({scope.externalPackages.length})</summary>
                                <ul>
                                  {scope.externalPackages.slice(0, 20).map((pkg) => (
                                    <li key={`${pkg.ecosystem}:${pkg.name}`}>
                                      <code>
                                        {pkg.name}
                                        {pkg.version ? `@${pkg.version}` : ""}
                                      </code>
                                      <small>
                                        {pkg.alreadyPresent ? "already in project stack" : pkg.install} ·{" "}
                                        {pkg.dependencyType}
                                      </small>
                                    </li>
                                  ))}
                                </ul>
                              </details>
                            )}
                            {scope.envVars.length > 0 && (
                              <details className="ose-deplist">
                                <summary>Environment variables ({scope.envVars.length})</summary>
                                <ul>
                                  {scope.envVars.slice(0, 16).map((entry) => (
                                    <li key={entry.name}>
                                      <code>{entry.name}</code>
                                      <small>{entry.files.slice(0, 2).map((file) => shortText(file, 34)).join(", ")}</small>
                                    </li>
                                  ))}
                                </ul>
                              </details>
                            )}
                            {scope.config.length > 0 && (
                              <p className="ose-fw">
                                Configuration in scope: {scope.config.slice(0, 5).join(", ")}
                              </p>
                            )}
                            {scope.frameworkRequirements.length > 0 && (
                              <p className="ose-fw">
                                Framework and runtime requirements: {scope.frameworkRequirements.join(", ")}
                              </p>
                            )}
                            {scope.limitations.length > 0 && (
                              <ul className="ose-limitations">
                                {scope.limitations.slice(0, 4).map((limitation) => (
                                  <li key={limitation}>{limitation}</li>
                                ))}
                              </ul>
                            )}
                          </>
                        )}
                      </div>
                      {proposalError && (
                        <div className="ose-inline-error" role="alert">
                          <span>{proposalError}</span>
                          <button
                            type="button"
                            onClick={() => void prepareProposal()}
                            disabled={proposalBusy}
                          >
                            Try again
                          </button>
                        </div>
                      )}
                      <button
                        type="button"
                        className="ose-prepare"
                        onClick={() => void prepareProposal()}
                        disabled={proposalBusy || !scope || selectedIds.length === 0}
                      >
                        {proposalBusy ? "Preparing integration…" : "Prepare Integration"}
                      </button>
                      <p className="ose-hint">
                        Opens a reviewable proposal. Nothing is copied into {project.name} until
                        you approve it.
                      </p>
                    </>
                  )}
                </section>
              )}

              {selectedNode && (
                <section className="ose-inspector" aria-label="Component inspector">
                  <div className="ose-insp-head">
                    <span className="ose-insp-kicker">
                      {NODE_TYPE_LABEL[selectedNode.type]}
                      <span className={cx("ose-ev", `ose-ev--${selectedNode.evidence}`)}>
                        {EVIDENCE_SHORT[selectedNode.evidence]}
                      </span>
                    </span>
                    <button
                      type="button"
                      className="ose-insp-close"
                      onClick={() => setSelectedNodeId(null)}
                      aria-label="Close inspector"
                    >
                      <Icon name="close" size={13} />
                    </button>
                  </div>
                  <h2 className="ose-insp-title">{selectedNode.name}</h2>
                  {(selectedNode.path ?? selectedNode.filePath) && (
                    <p className="ose-insp-path">
                      {selectedNode.path ?? selectedNode.filePath}
                      {selectedNode.lineStart ? (
                        <>
                          {" "}· lines {selectedNode.lineStart}
                          {selectedNode.lineEnd && selectedNode.lineEnd !== selectedNode.lineStart
                            ? `–${selectedNode.lineEnd}`
                            : ""}
                        </>
                      ) : null}
                    </p>
                  )}
                  <p className="ose-insp-desc">{selectedNode.description}</p>

                  <div className="ose-insp-actions">
                    {selectedNode.type === "cluster" && selectedNode.id !== EXTERNAL_CLUSTER_ID && (
                      <button
                        type="button"
                        className="ose-action"
                        onClick={() => toggleClusterExpanded(selectedNode.id)}
                      >
                        <Icon name="layers" size={13} />
                        {expandedClusters.has(selectedNode.id)
                          ? `Collapse module (${clusterFileCounts.get(selectedNode.id) ?? 0} files)`
                          : `Expand module (${clusterFileCounts.get(selectedNode.id) ?? 0} files)`}
                      </button>
                    )}
                    {selectedNode.type === "cluster" && selectedNode.id === EXTERNAL_CLUSTER_ID && (
                      <button
                        type="button"
                        className="ose-action"
                        onClick={() => toggleClusterExpanded(selectedNode.id)}
                      >
                        <Icon name="layers" size={13} />
                        {expandedClusters.has(selectedNode.id)
                          ? `Collapse external packages (${structures.externalPackages.length})`
                          : `Expand external packages (${structures.externalPackages.length})`}
                      </button>
                    )}
                    {selectedNode.type === "file" && inspectorSymbols.length > 0 && (
                      <button
                        type="button"
                        className="ose-action"
                        onClick={() => toggleFileExpanded(selectedNode.id)}
                      >
                        <Icon name="layers" size={13} />
                        {expandedFiles.has(selectedNode.id)
                          ? `Hide symbols (${inspectorSymbols.length})`
                          : `Show symbols (${inspectorSymbols.length})`}
                      </button>
                    )}
                    {selectedNode.type !== "repository" && selectedNode.type !== "cluster" && (
                      <button
                        type="button"
                        className={cx("ose-action", selectedIds.includes(selectedNode.id) && "is-picked")}
                        onClick={() => toggleSelectId(selectedNode.id)}
                      >
                        <Icon name="check" size={13} />
                        {selectedIds.includes(selectedNode.id)
                          ? "Selected for integration"
                          : "Select for integration"}
                      </button>
                    )}
                    {selectedNode.type === "cluster" && (
                      <button
                        type="button"
                        className={cx("ose-action", selectedIds.includes(selectedNode.id) && "is-picked")}
                        onClick={() => toggleSelectId(selectedNode.id)}
                      >
                        <Icon name="check" size={13} />
                        {selectedIds.includes(selectedNode.id)
                          ? "Module selected for integration"
                          : "Select module for integration"}
                      </button>
                    )}
                    <button
                      type="button"
                      className="ose-action"
                      onClick={() => {
                        setAiQuestion(`Explain how ${selectedNode.name} works in this repository`);
                        aiInputRef.current?.focus();
                      }}
                    >
                      <Icon name="spark" size={13} />
                      Ask Mind about this
                    </button>
                  </div>

                  <dl className="ose-facts">
                    <div><dt>Type</dt><dd>{NODE_TYPE_LABEL[selectedNode.type]}</dd></div>
                    {selectedNode.type !== "repository" && (
                      <div><dt>Analysis</dt><dd>{EVIDENCE_LABEL[selectedNode.evidence]} · confidence {selectedNode.confidence}</dd></div>
                    )}
                    {(selectedNode.language ?? inspectorFileRecord?.language) && (
                      <div><dt>Language</dt><dd>{selectedNode.language ?? inspectorFileRecord?.language}</dd></div>
                    )}
                    {selectedNode.signature && (
                      <div><dt>Signature</dt><dd><code>{shortText(selectedNode.signature, 120)}</code></dd></div>
                    )}
                    {selectedNode.exported !== undefined && (
                      <div><dt>Exported</dt><dd>{selectedNode.exported ? "yes" : "no (internal)"}</dd></div>
                    )}
                    {inspectorFileRecord && (
                      <>
                        <div><dt>File size</dt><dd>{inspectorFileRecord.lines.toLocaleString()} lines · {Math.max(1, Math.round(inspectorFileRecord.bytes / 1024))} KB</dd></div>
                        <div><dt>Parsing</dt><dd>{inspectorFileRecord.analysisLevel === "symbol" ? "symbol-level static parse" : inspectorFileRecord.analysisLevel === "file" ? "file-level only (language parser not available)" : "not parsed"}</dd></div>
                      </>
                    )}
                    {selectedNode.meta &&
                      Object.entries(selectedNode.meta)
                        .slice(0, 6)
                        .map(([key, value]) => (
                          <div key={key}><dt>{key}</dt><dd>{shortText(String(value), 90)}</dd></div>
                        ))}
                    <div>
                      <dt>Provenance</dt>
                      <dd>
                        GitHub · {repo.fullName} @ <code>{analysis.commitSha.slice(0, 7)}</code>
                      </dd>
                    </div>
                  </dl>

                  {inspectorFileRecord && selectedNode.type === "file" && inspectorFileRecord.exported.length > 0 && (
                    <div className="ose-insp-section">
                      <span className="mono-label">EXPORTED SYMBOLS</span>
                      <div className="ose-pill-row">
                        {inspectorFileRecord.exported.map((name) => (
                          <span key={name} className="ose-pill ose-pill--sm"><code>{name}</code></span>
                        ))}
                      </div>
                    </div>
                  )}

                  {inspectorFileRecord?.limitation && (
                    <p className="ose-insp-note">{inspectorFileRecord.limitation}</p>
                  )}

                  {inspectorFiles.length > 0 && (
                    <div className="ose-insp-section">
                      <span className="mono-label">
                        {selectedNode.id === EXTERNAL_CLUSTER_ID ? "EXTERNAL PACKAGES" : "FILES IN MODULE"}
                      </span>
                      <ul className="ose-rel-list">
                        {inspectorFiles.slice(0, 12).map((node) => (
                          <li key={node.id}>
                            <button type="button" className="ose-rel-node" onClick={() => revealNode(node.id)}>
                              <strong>{shortText(node.name, 34)}</strong>
                              {node.path && <small>{shortText(node.path, 44)}</small>}
                            </button>
                          </li>
                        ))}
                      </ul>
                      {inspectorFiles.length > 12 && (
                        <small className="ose-more">+{inspectorFiles.length - 12} more in this module</small>
                      )}
                    </div>
                  )}

                  {inspectorSymbols.length > 0 && (
                    <div className="ose-insp-section">
                      <span className="mono-label">SYMBOLS IN FILE ({inspectorSymbols.length})</span>
                      <ul className="ose-rel-list">
                        {inspectorSymbols.slice(0, 12).map((node) => (
                          <li key={node.id}>
                            <button type="button" className="ose-rel-node" onClick={() => revealNode(node.id)}>
                              <strong>{shortText(node.name, 30)}</strong>
                              <small>
                                {NODE_TYPE_LABEL[node.type]}
                                {node.lineStart ? ` · line ${node.lineStart}` : ""}
                                {node.exported ? " · exported" : ""}
                              </small>
                            </button>
                          </li>
                        ))}
                      </ul>
                      {inspectorSymbols.length > 12 && (
                        <small className="ose-more">+{inspectorSymbols.length - 12} more (expand symbols in the graph to see them)</small>
                      )}
                    </div>
                  )}

                  {inspectorRelations.outgoing.length > 0 && (
                    <div className="ose-insp-section">
                      <span className="mono-label">OUTGOING DEPENDENCIES ({inspectorRelations.outgoing.length}{(structures.edgesOut.get(selectedNode.id)?.length ?? 0) > 9 ? "+" : ""})</span>
                      <ul className="ose-rel-list">
                        {inspectorRelations.outgoing.map((edge) => {
                          const target = nodeById.get(edge.target);
                          if (!target) return null;
                          return (
                            <li key={edge.id}>
                              <button type="button" className="ose-rel-node" onClick={() => revealNode(target.id)}>
                                <strong>{shortText(target.name, 34)}</strong>
                                <small>
                                  {EDGE_TYPE_LABEL[edge.type]} · {EVIDENCE_SHORT[edge.evidence]}
                                  {target.type === "external" ? " · package" : ""}
                                </small>
                              </button>
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  )}

                  {inspectorRelations.incoming.length > 0 && (
                    <div className="ose-insp-section">
                      <span className="mono-label">IMPORTED BY ({inspectorRelations.incoming.length}{(structures.edgesIn.get(selectedNode.id)?.length ?? 0) > 9 ? "+" : ""})</span>
                      <ul className="ose-rel-list">
                        {inspectorRelations.incoming.map((edge) => {
                          const from = nodeById.get(edge.source);
                          if (!from) return null;
                          return (
                            <li key={edge.id}>
                              <button type="button" className="ose-rel-node" onClick={() => revealNode(from.id)}>
                                <strong>{shortText(from.name, 34)}</strong>
                                <small>
                                  {EDGE_TYPE_LABEL[edge.type]} · {EVIDENCE_SHORT[edge.evidence]}
                                </small>
                              </button>
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  )}

                  {(selectedNode.type === "file" || selectedNode.filePath) && (selectedNode.filePath ?? selectedNode.path) && (
                    <SourcePreview
                      analysisId={analysis.id}
                      repositoryUrl={repo.url}
                      commitSha={analysis.commitSha}
                      filePath={(selectedNode.filePath ?? selectedNode.path) as string}
                      lineStart={selectedNode.lineStart}
                      lineEnd={selectedNode.lineEnd}
                    />
                  )}

                  {selectedNode.type === "file" && selectedNode.path && (
                    <a
                      className="ose-gh-link"
                      href={githubFileUrl(repo.url, analysis.commitSha, selectedNode.path)}
                      target="_blank"
                      rel="noreferrer"
                    >
                      <Icon name="external" size={12} />
                      Open {shortText(selectedNode.name, 24)} on GitHub at {analysis.commitSha.slice(0, 7)}
                    </a>
                  )}
                  {selectedNode.type === "cluster" && selectedNode.path && (
                    <a
                      className="ose-gh-link"
                      href={`${repo.url}/tree/${analysis.commitSha}/${selectedNode.path.split("/").map(encodeURIComponent).join("/")}`}
                      target="_blank"
                      rel="noreferrer"
                    >
                      <Icon name="external" size={12} />
                      Open module directory on GitHub at {analysis.commitSha.slice(0, 7)}
                    </a>
                  )}
                </section>
              )}
            </aside>
          )}
        </div>
      )}

      {/* ---------------- Proposal modal ---------------- */}
      {proposal && (
        <ProposalSheet
          proposal={proposal}
          approving={approving}
          applied={applied}
          applyError={applyError}
          onApprove={() => void approveProposal()}
          onClose={closeProposal}
          onDownloadPatch={downloadPatch}
          onOpenContextGraph={() => {
            setProposal(null);
            setApplied(null);
            onOpenView("graph");
          }}
        />
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Tiny loading mark                                                   */
/* ------------------------------------------------------------------ */

function PixelBoot() {
  return (
    <span className="ose-boot-mark" aria-hidden="true">
      <span />
      <span />
      <span />
      <span />
    </span>
  );
}
