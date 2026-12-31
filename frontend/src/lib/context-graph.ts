import { makeId } from "@/lib/seed";
import { importedNodeIndex } from "@/lib/opensource/apply";
import type {
  CanvasEdge,
  CanvasNode,
  NodeType,
  Project,
} from "@/lib/types";
import type { WorkspaceType } from "@/lib/workspaces";

/* ------------------------------------------------------------------ */
/* MIND — PROJECT CONTEXT GRAPH                                        */
/* Source-of-truth model for project context. Independent of the       */
/* rendering technology: builders return plain data, the 3D view maps  */
/* it into Three.js objects.                                           */
/* ------------------------------------------------------------------ */

export type GraphNodeType =
  | "project"
  | "cluster"
  | "service"
  | "frontend"
  | "database"
  | "table"
  | "api"
  | "endpoint"
  | "auth"
  | "security"
  | "infrastructure"
  | "ai"
  | "integration"
  | "documentation"
  | "decision"
  | "requirement"
  | "test"
  | "module"
  | "monitoring"
  | "custom";

export type GraphCategory =
  | "architecture"
  | "frontend"
  | "backend"
  | "database"
  | "apis"
  | "security"
  | "infrastructure"
  | "ai"
  | "documentation"
  | "integrations"
  | "testing"
  | "monitoring"
  | "requirements"
  | "decisions";

export type ContextStatus =
  | "confirmed"
  | "proposed"
  | "discovered"
  | "deprecated";

export type ContextProvenance =
  | "user"
  | "ai-proposal"
  | "database-schema"
  | "api-spec"
  | "documentation"
  | "external-research"
  | "codebase"
  |   "mcp-agent"
  | "open-source"
  | "design-import"
  | "template"
  | "planning";

export type ContextRelationship =
  | "depends-on"
  | "calls"
  | "reads-from"
  | "writes-to"
  | "implements"
  | "documents"
  | "extends"
  | "authenticates-through"
  | "uses"
  | "connects-to"
  | "tested-by"
  | "contains"
  | "relates-to"
  | "requires"
  | "decides";

export type ContextNode = {
  id: string;
  projectId: string;
  name: string;
  type: GraphNodeType;
  category: GraphCategory;
  description: string;
  status: ContextStatus;
  parentId: string | null;
  metadata: Record<string, string>;
  source: string;
  provenance: ContextProvenance;
  createdAt: string;
  updatedAt: string;
  /* Proposal overlay only. Never part of stored project data. */
  proposedAction?: "add" | "remove";
};

export type ContextEdge = {
  id: string;
  projectId: string;
  sourceNodeId: string;
  targetNodeId: string;
  relationshipType: ContextRelationship;
  description: string;
  provenance: ContextProvenance;
  status: ContextStatus;
  proposedAction?: "add" | "remove";
};

export type ProjectContextGraph = {
  projectId: string;
  projectName: string;
  generatedAt: string;
  nodes: ContextNode[];
  edges: ContextEdge[];
  clusters: Array<{ id: string; name: string; category: GraphCategory }>;
  isEmpty: boolean;
};

export type GraphEngineInfo = {
  mode: "local" | "model";
  label: string;
  note: string;
  model?: string;
};

export type GraphChangeProposal = {
  id: string;
  title: string;
  summary: string;
  impact: string;
  addNodes: ContextNode[];
  addEdges: ContextEdge[];
  modifyNodes: Array<{ nodeId: string; change: string }>;
  removeNodes: string[];
  removeEdges: string[];
  engine: GraphEngineInfo;
  createdAt: string;
};

/* ------------------------------------------------------------------ */
/* Labels and metadata                                                 */
/* ------------------------------------------------------------------ */

export const GRAPH_CATEGORIES: GraphCategory[] = [
  "architecture",
  "frontend",
  "backend",
  "database",
  "apis",
  "security",
  "infrastructure",
  "ai",
  "integrations",
  "testing",
  "monitoring",
  "documentation",
  "requirements",
  "decisions",
];

export const CATEGORY_META: Record<
  GraphCategory,
  { label: string; short: string; color: string }
> = {
  architecture: { label: "Architecture", short: "Architecture", color: "#e7e5df" },
  frontend: { label: "Frontend", short: "Frontend", color: "#dcdad4" },
  backend: { label: "Backend", short: "Backend", color: "#cfcdc7" },
  database: { label: "Database", short: "Database", color: "#b9b7b0" },
  apis: { label: "APIs", short: "APIs", color: "#d5d3cd" },
  security: { label: "Security", short: "Security", color: "#f0eee8" },
  infrastructure: {
    label: "Infrastructure",
    short: "Infrastructure",
    color: "#9a9993",
  },
  ai: { label: "AI / ML", short: "AI / ML", color: "#f6f4ee" },
  documentation: { label: "Documentation", short: "Docs", color: "#8b8a84" },
  integrations: {
    label: "Integrations",
    short: "Integrations",
    color: "#aaa9a3",
  },
  testing: { label: "Testing", short: "Testing", color: "#a5a49e" },
  monitoring: { label: "Monitoring", short: "Monitoring", color: "#9a9993" },
  requirements: {
    label: "Requirements",
    short: "Requirements",
    color: "#c4c2bc",
  },
  decisions: { label: "Decisions", short: "Decisions", color: "#dedcd6" },
};

export const GRAPH_NODE_TYPE_LABELS: Record<GraphNodeType, string> = {
  project: "Project",
  cluster: "Workspace",
  service: "Service",
  frontend: "Frontend",
  database: "Database",
  table: "Database table",
  api: "API layer",
  endpoint: "API endpoint",
  auth: "Authentication",
  security: "Security control",
  infrastructure: "Infrastructure",
  ai: "AI / ML component",
  integration: "Integration",
  documentation: "Documentation",
  decision: "Decision",
  requirement: "Requirement",
  test: "Test",
  module: "Module",
  monitoring: "Monitoring",
  custom: "Component",
};

export const STATUS_LABELS: Record<ContextStatus, string> = {
  confirmed: "Confirmed",
  proposed: "Proposed",
  discovered: "Discovered",
  deprecated: "Deprecated",
};

export const PROVENANCE_LABELS: Record<ContextProvenance, string> = {
  user: "User-authored architecture",
  "ai-proposal": "Mind planning (AI-assisted, approved)",
  "database-schema": "Database schema",
  "api-spec": "API specification",
  documentation: "Documentation",
  "external-research": "External research",
  codebase: "Codebase discovery",
  "mcp-agent": "MCP-connected coding agent",
  "open-source": "Imported open-source component",
  "design-import": "Imported design element",
  template: "Project template",
  planning: "Mind planning",
};

export const RELATIONSHIP_LABELS: Record<ContextRelationship, string> = {
  "depends-on": "depends on",
  calls: "calls",
  "reads-from": "reads from",
  "writes-to": "writes to",
  implements: "implements",
  documents: "documents",
  extends: "extends",
  "authenticates-through": "authenticates through",
  uses: "uses",
  "connects-to": "connects to",
  "tested-by": "tested by",
  contains: "contains",
  "relates-to": "relates to",
  requires: "requires",
  decides: "decides",
};

const WORKSPACE_CATEGORY: Record<WorkspaceType, GraphCategory> = {
  architecture: "architecture",
  database: "database",
  apis: "apis",
  auth: "security",
  security: "security",
  infrastructure: "infrastructure",
  documentation: "documentation",
  ai: "ai",
  frontend: "frontend",
  testing: "testing",
  integrations: "integrations",
  monitoring: "monitoring",
  custom: "architecture",
};

const CANVAS_NODE_CATEGORY: Record<NodeType, GraphCategory> = {
  frontend: "frontend",
  backend: "backend",
  database: "database",
  auth: "security",
  api: "apis",
  infra: "infrastructure",
  external: "integrations",
  ai: "ai",
};

const CANVAS_NODE_GRAPH_TYPE: Record<NodeType, GraphNodeType> = {
  frontend: "frontend",
  backend: "service",
  database: "database",
  auth: "auth",
  api: "api",
  infra: "infrastructure",
  external: "integration",
  ai: "ai",
};

const CANVAS_NODE_LABEL: Record<NodeType, string> = {
  frontend: "Frontend",
  backend: "Backend service",
  database: "Database",
  auth: "Authentication",
  api: "API",
  infra: "Infrastructure",
  external: "External service",
  ai: "AI / ML",
};

const STOPWORDS = new Set([
  "the", "and", "for", "with", "that", "this", "from", "into", "your", "their",
  "have", "will", "must", "should", "each", "when", "what", "where", "which",
  "users", "user", "using", "used", "uses", "can", "are", "not", "all", "any",
  "one", "two", "how", "who", "why", "its", "our", "you", "they", "them",
  "system", "project", "workspace", "component", "components", "service",
  "services", "data", "application", "app", "product", "platform",
]);

export function slugifyGraph(value: string, fallback = "item"): string {
  const slug = value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  return slug || fallback;
}

function safeStr(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function shortText(value: string, max: number): string {
  const clean = safeStr(value).replace(/\s+/g, " ");
  if (clean.length <= max) return clean;
  return `${clean.slice(0, Math.max(0, max - 1)).trimEnd()}…`;
}

function significantWords(text: string): string[] {
  return Array.from(
    new Set(
      text
        .toLowerCase()
        .replace(/[^a-z0-9\s-]/g, " ")
        .split(/[\s-]+/)
        .filter((word) => word.length >= 5 && !STOPWORDS.has(word)),
    ),
  );
}

function workspaceCategory(type: WorkspaceType): GraphCategory {
  return WORKSPACE_CATEGORY[type] ?? "architecture";
}

function componentTypeFor(
  category: GraphCategory,
  name: string,
): GraphNodeType {
  switch (category) {
    case "architecture":
    case "backend":
      return "service";
    case "frontend":
      return "frontend";
    case "database":
      return "database";
    case "apis":
      return "api";
    case "security":
      return /\b(auth|login|sign|session|identity|sso|oauth|access|permission|role|gateway)\b/i.test(
        name,
      )
        ? "auth"
        : "security";
    case "infrastructure":
      return "infrastructure";
    case "ai":
      return "ai";
    case "documentation":
      return "documentation";
    case "testing":
      return "test";
    case "integrations":
      return "integration";
    case "monitoring":
      return "monitoring";
    case "requirements":
      return "requirement";
    case "decisions":
      return "decision";
    default:
      return "module";
  }
}

function serviceTypeFor(
  category: GraphCategory,
  name: string,
): GraphNodeType {
  if (category === "architecture" || category === "backend") return "service";
  return componentTypeFor(category, name);
}

function inferRelationship(label?: string): ContextRelationship {
  const text = (label ?? "").toLowerCase();
  if (/auth/.test(text)) return "authenticates-through";
  if (/read|query|fetch/.test(text)) return "reads-from";
  if (/write|store|persist/.test(text)) return "writes-to";
  if (/call|request|invoke/.test(text)) return "calls";
  if (/test/.test(text)) return "tested-by";
  if (/doc/.test(text)) return "documents";
  if (/extend|inherit/.test(text)) return "extends";
  if (/implement/.test(text)) return "implements";
  if (/use/.test(text)) return "uses";
  if (/depend|rely/.test(text)) return "depends-on";
  if (/connect/.test(text)) return "connects-to";
  return "depends-on";
}

function canvasTypeForGraphNode(
  type: GraphNodeType,
  category: GraphCategory,
): NodeType | null {
  if (type === "cluster" || type === "project" || type === "requirement" || type === "decision" || type === "documentation" || type === "table" || type === "endpoint") {
    return null;
  }
  if (type === "auth") return "auth";
  if (type === "integration") return "external";
  if (type === "database") return "database";
  if (type === "frontend") return "frontend";
  if (type === "api") return "api";
  if (type === "infrastructure" || type === "monitoring") return "infra";
  if (type === "ai") return "ai";
  if (type === "security") return "auth";
  if (category === "integrations") return "external";
  if (category === "database") return "database";
  if (category === "frontend") return "frontend";
  if (category === "security") return "auth";
  if (category === "infrastructure" || category === "monitoring") return "infra";
  if (category === "ai") return "ai";
  if (category === "apis") return "api";
  if (type === "service" || type === "module" || type === "test") return "backend";
  return null;
}

/* ------------------------------------------------------------------ */
/* Builder                                                             */
/* ------------------------------------------------------------------ */

export function buildProjectContextGraph(
  project: Project,
  proposal?: GraphChangeProposal | null,
): ProjectContextGraph {
  const pid = project.id;
  const now = project.updatedAt || new Date().toISOString();
  const createdAt = project.createdAt || now;
  const isAi = project.planning?.source === "ai";
  const nodes: ContextNode[] = [];
  const nodeMap = new Map<string, ContextNode>();
  const edges: ContextEdge[] = [];
  const edgeKeys = new Set<string>();
  const nameKeys = new Map<string, string>();

  const addNode = (
    input: Omit<ContextNode, "projectId" | "createdAt" | "updatedAt"> & {
      createdAt?: string;
      updatedAt?: string;
    },
  ): ContextNode => {
    const existing = nodeMap.get(input.id);
    if (existing) return existing;
    const node: ContextNode = {
      projectId: pid,
      createdAt: input.createdAt ?? createdAt,
      updatedAt: input.updatedAt ?? now,
      ...input,
    };
    nodes.push(node);
    nodeMap.set(node.id, node);
    const key = safeStr(node.name).toLowerCase();
    if (key && !nameKeys.has(key)) nameKeys.set(key, node.id);
    return node;
  };

  const addEdge = (
    sourceNodeId: string,
    targetNodeId: string,
    relationshipType: ContextRelationship,
    description: string,
    provenance: ContextProvenance,
    status: ContextStatus,
  ): ContextEdge | null => {
    if (sourceNodeId === targetNodeId) return null;
    if (!nodeMap.has(sourceNodeId) || !nodeMap.has(targetNodeId)) return null;
    const id = `edge:${sourceNodeId}->${targetNodeId}:${relationshipType}`;
    if (edgeKeys.has(id)) return null;
    edgeKeys.add(id);
    const edge: ContextEdge = {
      id,
      projectId: pid,
      sourceNodeId,
      targetNodeId,
      relationshipType,
      description,
      provenance,
      status,
    };
    edges.push(edge);
    return edge;
  };

  const projectNode = addNode({
    id: `project:${pid}`,
    name: project.name,
    type: "project",
    category: "architecture",
    description:
      project.description || "The root of this project's context graph.",
    status: "confirmed",
    parentId: null,
    metadata: {
      Status: project.status,
      ...(project.category ? { Category: project.category } : {}),
    },
    source: isAi ? "Mind planning proposal (approved)" : "Project record",
    provenance: isAi ? "ai-proposal" : "user",
  });

  const clusters: ContextNode[] = [];
  const clusterByCategory = new Map<GraphCategory, ContextNode>();
  const clusterByWorkspaceId = new Map<string, ContextNode>();

  const addCluster = (input: {
    id: string;
    name: string;
    category: GraphCategory;
    description: string;
    provenance: ContextProvenance;
    status: ContextStatus;
    metadata?: Record<string, string>;
    source?: string;
  }): ContextNode => {
    const existing = clusters.find((entry) => entry.id === input.id);
    if (existing) return existing;
    const cluster = addNode({
      id: input.id,
      name: input.name,
      type: "cluster",
      category: input.category,
      description: input.description,
      status: input.status,
      parentId: projectNode.id,
      metadata: {
        Kind: CATEGORY_META[input.category].label,
        ...(input.metadata ?? {}),
      },
      source:
        input.source ??
        (input.provenance === "ai-proposal"
          ? "Mind planning proposal (approved)"
          : input.provenance === "documentation"
            ? "Project documentation"
            : "Project workspace"),
      provenance: input.provenance,
    });
    clusters.push(cluster);
    if (!clusterByCategory.has(input.category)) {
      clusterByCategory.set(input.category, cluster);
    }
    addEdge(
      projectNode.id,
      cluster.id,
      "contains",
      `Project context: ${cluster.name}`,
      cluster.provenance,
      cluster.status,
    );
    return cluster;
  };

  const attachToCluster = (cluster: ContextNode | null, node: ContextNode) => {
    if (cluster) {
      addEdge(
        cluster.id,
        node.id,
        "contains",
        `Part of ${cluster.name}`,
        node.provenance,
        node.status,
      );
    }
  };

  const findCluster = (category: GraphCategory): ContextNode | null =>
    clusterByCategory.get(category) ??
    (category === "backend" ? clusterByCategory.get("architecture") ?? null : null);

  const workspaces = project.workspaces ?? [];

  /* ---------- Workspace clusters (schema-driven projects) ---------- */

  if (workspaces.length > 0) {
    for (const workspace of workspaces) {
      const category = workspaceCategory(workspace.type);
      const cluster = addCluster({
        id: `cluster:${workspace.id}`,
        name: workspace.name,
        category,
        description:
          workspace.description || `${workspace.name} workspace.`,
        provenance: isAi ? "ai-proposal" : "user",
        status: "confirmed",
        metadata: { Workspace: workspace.type },
      });
      clusterByWorkspaceId.set(workspace.id, cluster);

      const addWorkspaceNode = (
        name: string,
        role: string,
        description: string,
        type: GraphNodeType,
        metadata: Record<string, string> = {},
      ) => {
        const clean = safeStr(name);
        if (!clean) return;
        const key = clean.toLowerCase();
        if (nameKeys.has(key)) return;
        const node = addNode({
          id: `node:${workspace.id}:${role.toLowerCase().replace(/\s+/g, "-")}:${slugifyGraph(clean)}`,
          name: clean,
          type,
          category,
          description,
          status: "confirmed",
          parentId: cluster.id,
          metadata: { Workspace: workspace.name, Role: role, ...metadata },
          source: isAi ? "Mind planning proposal (approved)" : "Project workspace",
          provenance: isAi ? "ai-proposal" : "user",
        });
        attachToCluster(cluster, node);
      };

      for (const component of (workspace.requiredComponents ?? []).slice(0, 6)) {
        addWorkspaceNode(
          component,
          "Required component",
          `${component} is a required component of the ${workspace.name} workspace.`,
          componentTypeFor(category, component),
        );
      }

      for (const service of (workspace.initialData?.services ?? []).slice(0, 5)) {
        const description = service.purpose
          ? `${service.purpose}${service.technology ? ` Built with ${service.technology}.` : ""}`
          : `${service.name} is a service in the ${workspace.name} workspace.`;
        addWorkspaceNode(
          service.name,
          "Service",
          description,
          serviceTypeFor(category, service.name),
          service.technology ? { Technology: service.technology } : {},
        );
      }

      for (const fact of (workspace.initialData?.facts ?? []).slice(0, 3)) {
        if (!safeStr(fact?.key) || !safeStr(fact?.value)) continue;
        addWorkspaceNode(
          fact.key,
          "Fact",
          fact.value,
          componentTypeFor(category, fact.key),
          { Detail: fact.value },
        );
      }
    }
  }

  /* ---------- Legacy projects: clusters from the six original views ---------- */

  const canvasNodes = project.items.filter(
    (item): item is CanvasNode => item.kind === "node",
  );
  const docs = (project.plan?.docs ?? []).filter(
    (doc) => safeStr(doc?.body).length > 0,
  );
  const legacy = workspaces.length === 0;

  if (legacy) {
    if (canvasNodes.length > 0) {
      addCluster({
        id: "cluster:legacy-architecture",
        name: "Architecture",
        category: "architecture",
        description: "Services, components, and connections on the canvas.",
        provenance: "user",
        status: "confirmed",
      });
    }
    if (
      (project.plan?.tables?.length ?? 0) > 0 ||
      (project.schema?.tables?.length ?? 0) > 0
    ) {
      addCluster({
        id: "cluster:legacy-database",
        name: "Database",
        category: "database",
        description: "Tables and relationships in the project schema.",
        provenance: "database-schema",
        status: "discovered",
        source: "Database schema",
      });
    }
    if ((project.plan?.endpoints?.length ?? 0) > 0) {
      addCluster({
        id: "cluster:legacy-apis",
        name: "APIs",
        category: "apis",
        description: "Endpoints exposed by the project.",
        provenance: "api-spec",
        status: "discovered",
        source: "API specification",
      });
    }
    if ((project.plan?.security?.length ?? 0) > 0) {
      addCluster({
        id: "cluster:legacy-security",
        name: "Security",
        category: "security",
        description: "Security controls and requirements.",
        provenance: "template",
        status: "discovered",
        source: "Project template",
      });
    }
    if ((project.plan?.infrastructure?.length ?? 0) > 0) {
      addCluster({
        id: "cluster:legacy-infrastructure",
        name: "Infrastructure",
        category: "infrastructure",
        description: "Hosting, delivery, and runtime facts.",
        provenance: "template",
        status: "discovered",
        source: "Project template",
      });
    }
    if (docs.length > 0) {
      addCluster({
        id: "cluster:legacy-documentation",
        name: "Documentation",
        category: "documentation",
        description: "Written context for the project.",
        provenance: "documentation",
        status: "confirmed",
      });
    }
  }

  /* ---------- Architecture canvas nodes ---------- */

  const canvasGraphNodeId = new Map<string, string>();
  const importedByItem = importedNodeIndex(project);
  const designImportedIds = new Set<string>();
  for (const entry of project.designImports ?? []) {
    for (const id of entry.createdNodeIds) designImportedIds.add(id.replace(/^node:/, ""));
  }
  for (const item of canvasNodes) {
    /* Imported open-source and design nodes get their own clusters and provenance below. */
    if (importedByItem.has(`node:${item.id}`) || designImportedIds.has(item.id)) continue;
    const category = CANVAS_NODE_CATEGORY[item.type] ?? "architecture";
    const cluster =
      findCluster(category) ??
      clusterByCategory.get("architecture") ??
      clusters[0] ??
      null;
    const metadata: Record<string, string> = {
      "Canvas type": CANVAS_NODE_LABEL[item.type] ?? item.type,
    };
    for (const property of (item.properties ?? []).slice(0, 4)) {
      if (property.key && property.value) {
        metadata[property.key] = shortText(property.value, 80);
      }
    }
    const node = addNode({
      id: `node:${item.id}`,
      name: item.name,
      type: CANVAS_NODE_GRAPH_TYPE[item.type] ?? "service",
      category,
      description: item.description || "No description on the canvas yet.",
      status: "confirmed",
      parentId: cluster?.id ?? null,
      metadata,
      source: isAi ? "Mind planning proposal (approved)" : "Architecture canvas",
      provenance: isAi ? "ai-proposal" : "user",
    });
    canvasGraphNodeId.set(item.id, node.id);
    attachToCluster(cluster, node);
  }

  /* ---------- Imported open-source components ---------- */

  const existingProjectNodes = nodes.filter(
    (node) =>
      node.provenance !== "open-source" &&
      node.type !== "cluster" &&
      node.type !== "project",
  );
  for (const integration of project.openSourceIntegrations ?? []) {
    const clusterId = `cluster:imported:${integration.id}`;
    const repoLabel = integration.repository.fullName;
    const shortSha = integration.repository.commitSha.slice(0, 7);
    let cluster = clusters.find((entry) => entry.id === clusterId);
    if (!cluster) {
      cluster = addNode({
        id: clusterId,
        name: `Imported · ${repoLabel}`,
        type: "cluster",
        category: "integrations",
        description: `Open-source components imported from ${repoLabel} at commit ${shortSha}.`,
        status: "confirmed",
        parentId: projectNode.id,
        metadata: {
          Kind: "Open-source imports",
          Repository: repoLabel,
          Commit: integration.repository.commitSha.slice(0, 12),
          Branch: integration.repository.branch,
          License: integration.license.spdx ?? integration.license.name,
          "Imported on": integration.appliedAt.slice(0, 10),
        },
        source: `Open-source import: ${integration.repository.url}`,
        provenance: "open-source",
      });
      clusters.push(cluster);
      if (!clusterByCategory.has("integrations")) {
        clusterByCategory.set("integrations", cluster);
      }
      addEdge(
        projectNode.id,
        cluster.id,
        "contains",
        `Project context: ${cluster.name}`,
        "open-source",
        "confirmed",
      );
    }
    const createdIds = new Set(
      integration.createdNodeIds.map((id) => id.replace(/^node:/, "")),
    );
    const importedNodes = new Map<string, ContextNode>();
    for (const item of canvasNodes) {
      if (!createdIds.has(item.id)) continue;
      const properties: Record<string, string> = {};
      for (const property of (item.properties ?? []).slice(0, 8)) {
        if (property.key && property.value) {
          properties[property.key] = shortText(property.value, 90);
        }
      }
      const originalPath = properties["Source path"];
      const importedPath = properties["Imported file"];
      const node = addNode({
        id: `node:${item.id}`,
        name: item.name,
        type: CANVAS_NODE_GRAPH_TYPE[item.type] ?? "module",
        category: "integrations",
        description: shortText(
          `Imported open-source component from ${repoLabel} at commit ${shortSha}${originalPath ? ` (source: ${originalPath})` : ""}. ${item.description}`,
          420,
        ),
        status: "confirmed",
        parentId: cluster.id,
        metadata: {
          Provenance: "Imported open-source component",
          Repository: repoLabel,
          "Source repository": integration.repository.url,
          Commit: integration.repository.commitSha.slice(0, 12),
          ...(originalPath ? { "Original source path": originalPath } : {}),
          ...(importedPath ? { "Imported file path": importedPath } : {}),
          License: integration.license.spdx ?? integration.license.name,
          "Integration date": integration.appliedAt.slice(0, 10),
          ...(integration.adaptations.length
            ? { Adaptations: shortText(integration.adaptations[0], 110) }
            : {}),
        },
        source: `Open-source import: ${integration.repository.url}`,
        provenance: "open-source",
      });
      importedNodes.set(`node:${item.id}`, node);
      canvasGraphNodeId.set(item.id, node.id);
    }
    for (const node of importedNodes.values()) {
      addEdge(
        cluster.id,
        node.id,
        "contains",
        `Imported from ${repoLabel}`,
        "open-source",
        "confirmed",
      );
    }
    /* Relationships created between imported components by the integration. */
    const createdEdgeIds = new Set(integration.createdEdgeIds);
    for (const edge of project.edges) {
      if (!createdEdgeIds.has(edge.id)) continue;
      const from = canvasGraphNodeId.get(edge.from);
      const to = canvasGraphNodeId.get(edge.to);
      if (!from || !to) continue;
      const inferred = edge.label === "calls (inferred)";
      addEdge(
        from,
        to,
        inferred ? "calls" : "depends-on",
        `Imported relationship: ${edge.label ?? "relates to"}`,
        "open-source",
        inferred ? "discovered" : "confirmed",
      );
    }
    /* Link imported components to similar existing project areas, marked discovered. */
    for (const node of importedNodes.values()) {
      const words = node.name
        .toLowerCase()
        .split(/[^a-z0-9]+/)
        .filter((word) => word.length >= 4);
      if (words.length === 0) continue;
      const match = existingProjectNodes.find((candidate) => {
        const name = candidate.name.toLowerCase();
        return words.some((word) => name.includes(word));
      });
      if (match) {
        addEdge(
          node.id,
          match.id,
          "relates-to",
          "Name match with an existing project component (not confirmed)",
          "open-source",
          "discovered",
        );
      }
    }
  }

  /* ---------- Imported designs (Design Importer) ---------- */

  const existingNodesForDesign = nodes.filter(
    (node) =>
      node.provenance !== "design-import" &&
      node.provenance !== "open-source" &&
      node.type !== "cluster" &&
      node.type !== "project",
  );
  for (const integration of project.designImports ?? []) {
    const clusterId = `cluster:design:${integration.id}`;
    const designLabel = integration.designName;
    let cluster = clusters.find((entry) => entry.id === clusterId);
    if (!cluster) {
      cluster = addNode({
        id: clusterId,
        name: `Design system · ${designLabel}`,
        type: "cluster",
        category: "integrations",
        description: `Imported design "${designLabel}" from ${integration.source.label} (${integration.source.kind}). Implemented on ${integration.appliedAt.slice(0, 10)} with ${integration.files.length} stored file${integration.files.length === 1 ? "" : "s"}.`,
        status: "confirmed",
        parentId: projectNode.id,
        metadata: {
          Kind: "Design systems",
          Design: designLabel,
          Source: integration.source.label,
          ...(integration.source.url ? { "Source URL": integration.source.url } : {}),
          ...(integration.source.owner && integration.source.repo ? { Repository: `${integration.source.owner}/${integration.source.repo}` } : {}),
          ...(integration.source.commitSha ? { Commit: integration.source.commitSha.slice(0, 12) } : {}),
          License: integration.license.spdx ?? integration.license.name,
          Status: "Implemented",
          "Imported on": integration.appliedAt.slice(0, 10),
        },
        source: `Design import: ${integration.source.url ?? integration.source.label}`,
        provenance: "design-import",
      });
      clusters.push(cluster);
      addEdge(projectNode.id, cluster.id, "contains", `Project context: ${cluster.name}`, "design-import", "confirmed");
    }
    /* Design token, route and dependency entities derived from the stored integration. */
    const tokenNodes: ContextNode[] = [];
    for (const token of integration.tokenVars.slice(0, 14)) {
      const slug = slugifyGraph(token.name);
      const tokenNode = addNode({
        id: `dsn-token:${integration.id}:${slug}`,
        name: token.name,
        type: "custom",
        category: "integrations",
        description: `Design token from "${designLabel}": ${token.name} = ${token.value}. Stored in the design token stylesheet. It is applied only within the imported design scope.`,
        status: "confirmed",
        parentId: cluster.id,
        metadata: {
          Kind: "Design token",
          Value: shortText(token.value, 60),
          Design: designLabel,
          "Imported file": integration.files.find((file) => file.targetPath.endsWith("tokens.css"))?.targetPath ?? "design token stylesheet",
          Provenance: "Imported design token",
        },
        source: `DesignSpec tokens from ${integration.source.label}`,
        provenance: "design-import",
      });
      tokenNodes.push(tokenNode);
      addEdge(cluster.id, tokenNode.id, "contains", `Design system governs ${token.name}`, "design-import", "confirmed");
    }
    for (const pkg of integration.requirements.packages.slice(0, 8)) {
      const depNode = addNode({
        id: `dsn-dep:${integration.id}:${slugifyGraph(pkg.name)}`,
        name: pkg.name,
        type: "integration",
        category: "integrations",
        description: `External package required by imported design "${designLabel}"${pkg.version ? ` (requested version ${pkg.version})` : ""}. Check that the project manifest includes it.`,
        status: "discovered",
        parentId: cluster.id,
        metadata: { Kind: "Dependency", Package: pkg.name, ...(pkg.version ? { Version: pkg.version } : {}), Design: designLabel, Provenance: "Imported design requirement" },
        source: `DesignSpec requirements from ${integration.source.label}`,
        provenance: "design-import",
      });
      addEdge(cluster.id, depNode.id, "requires", `Imported design requires ${pkg.name}`, "design-import", "confirmed");
    }
    const created = new Set(integration.createdNodeIds.map((id) => id.replace(/^node:/, "")));
    const nodeByCanvas = new Map<string, ContextNode>();
    for (const item of canvasNodes) {
      if (!created.has(item.id)) continue;
      const properties: Record<string, string> = {};
      for (const property of (item.properties ?? []).slice(0, 10)) {
        if (property.key && property.value) properties[property.key] = shortText(property.value, 90);
      }
      const pageNode = addNode({
        id: `node:${item.id}`,
        name: item.name,
        type: CANVAS_NODE_GRAPH_TYPE[item.type] ?? "custom",
        category: "integrations",
        description: shortText(`Design ${/route/i.test(item.properties.map((p) => p.key).join(" ")) && properties.Route ? "page" : "component"} from "${designLabel}" imported from ${integration.source.label}. ${item.description}`, 420),
        status: "confirmed",
        parentId: cluster.id,
        metadata: {
          Provenance: "Imported design element",
          Design: designLabel,
          Source: integration.source.label,
          ...(integration.source.url ? { "Source URL": integration.source.url } : {}),
          ...(properties.Route ? { Route: properties.Route } : {}),
          ...(properties["Source path"] ? { "Original source path": properties["Source path"] } : {}),
          License: integration.license.spdx ?? integration.license.name,
          "Integration date": integration.appliedAt.slice(0, 10),
          Status: "Implemented",
          ...(integration.adaptations.length ? { Adaptations: shortText(integration.adaptations[0], 110) } : {}),
        },
        source: `Design import: ${integration.source.label}`,
        provenance: "design-import",
      });
      nodeByCanvas.set(item.id, pageNode);
      canvasGraphNodeId.set(item.id, pageNode.id);
    }
    for (const node of nodeByCanvas.values()) {
      addEdge(cluster.id, node.id, "contains", `Imported design element from ${designLabel}`, "design-import", "confirmed");
      /* Component uses design token when its stored file references the token variable. */
      const sourcePath = node.metadata["Original source path"];
      const file = sourcePath ? integration.files.find((entry) => entry.targetPath.endsWith(sourcePath) || entry.sourcePath === sourcePath) : undefined;
      if (file) {
        for (const tokenNode of tokenNodes) {
          if (file.content.includes(tokenNode.name)) {
            addEdge(node.id, tokenNode.id, "uses", `${node.name} uses design token ${tokenNode.name}`, "design-import", "confirmed");
          }
        }
      }
    }
    /* Page contains component relationships from the integration. */
    for (const edgeId of integration.createdEdgeIds) {
      const edge = project.edges.find((entry) => entry.id === edgeId);
      if (!edge) continue;
      const from = canvasGraphNodeId.get(edge.from);
      const to = canvasGraphNodeId.get(edge.to);
      if (!from || !to) continue;
      addEdge(from, to, "contains", `Imported design structure: ${edge.label ?? "contains"}`, "design-import", "confirmed");
    }
    /* Name matches to existing project areas are marked discovered, not confirmed. */
    for (const node of nodeByCanvas.values()) {
      const words = node.name.toLowerCase().split(/[^a-z0-9]+/).filter((word) => word.length >= 4);
      if (words.length === 0) continue;
      const match = existingNodesForDesign.find((candidate) => words.some((word) => candidate.name.toLowerCase().includes(word)));
      if (match) {
        addEdge(node.id, match.id, "relates-to", "Name match with an existing project component (not confirmed)", "design-import", "discovered");
      }
    }
  }

  /* ---------- Database tables ---------- */

  const tableNodeBySlug = new Map<string, string>();
  const tableSeen = new Set<string>();
  const databaseCluster = clusterByCategory.get("database") ?? null;

  const addTableNode = (
    name: string,
    columns: string[],
    provenance: ContextProvenance,
    status: ContextStatus,
    source: string,
  ) => {
    const clean = safeStr(name);
    if (!clean) return;
    const slug = slugifyGraph(clean);
    if (tableSeen.has(slug)) return;
    tableSeen.add(slug);
    const cluster =
      databaseCluster ??
      clusterByCategory.get("architecture") ??
      clusters[0] ??
      null;
    const node = addNode({
      id: `table:${slug}`,
      name: clean,
      type: "table",
      category: "database",
      description: columns.length
        ? `${clean} stores records with ${columns.length} field${columns.length === 1 ? "" : "s"}: ${shortText(columns.slice(0, 6).join(", "), 110)}.`
        : `${clean} is a database table.`,
      status,
      parentId: cluster?.id ?? null,
      metadata: {
        Table: clean,
        Columns: String(columns.length),
        ...(columns.length ? { Fields: columns.slice(0, 10).join(", ") } : {}),
      },
      source,
      provenance,
    });
    tableNodeBySlug.set(slug, node.id);
    attachToCluster(cluster, node);
  };

  for (const table of project.plan?.tables ?? []) {
    addTableNode(
      table.name,
      table.columns ?? [],
      isAi ? "ai-proposal" : "database-schema",
      isAi ? "confirmed" : "discovered",
      isAi ? "Mind planning proposal (approved)" : "Database schema",
    );
  }
  for (const table of project.schema?.tables ?? []) {
    addTableNode(
      table.name,
      (table.columns ?? []).map((column) => column.name),
      "database-schema",
      isAi ? "confirmed" : "discovered",
      "Database schema",
    );
  }

  const schema = project.schema;
  if (schema) {
    const tableNameById = new Map(
      schema.tables.map((table) => [table.id, table.name]),
    );
    for (const relationship of schema.relationships ?? []) {
      const parentName = tableNameById.get(relationship.parentTableId);
      const childName = tableNameById.get(relationship.childTableId);
      if (!parentName || !childName) continue;
      const from = tableNodeBySlug.get(slugifyGraph(parentName));
      const to = tableNodeBySlug.get(slugifyGraph(childName));
      if (!from || !to) continue;
      addEdge(
        from,
        to,
        "relates-to",
        `${parentName} has a ${relationship.cardinality} relation to ${childName}`,
        "database-schema",
        isAi ? "confirmed" : "discovered",
      );
    }
  }

  /* ---------- API endpoints ---------- */

  for (const endpoint of project.plan?.endpoints ?? []) {
    const cluster =
      findCluster("apis") ?? clusterByCategory.get("architecture") ?? clusters[0] ?? null;
    const slug = slugifyGraph(`${endpoint.method}-${endpoint.path}`);
    const node = addNode({
      id: `endpoint:${slug}`,
      name: `${endpoint.method} ${endpoint.path}`,
      type: "endpoint",
      category: "apis",
      description:
        endpoint.summary || `${endpoint.method} ${endpoint.path} endpoint.`,
      status: isAi ? "confirmed" : "discovered",
      parentId: cluster?.id ?? null,
      metadata: {
        Method: endpoint.method,
        Path: endpoint.path,
      },
      source: isAi ? "Mind planning proposal (approved)" : "API specification",
      provenance: isAi ? "ai-proposal" : "api-spec",
    });
    attachToCluster(cluster, node);
  }

  /* ---------- Security and infrastructure facts ---------- */

  const addFactNodes = (
    facts: Array<{ label: string; value: string }> | undefined,
    kind: "security" | "infrastructure",
  ) => {
    for (const fact of (facts ?? []).slice(0, 6)) {
      const clean = fact.label.trim();
      if (!clean || !fact.value.trim()) continue;
      const key = clean.toLowerCase();
      if (nameKeys.has(key)) continue;
      const cluster =
        findCluster(kind) ?? clusterByCategory.get("architecture") ?? clusters[0] ?? null;
      const node = addNode({
        id: `fact:${kind}:${slugifyGraph(clean)}`,
        name: clean,
        type: kind,
        category: kind,
        description: fact.value,
        status: isAi ? "confirmed" : "discovered",
        parentId: cluster?.id ?? null,
        metadata: { Detail: fact.value, Kind: kind === "security" ? "Security" : "Infrastructure" },
        source: isAi ? "Mind planning proposal (approved)" : "Project template",
        provenance: isAi ? "ai-proposal" : "template",
      });
      attachToCluster(cluster, node);
    }
  };
  addFactNodes(project.plan?.security, "security");
  addFactNodes(project.plan?.infrastructure, "infrastructure");

  /* ---------- Documentation ---------- */

  let documentationCluster = findCluster("documentation");
  const docNodes: Array<{ node: ContextNode; body: string }> = [];
  if (docs.length > 0) {
    if (!documentationCluster) {
      documentationCluster = addCluster({
        id: "cluster:__documentation",
        name: "Documentation",
        category: "documentation",
        description: "Written context for the project.",
        provenance: "documentation",
        status: "confirmed",
      });
    }
    for (const doc of docs.slice(0, 10)) {
      const node = addNode({
        id: `doc:${doc.id}`,
        name: doc.title,
        type: "documentation",
        category: "documentation",
        description: shortText(doc.body, 160),
        status: "confirmed",
        parentId: documentationCluster.id,
        metadata: {
          Document: doc.title,
          Words: String(doc.body.trim().split(/\s+/).length),
        },
        source: "Project documentation",
        provenance: "documentation",
      });
      attachToCluster(documentationCluster, node);
      docNodes.push({ node, body: doc.body });
    }
  }

  /* ---------- Requirements (Mind planning understanding) ---------- */

  const requirementNodes: Array<{ node: ContextNode; text: string }> = [];
  const understanding = project.planning?.understanding;
  if (understanding) {
    const seen = new Set<string>();
    const entries: Array<{ text: string; kind: string }> = [];
    const push = (text: string, kind: string) => {
      const clean = text.trim();
      const key = clean.toLowerCase();
      if (!clean || seen.has(key)) return;
      seen.add(key);
      entries.push({ text: clean, kind });
    };
    for (const item of (understanding.coreFunctionality ?? []).slice(0, 3)) {
      push(item, "Core functionality");
    }
    for (const item of (understanding.functional ?? []).slice(0, 4)) {
      push(item, "Functional requirement");
    }
    for (const item of (understanding.nonFunctional ?? []).slice(0, 3)) {
      push(item, "Non-functional requirement");
    }
    if (entries.length > 0) {
      const cluster = addCluster({
        id: "cluster:__requirements",
        name: "Requirements",
        category: "requirements",
        description:
          "Core, functional, and non-functional requirements captured during planning.",
        provenance: "ai-proposal",
        status: "confirmed",
        source: "Mind planning understanding",
      });
      entries.slice(0, 8).forEach((entry, index) => {
        const node = addNode({
          id: `req:${index}`,
          name: shortText(entry.text, 66),
          type: "requirement",
          category: "requirements",
          description: entry.text,
          status: "confirmed",
          parentId: cluster.id,
          metadata: { Kind: entry.kind, Order: String(index + 1) },
          source: "Mind planning understanding",
          provenance: "ai-proposal",
        });
        attachToCluster(cluster, node);
        requirementNodes.push({ node, text: entry.text });
      });
    }
  }

  /* ---------- Decisions ---------- */

  const decisionTexts: Array<{ text: string; modified?: boolean }> = [];
  for (const entry of (project.planning?.changeLog ?? []).slice(-5)) {
    if (entry.trim()) {
      decisionTexts.push({
        text: entry.trim(),
        modified: /^modified/i.test(entry.trim()),
      });
    }
  }
  for (const doc of project.plan?.docs ?? []) {
    if (!/decision|trade-?off/i.test(doc.title)) continue;
    const lines = doc.body
      .split(/\n+/)
      .map((line) => line.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, "").trim())
      .filter((line) => line.length > 10);
    for (const line of lines.slice(0, 4)) {
      decisionTexts.push({ text: line });
    }
  }
  const seenDecisions = new Set<string>();
  const uniqueDecisions = decisionTexts
    .filter((entry) => {
      const key = entry.text.toLowerCase();
      if (seenDecisions.has(key)) return false;
      seenDecisions.add(key);
      return true;
    })
    .slice(0, 6);

  if (uniqueDecisions.length > 0) {
    const cluster = addCluster({
      id: "cluster:__decisions",
      name: "Decisions",
      category: "decisions",
      description:
        "Engineering decisions and recorded architecture changes for this project.",
      provenance: isAi ? "ai-proposal" : "documentation",
      status: "confirmed",
      source: isAi ? "Mind planning change log" : "Project documentation",
    });
    uniqueDecisions.forEach((entry, index) => {
      const node = addNode({
        id: `decision:${index}`,
        name: shortText(entry.text, 68),
        type: "decision",
        category: "decisions",
        description: entry.text,
        status: "confirmed",
        parentId: cluster.id,
        metadata: {
          Kind: entry.modified ? "Architecture change" : "Engineering decision",
          Order: String(index + 1),
        },
        source: isAi ? "Mind planning change log" : "Project documentation",
        provenance: isAi ? "ai-proposal" : "documentation",
      });
      attachToCluster(cluster, node);
    });
  }

  /* ---------- Canvas edges ---------- */

  for (const edge of project.edges ?? []) {
    const from = canvasGraphNodeId.get(edge.from);
    const to = canvasGraphNodeId.get(edge.to);
    if (!from || !to) continue;
    const rel = inferRelationship(edge.label);
    const fromName = nodeMap.get(from)?.name ?? "Component";
    const toName = nodeMap.get(to)?.name ?? "Component";
    addEdge(
      from,
      to,
      rel,
      edge.label?.trim() ||
        `${fromName} ${RELATIONSHIP_LABELS[rel]} ${toName}`,
      isAi ? "ai-proposal" : "user",
      "confirmed",
    );
  }

  /* ---------- Cross-workspace dependencies ---------- */

  for (const dependency of project.planning?.dependencies ?? []) {
    const fromCluster = clusterByWorkspaceId.get(dependency.from);
    const toCluster = clusterByWorkspaceId.get(dependency.to);
    if (!fromCluster || !toCluster) continue;
    addEdge(
      fromCluster.id,
      toCluster.id,
      "depends-on",
      dependency.note?.trim() ||
        `${fromCluster.name} depends on ${toCluster.name}`,
      "ai-proposal",
      "confirmed",
    );
  }

  /* ---------- Meaningful keyword links: docs, requirements, decisions ---------- */

  const linkCandidates = nodes.filter(
    (node) =>
      !["project", "cluster", "documentation", "requirement", "decision", "table", "endpoint"].includes(
        node.type,
      ),
  );

  const bestMatches = (text: string, limit: number): ContextNode[] => {
    const lower = text.toLowerCase();
    const words = significantWords(text);
    const scored = linkCandidates
      .map((node) => {
        const nameLower = node.name.toLowerCase();
        let score = 0;
        if (nameLower.length >= 4 && lower.includes(nameLower)) score += 4;
        const nameWords = significantWords(node.name);
        for (const word of nameWords) {
          if (lower.includes(word)) score += 2;
        }
        for (const word of words) {
          if (nameLower.includes(word)) score += 1;
        }
        return { node, score };
      })
      .filter((entry) => entry.score >= 2)
      .sort((a, b) => b.score - a.score || a.node.name.localeCompare(b.node.name));
    return scored.slice(0, limit).map((entry) => entry.node);
  };

  for (const doc of docNodes) {
    const matches = bestMatches(`${doc.node.name} ${doc.body}`, 3);
    for (const target of matches) {
      addEdge(
        doc.node.id,
        target.id,
        "documents",
        `${doc.node.name} references ${target.name}`,
        "documentation",
        "confirmed",
      );
    }
  }

  for (const requirement of requirementNodes) {
    const matches = bestMatches(requirement.text, 2);
    for (const target of matches) {
      addEdge(
        requirement.node.id,
        target.id,
        "relates-to",
        `Requirement relates to ${target.name}`,
        "ai-proposal",
        "confirmed",
      );
    }
  }

  const decisionNodes = nodes.filter((node) => node.type === "decision");
  for (const decision of decisionNodes) {
    const matches = bestMatches(decision.description, 2);
    for (const target of matches) {
      addEdge(
        decision.id,
        target.id,
        "decides",
        `Decision affects ${target.name}`,
        decision.provenance,
        "confirmed",
      );
    }
  }

  /* ---------- Assemble and merge a pending proposal ---------- */

  const base: ProjectContextGraph = {
    projectId: pid,
    projectName: project.name,
    generatedAt: now,
    nodes,
    edges,
    clusters: clusters.map((cluster) => ({
      id: cluster.id,
      name: cluster.name,
      category: cluster.category,
    })),
    isEmpty: clusters.length === 0 && nodes.length <= 1,
  };

  if (!proposal) return base;
  return mergeGraphProposal(base, proposal);
}

/* ------------------------------------------------------------------ */
/* Proposal overlay                                                    */
/* ------------------------------------------------------------------ */

function cloneNode(node: ContextNode): ContextNode {
  return { ...node, metadata: { ...node.metadata } };
}

function mergeGraphProposal(
  graph: ProjectContextGraph,
  proposal: GraphChangeProposal,
): ProjectContextGraph {
  const nodes = graph.nodes.map(cloneNode);
  const nodeMap = new Map(nodes.map((node) => [node.id, node]));
  const edges = graph.edges.map((edge) => ({ ...edge }));
  const edgeKeys = new Set(edges.map((edge) => edge.id));
  const projectId = `project:${graph.projectId}`;

  const pushEdge = (edge: ContextEdge) => {
    if (edgeKeys.has(edge.id)) return;
    if (!nodeMap.has(edge.sourceNodeId) || !nodeMap.has(edge.targetNodeId)) return;
    edgeKeys.add(edge.id);
    edges.push(edge);
  };

  for (const add of proposal.addNodes) {
    if (nodeMap.has(add.id)) continue;
    const node: ContextNode = {
      ...cloneNode(add),
      status: "proposed",
      proposedAction: "add",
      parentId: add.parentId && nodeMap.has(add.parentId) ? add.parentId : projectId,
    };
    nodes.push(node);
    nodeMap.set(node.id, node);
    if (node.parentId === projectId) {
      pushEdge({
        id: `proposed:member:${projectId}->${node.id}`,
        projectId: graph.projectId,
        sourceNodeId: projectId,
        targetNodeId: node.id,
        relationshipType: "contains",
        description: `Proposed component: ${node.name}`,
        provenance: "ai-proposal",
        status: "proposed",
        proposedAction: "add",
      });
    } else if (node.parentId) {
      pushEdge({
        id: `proposed:member:${node.parentId}->${node.id}`,
        projectId: graph.projectId,
        sourceNodeId: node.parentId,
        targetNodeId: node.id,
        relationshipType: "contains",
        description: `Part of ${nodeMap.get(node.parentId)?.name ?? "workspace"}`,
        provenance: "ai-proposal",
        status: "proposed",
        proposedAction: "add",
      });
    }
  }

  for (const add of proposal.addEdges) {
    if (edgeKeys.has(add.id)) continue;
    pushEdge({
      ...add,
      status: "proposed",
      proposedAction: "add",
    });
  }

  const removeNodeIds = new Set(proposal.removeNodes);
  for (const node of nodes) {
    if (removeNodeIds.has(node.id)) {
      node.proposedAction = "remove";
    }
  }
  for (const edge of edges) {
    if (
      proposal.removeEdges.includes(edge.id) ||
      removeNodeIds.has(edge.sourceNodeId) ||
      removeNodeIds.has(edge.targetNodeId)
    ) {
      edge.proposedAction = "remove";
    }
  }

  return {
    ...graph,
    nodes,
    edges,
    isEmpty: graph.isEmpty && proposal.addNodes.length === 0,
  };
}

/* ------------------------------------------------------------------ */
/* Persisting an approved proposal                                     */
/* ------------------------------------------------------------------ */

export type ApplyProposalResult = {
  project: Project | null;
  note: string;
  appliedNodeIds: string[];
  error?: string;
};

const CANVAS_NODE_WIDTH = 188;
const CANVAS_NODE_HEIGHT = 84;

export function applyGraphProposalToProject(
  project: Project,
  proposal: GraphChangeProposal,
): ApplyProposalResult {
  const now = new Date().toISOString();
  let items = [...project.items];
  let edges = [...project.edges];
  let removedCount = 0;

  for (const nodeId of proposal.removeNodes) {
    if (!nodeId.startsWith("node:")) continue;
    const canvasId = nodeId.slice("node:".length);
    if (!items.some((item) => item.id === canvasId)) continue;
    items = items.filter((item) => item.id !== canvasId);
    edges = edges.filter((edge) => edge.from !== canvasId && edge.to !== canvasId);
    removedCount += 1;
  }

  const idMap = new Map<string, string>();
  const appliedNodeIds: string[] = [];
  const canAddNodes = proposal.addNodes.filter(
    (node) => canvasTypeForGraphNode(node.type, node.category) !== null,
  );

  let baseX =
    items
      .filter((item): item is CanvasNode => item.kind === "node")
      .reduce((max, node) => Math.max(max, node.x + CANVAS_NODE_WIDTH), 0) + 72;
  if (baseX < 72) baseX = 80;
  let baseY = 80;

  for (const add of canAddNodes) {
    const canvasType = canvasTypeForGraphNode(add.type, add.category);
    if (!canvasType) continue;
    let x = baseX;
    let y = baseY;
    let placed = false;

    for (const edge of proposal.addEdges) {
      if (edge.sourceNodeId !== add.id && edge.targetNodeId !== add.id) continue;
      const otherId =
        edge.sourceNodeId === add.id ? edge.targetNodeId : edge.sourceNodeId;
      if (!otherId.startsWith("node:")) continue;
      const anchorCanvasId = otherId.slice("node:".length);
      const anchor = items.find(
        (item): item is CanvasNode =>
          item.kind === "node" && item.id === anchorCanvasId,
      );
      if (!anchor) continue;
      x = anchor.x + CANVAS_NODE_WIDTH + 72;
      y = anchor.y;
      placed = true;
      break;
    }

    let guard = 0;
    while (
      guard < 40 &&
      items.some(
        (item) =>
          item.kind === "node" &&
          Math.abs(item.x - x) < 24 &&
          Math.abs(item.y - y) < 24,
      )
    ) {
      y += CANVAS_NODE_HEIGHT + 32;
      if (!placed) x += 0;
      guard += 1;
    }
    if (!placed) {
      baseY += CANVAS_NODE_HEIGHT + 32;
    }

    const newId = makeId("node");
    idMap.set(add.id, newId);
    const canvasNode: CanvasNode = {
      id: newId,
      kind: "node",
      type: canvasType,
      name: shortText(add.name, 80),
      description: shortText(add.description, 360),
      x: Math.round(x),
      y: Math.round(y),
      properties: [
        { key: "Source", value: "Mind graph assistant" },
        { key: "Added", value: now.slice(0, 10) },
      ],
      config: [],
    };
    items.push(canvasNode);
    appliedNodeIds.push(`node:${newId}`);
  }

  const resolveCanvasId = (graphNodeId: string): string | null => {
    if (graphNodeId.startsWith("node:")) return graphNodeId.slice("node:".length);
    return idMap.get(graphNodeId) ?? null;
  };

  let addedEdges = 0;
  for (const edge of proposal.addEdges) {
    const from = resolveCanvasId(edge.sourceNodeId);
    const to = resolveCanvasId(edge.targetNodeId);
    if (!from || !to || from === to) continue;
    const fromExists = items.some(
      (item) => item.kind === "node" && item.id === from,
    );
    const toExists = items.some((item) => item.kind === "node" && item.id === to);
    if (!fromExists || !toExists) continue;
    if (
      edges.some(
        (existing) =>
          (existing.from === from && existing.to === to) ||
          (existing.from === to && existing.to === from),
      )
    ) {
      continue;
    }
    const canvasEdge: CanvasEdge = {
      id: makeId("edge"),
      from,
      to,
      label: RELATIONSHIP_LABELS[edge.relationshipType] ?? "connects to",
    };
    edges.push(canvasEdge);
    addedEdges += 1;
  }

  const addedCount = appliedNodeIds.length;
  if (addedCount === 0 && addedEdges === 0 && removedCount === 0) {
    return {
      project: null,
      note: "This change cannot be applied to the project data.",
      appliedNodeIds: [],
      error: "This change cannot be applied to the project data.",
    };
  }

  const parts: string[] = [];
  if (addedCount > 0) {
    const names = canAddNodes.map((node) => node.name).slice(0, 3);
    parts.push(
      addedCount === 1
        ? `Added ${names[0] ?? "one component"} to the architecture.`
        : `Added ${addedCount} components (${names.join(", ")}${canAddNodes.length > 3 ? ", …" : ""}) to the architecture.`,
    );
  }
  if (addedEdges > 0) {
    parts.push(
      `${addedEdges} connection${addedEdges === 1 ? "" : "s"} saved.`,
    );
  }
  if (removedCount > 0) {
    parts.push(
      `Removed ${removedCount} component${removedCount === 1 ? "" : "s"} from the architecture.`,
    );
  }
  const note = parts.join(" ");

  const nextPlanning = project.planning
    ? {
        ...project.planning,
        changeLog: [...project.planning.changeLog, note].slice(-20),
      }
    : undefined;

  return {
    project: {
      ...project,
      items,
      edges,
      ...(nextPlanning ? { planning: nextPlanning } : {}),
      updatedAt: now,
    },
    note,
    appliedNodeIds,
  };
}

/* ------------------------------------------------------------------ */
/* Query snapshot (model fields only, no overlay)                      */
/* ------------------------------------------------------------------ */

export function graphSnapshotForQuery(
  graph: ProjectContextGraph,
): ProjectContextGraph {
  return {
    projectId: graph.projectId,
    projectName: graph.projectName,
    generatedAt: graph.generatedAt,
    isEmpty: graph.isEmpty,
    clusters: graph.clusters.map((cluster) => ({ ...cluster })),
    nodes: graph.nodes
      .filter((node) => node.status !== "proposed" && !node.proposedAction)
      .map((node) => ({ ...node, metadata: { ...node.metadata } })),
    edges: graph.edges
      .filter((edge) => edge.status !== "proposed" && !edge.proposedAction)
      .map((edge) => ({ ...edge })),
  };
}
