import {
  CATEGORY_META,
  GRAPH_CATEGORIES,
  GRAPH_NODE_TYPE_LABELS,
  PROVENANCE_LABELS,
  RELATIONSHIP_LABELS,
  STATUS_LABELS,
  slugifyGraph,
  type ContextEdge,
  type ContextNode,
  type ContextProvenance,
  type ContextRelationship,
  type ContextStatus,
  type GraphCategory,
  type GraphChangeProposal,
  type GraphEngineInfo,
  type GraphNodeType,
  type ProjectContextGraph,
} from "@/lib/context-graph";

/* ------------------------------------------------------------------ */
/* MIND — GRAPH INTELLIGENCE                                           */
/* Deterministic analysis over the project's confirmed graph data.     */
/* No fabricated answers: every result is computed from real nodes and  */
/* edges, or says that it could not find a match.                       */
/* ------------------------------------------------------------------ */

export const LOCAL_GRAPH_ENGINE: GraphEngineInfo = {
  mode: "local",
  label: "Local graph analyzer",
  note: "Answers are computed from this project's graph data with rules. No AI model is connected. Change proposals are shown for your approval before anything is saved.",
};

export type GraphQueryType =
  | "explain"
  | "dependencies"
  | "dependents"
  | "impact"
  | "coupling"
  | "missing-security"
  | "pipeline"
  | "propose-add"
  | "propose-remove"
  | "search"
  | "none";

export type GraphQueryResult = {
  answer: string;
  nodeIds: string[];
  edgeIds: string[];
  proposal: GraphChangeProposal | null;
  engine: GraphEngineInfo;
  queryType: GraphQueryType;
};

export type GraphQueryInput = {
  prompt: string;
  graph: ProjectContextGraph;
};

const NODE_TYPES: GraphNodeType[] = [
  "project", "cluster", "service", "frontend", "database", "table", "api",
  "endpoint", "auth", "security", "infrastructure", "ai", "integration",
  "documentation", "decision", "requirement", "test", "module", "monitoring",
  "custom",
];

const PROVENANCES: ContextProvenance[] = [
  "user", "ai-proposal", "database-schema", "api-spec", "documentation",
  "external-research", "codebase", "mcp-agent", "open-source", "design-import",
  "template", "planning",
];

const RELATIONSHIPS: ContextRelationship[] = [
  "depends-on", "calls", "reads-from", "writes-to", "implements", "documents",
  "extends", "authenticates-through", "uses", "connects-to", "tested-by",
  "contains", "relates-to", "requires", "decides",
];

const STATUSES: ContextStatus[] = [
  "confirmed", "proposed", "discovered", "deprecated",
];

type LocalNode = ContextNode & { id: string };
type LocalEdge = ContextEdge & { id: string };

const INTENT_WORDS = new Set([
  "show", "me", "how", "does", "do", "work", "works", "working", "which",
  "what", "would", "happen", "if", "removed", "remove", "delete", "add",
  "introduce", "create", "include", "the", "this", "that", "a", "an", "to",
  "in", "on", "of", "for", "from", "with", "and", "or", "is", "are", "be",
  "my", "our", "project", "architecture", "graph", "component", "components",
  "service", "services", "system", "complete", "pipeline", "identify", "find",
  "missing", "depend", "depends", "dependent", "dependents", "dependencies",
  "dependency", "tightly", "coupled", "coupling", "layer", "uses", "use",
  "used", "by", "explain", "tell", "about", "there", "any", "need", "needs",
  "overview", "list", "please", "can", "you", "could", "would", "give",
  "walk", "through", "help", "understand", "connected", "connect", "relates",
  "related", "relationship", "relationships", "impact", "effect", "changes",
  "change", "modify", "when", "where", "who", "why", "also", "all", "its",
  "into", "onto", "within", "based", "there", "here", "should", "must",
]);

function cleanText(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

function shortText(value: string, max: number): string {
  const clean = cleanText(value);
  if (clean.length <= max) return clean;
  return `${clean.slice(0, Math.max(0, max - 1)).trimEnd()}…`;
}

function capitalize(value: string): string {
  const clean = cleanText(value);
  if (!clean) return clean;
  return clean.charAt(0).toUpperCase() + clean.slice(1);
}

function queryTokens(prompt: string): string[] {
  const words = prompt
    .toLowerCase()
    .replace(/['’]s\b/g, "")
    .replace(/[^a-z0-9\s-]/g, " ")
    .split(/[\s-]+/)
    .filter(Boolean);
  const tokens: string[] = [];
  for (const word of words) {
    if (INTENT_WORDS.has(word)) continue;
    if (word.length < 2) continue;
    if (word.endsWith("s") && word.length > 3) {
      const singular = word.slice(0, -1);
      if (!tokens.includes(singular)) tokens.push(singular);
      continue;
    }
    if (!tokens.includes(word)) tokens.push(word);
  }
  return tokens;
}

function rankNodes(
  tokens: string[],
  nodes: LocalNode[],
  options: { includeClusters?: boolean; includeProject?: boolean } = {},
): Array<{ node: LocalNode; score: number }> {
  if (tokens.length === 0) return [];
  const nodeMap = new Map(nodes.map((node) => [node.id, node]));
  const scored: Array<{ node: LocalNode; score: number }> = [];
  for (const node of nodes) {
    if (node.type === "project" && !options.includeProject) continue;
    if (node.type === "cluster" && options.includeClusters === false) continue;
    const name = node.name.toLowerCase();
    const desc = node.description.toLowerCase();
    const typeLabel = GRAPH_NODE_TYPE_LABELS[node.type].toLowerCase();
    const categoryLabel = CATEGORY_META[node.category].label.toLowerCase();
    const parent = node.parentId ? nodeMap.get(node.parentId) : undefined;
    const parentName = parent?.name.toLowerCase() ?? "";
    let score = 0;
    let matched = 0;
    for (const token of tokens) {
      let hit = 0;
      if (name === token) hit = 10;
      else if (name.includes(token)) hit = 6 + (name.split(/[^a-z0-9]+/).includes(token) ? 2 : 0);
      else if (token.length >= 4 && token.includes(name) && name.length >= 4) hit = 4;
      if (desc.includes(token)) hit = Math.max(hit, 2.5);
      if (typeLabel.includes(token) || categoryLabel.includes(token)) hit = Math.max(hit, 2);
      if (parentName.includes(token)) hit = Math.max(hit, 2);
      if (hit > 0) {
        score += hit;
        matched += 1;
      }
    }
    if (matched === 0) continue;
    if (matched === tokens.length) score += 4;
    if (node.status === "deprecated") score -= 2;
    scored.push({ node, score });
  }
  return scored.sort(
    (a, b) => b.score - a.score || a.node.name.localeCompare(b.node.name),
  );
}

function uniqueStrings(values: string[]): string[] {
  return Array.from(new Set(values.filter(Boolean)));
}

function nodeLabel(node: ContextNode): string {
  return `${node.name} (${GRAPH_NODE_TYPE_LABELS[node.type]})`;
}

function edgeRelation(edge: ContextEdge, nodeMap: Map<string, LocalNode>): string {
  const source = nodeMap.get(edge.sourceNodeId);
  const target = nodeMap.get(edge.targetNodeId);
  const label = RELATIONSHIP_LABELS[edge.relationshipType] ?? edge.relationshipType;
  return `${source?.name ?? "Unknown"} ${label} ${target?.name ?? "Unknown"}`;
}

function expandCluster(
  node: LocalNode,
  nodes: LocalNode[],
): LocalNode[] {
  if (node.type !== "cluster") return [node];
  return [node, ...nodes.filter((entry) => entry.parentId === node.id)];
}

function relatedEdges(
  targets: LocalNode[],
  edges: LocalEdge[],
  direction: "in" | "out" | "both",
  excludeIds = new Set<string>(),
): LocalEdge[] {
  const ids = new Set(targets.map((node) => node.id));
  return edges.filter((edge) => {
    if (edge.relationshipType === "contains") return false;
    const from = ids.has(edge.sourceNodeId) && !excludeIds.has(edge.sourceNodeId);
    const to = ids.has(edge.targetNodeId) && !excludeIds.has(edge.targetNodeId);
    if (direction === "in") return to && !ids.has(edge.sourceNodeId);
    if (direction === "out") return from && !ids.has(edge.targetNodeId);
    return (from && !ids.has(edge.targetNodeId)) || (to && !ids.has(edge.sourceNodeId));
  });
}

/* ------------------------------------------------------------------ */
/* Add-component profiles                                              */
/* ------------------------------------------------------------------ */

type AddProfile = {
  id: string;
  pattern: RegExp;
  category: GraphCategory;
  type: GraphNodeType;
  defaultName: string;
  description: string;
  anchorTypes: GraphNodeType[];
  anchorCategories?: GraphCategory[];
  relation: ContextRelationship;
  linkTo?: {
    types: GraphNodeType[];
    categories?: GraphCategory[];
    relation: ContextRelationship;
  };
};

const ADD_PROFILES: AddProfile[] = [
  {
    id: "cache",
    pattern: /\bcach(?:e|ing|er)\b|redis|memcach|varnish|\bcdn\b/i,
    category: "infrastructure",
    type: "infrastructure",
    defaultName: "Caching layer",
    description: "Caching layer proposed to reduce read latency and database load.",
    anchorTypes: ["service", "api", "endpoint", "frontend"],
    anchorCategories: ["backend", "apis", "frontend"],
    relation: "uses",
    linkTo: {
      types: ["database", "table"],
      categories: ["database"],
      relation: "reads-from",
    },
  },
  {
    id: "queue",
    pattern: /\bqueue\b|kafka|rabbit|worker|job|\bevent bus\b|\bcron\b/i,
    category: "infrastructure",
    type: "infrastructure",
    defaultName: "Background job queue",
    description: "Queue and workers for asynchronous background processing.",
    anchorTypes: ["service", "api", "endpoint"],
    anchorCategories: ["backend", "apis"],
    relation: "uses",
  },
  {
    id: "monitoring",
    pattern: /\bmonitor(?:ing)?\b|observab|logging|alert|telemetry|tracing|\bapm\b|metrics?/i,
    category: "monitoring",
    type: "monitoring",
    defaultName: "Monitoring",
    description: "Monitoring layer for uptime checks, error tracking, and alerts.",
    anchorTypes: ["service", "api", "infrastructure", "frontend"],
    anchorCategories: ["backend", "apis", "infrastructure"],
    relation: "connects-to",
  },
  {
    id: "security",
    pattern: /\brate.?limit|throttl|\bwaf\b|firewall|vault|secret|encrypt|authori[sz]|security|audit|validation/i,
    category: "security",
    type: "security",
    defaultName: "Security control",
    description: "Security control proposed to protect the architecture.",
    anchorTypes: ["api", "service", "endpoint", "frontend", "infrastructure"],
    anchorCategories: ["backend", "apis", "frontend", "infrastructure"],
    relation: "uses",
  },
  {
    id: "auth",
    pattern: /\bauth(?:entication|orization)?\b|\blogin\b|\bsso\b|\boauth\b|identit/i,
    category: "security",
    type: "auth",
    defaultName: "Authentication",
    description: "Authentication layer for sign-in, sessions, and identity checks.",
    anchorTypes: ["frontend", "api", "service", "endpoint"],
    anchorCategories: ["frontend", "apis", "backend"],
    relation: "authenticates-through",
  },
  {
    id: "testing",
    pattern: /\btests?\b|\bqa\b|\be2e\b|regression|playwright|jest|cypress/i,
    category: "testing",
    type: "test",
    defaultName: "Automated tests",
    description: "Automated tests that cover critical project flows.",
    anchorTypes: ["service", "frontend", "api", "endpoint"],
    anchorCategories: ["backend", "frontend", "apis"],
    relation: "tested-by",
  },
  {
    id: "ai",
    pattern: /\bai\b|\bllm\b|\brag\b|vector|embedding|model|prompt|inference|agent/i,
    category: "ai",
    type: "ai",
    defaultName: "AI component",
    description: "AI component that adds model or retrieval capability.",
    anchorTypes: ["service", "api", "endpoint"],
    anchorCategories: ["backend", "apis", "ai"],
    relation: "uses",
  },
  {
    id: "integration",
    pattern: /payment|billing|stripe|email|\bsms\b|notification|analytics|webhook|\bcrm\b|integration/i,
    category: "integrations",
    type: "integration",
    defaultName: "Integration",
    description: "External integration proposed for the project.",
    anchorTypes: ["service", "api", "endpoint"],
    anchorCategories: ["backend", "apis"],
    relation: "connects-to",
  },
  {
    id: "frontend",
    pattern: /\bui\b|frontend|web app|client|dashboard|mobile|page|screen/i,
    category: "frontend",
    type: "frontend",
    defaultName: "Frontend surface",
    description: "Client surface for the project.",
    anchorTypes: ["service", "api", "endpoint"],
    anchorCategories: ["backend", "apis"],
    relation: "uses",
  },
  {
    id: "database",
    pattern: /database|postgres|mongo|mysql|storage|datastore|\bschema\b|\btable\b/i,
    category: "database",
    type: "database",
    defaultName: "Database",
    description: "Persistent store added to the architecture.",
    anchorTypes: ["service", "api", "endpoint"],
    anchorCategories: ["backend", "apis"],
    relation: "uses",
  },
  {
    id: "api",
    pattern: /\bapi\b|gateway|graphql|rest|endpoint/i,
    category: "apis",
    type: "api",
    defaultName: "API layer",
    description: "API layer that exposes project capabilities.",
    anchorTypes: ["service", "frontend", "database"],
    anchorCategories: ["backend", "frontend", "database"],
    relation: "uses",
  },
  {
    id: "docs",
    pattern: /\bdocs?\b|documentation|runbook|guide|\badr\b/i,
    category: "documentation",
    type: "documentation",
    defaultName: "Documentation",
    description: "Written documentation for the project.",
    anchorTypes: ["service", "api", "frontend", "endpoint"],
    anchorCategories: ["backend", "apis", "frontend"],
    relation: "documents",
  },
];

const DEFAULT_ADD_PROFILE: AddProfile = {
  id: "component",
  pattern: /.^/,
  category: "architecture",
  type: "service",
  defaultName: "New component",
  description: "New component proposed from your request.",
  anchorTypes: ["service", "frontend", "api", "endpoint", "database"],
  anchorCategories: ["architecture", "backend", "apis", "frontend"],
  relation: "connects-to",
};

function pickAddProfile(text: string): AddProfile {
  return ADD_PROFILES.find((profile) => profile.pattern.test(text)) ?? DEFAULT_ADD_PROFILE;
}

function extractAddSubject(prompt: string): string {
  const match = prompt.match(
    /^\s*(?:please\s+|mind[,\s]+|can you\s+|could you\s+|would you\s+)?(?:add|introduce|create|include)\s+(?:(?:a|an|the|some|new)\s+)?(.+?)\s*$/i,
  );
  if (!match) return "";
  return match[1]
    .replace(
      /\s+(?:to|into|in|for|onto)\s+(?:this|the|our|my|a|an)\s+(?:project|architecture|context graph|graph|system|workspace|app|application|product|platform).*$/i,
      "",
    )
    .replace(/\s+(?:that|which)\s+.*$/i, "")
    .replace(/[.?!]+$/g, "")
    .trim()
    .slice(0, 60);
}

function isGenericSubject(subject: string): boolean {
  return (
    !subject ||
    /^(?:a |an |the )?(?:layer|component|service|system|support|feature|thing|part)$/i.test(
      subject.trim(),
    )
  );
}

/* ------------------------------------------------------------------ */
/* Proposal builders                                                   */
/* ------------------------------------------------------------------ */

function buildAddProposal(
  nameInput: string,
  profile: AddProfile,
  prompt: string,
  graph: ProjectContextGraph,
  nodes: LocalNode[],
  edges: LocalEdge[],
): { proposal: GraphChangeProposal | null; existing?: LocalNode } {
  const name = capitalize(nameInput).slice(0, 60);
  const existing = nodes.find(
    (node) =>
      node.type !== "project" &&
      node.type !== "cluster" &&
      node.name.toLowerCase() === name.toLowerCase(),
  );
  if (existing) return { proposal: null, existing };

  const nodeMap = new Map(nodes.map((node) => [node.id, node]));
  const cluster =
    nodes.find(
      (node) => node.type === "cluster" && node.category === profile.category,
    ) ??
    nodes.find(
      (node) => node.type === "cluster" && node.category === "architecture",
    ) ??
    null;

  const contains = new Set<string>(["project", "cluster", "requirement", "decision", "documentation"]);
  const nonContained = nodes.filter((node) => !contains.has(node.type));

  const degree = new Map<string, number>();
  for (const edge of edges) {
    if (edge.relationshipType === "contains") continue;
    degree.set(edge.sourceNodeId, (degree.get(edge.sourceNodeId) ?? 0) + 1);
    degree.set(edge.targetNodeId, (degree.get(edge.targetNodeId) ?? 0) + 1);
  }

  const anchorPool = nonContained
    .filter(
      (node) =>
        profile.anchorTypes.includes(node.type) ||
        (profile.anchorCategories?.includes(node.category) ?? false),
    )
    .sort(
      (a, b) =>
        (degree.get(b.id) ?? 0) - (degree.get(a.id) ?? 0) ||
        a.name.localeCompare(b.name),
    );

  let anchors = anchorPool.slice(0, 2);
  if (anchors.length === 0) {
    anchors = nonContained
      .filter((node) => ["service", "frontend", "api", "endpoint"].includes(node.type))
      .slice(0, 2);
  }

  const now = new Date().toISOString();
  const proposedId = `proposed:${slugifyGraph(name)}`;
  const proposedNode: ContextNode = {
    id: proposedId,
    projectId: graph.projectId,
    name,
    type: profile.type,
    category: profile.category,
    description: profile.description,
    status: "proposed",
    parentId: cluster?.id ?? null,
    metadata: {
      Status: "Proposed",
      Request: shortText(prompt, 120),
    },
    source: "Mind graph assistant (proposed)",
    provenance: "ai-proposal",
    createdAt: now,
    updatedAt: now,
  };

  const addEdges: ContextEdge[] = [];
  const descriptions: string[] = [];
  const pushEdge = (
    sourceNodeId: string,
    targetNodeId: string,
    relationshipType: ContextRelationship,
    description: string,
  ) => {
    const id = `proposed-edge:${addEdges.length}:${sourceNodeId}->${targetNodeId}:${relationshipType}`;
    addEdges.push({
      id,
      projectId: graph.projectId,
      sourceNodeId,
      targetNodeId,
      relationshipType,
      description,
      provenance: "ai-proposal",
      status: "proposed",
    });
  };

  const label = RELATIONSHIP_LABELS[profile.relation] ?? "connects to";
  for (const anchor of anchors) {
    if (profile.relation === "documents") {
      pushEdge(
        proposedId,
        anchor.id,
        "documents",
        `${name} documents ${anchor.name}`,
      );
      descriptions.push(`${name} → documents → ${anchor.name}`);
    } else if (profile.relation === "tested-by") {
      pushEdge(
        anchor.id,
        proposedId,
        "tested-by",
        `${anchor.name} is verified by ${name}`,
      );
      descriptions.push(`${anchor.name} → tested by → ${name}`);
    } else {
      pushEdge(
        anchor.id,
        proposedId,
        profile.relation,
        `${anchor.name} ${label} ${name}`,
      );
      descriptions.push(`${anchor.name} → ${label} → ${name}`);
    }
  }

  if (profile.linkTo) {
    const secondary = nonContained
      .filter(
        (node) =>
          !anchors.some((anchor) => anchor.id === node.id) &&
          (profile.linkTo!.types.includes(node.type) ||
            (profile.linkTo!.categories?.includes(node.category) ?? false)),
      )
      .sort(
        (a, b) =>
          (degree.get(b.id) ?? 0) - (degree.get(a.id) ?? 0) ||
          a.name.localeCompare(b.name),
      )[0];
    if (secondary) {
      const linkLabel =
        RELATIONSHIP_LABELS[profile.linkTo.relation] ?? "connects to";
      pushEdge(
        proposedId,
        secondary.id,
        profile.linkTo.relation,
        `${name} ${linkLabel} ${secondary.name}`,
      );
      descriptions.push(`${name} → ${linkLabel} → ${secondary.name}`);
    }
  }

  if (addEdges.length === 0 && !cluster && nodeMap.has(`project:${graph.projectId}`)) {
    /* Membership to the project root is added by the overlay builder. */
  }

  const connectionCount = addEdges.length;
  const where = cluster?.name ?? "the project";
  const anchorNames = anchors.map((anchor) => anchor.name);
  const summary =
    connectionCount > 0
      ? `Adds ${name} (${GRAPH_NODE_TYPE_LABELS[profile.type]}) to ${where} and connects it to ${anchorNames.join(", ")}${connectionCount > anchorNames.length ? ` and ${connectionCount - anchorNames.length} more` : ""}.`
      : `Adds ${name} (${GRAPH_NODE_TYPE_LABELS[profile.type]}) to ${where}. No existing components match closely enough to connect automatically.`;
  const impact = `Adds 1 node and ${connectionCount} connection${connectionCount === 1 ? "" : "s"}. Existing nodes and relationships stay unchanged. After approval, ${name} is saved to the Architecture canvas and appears as confirmed context in ${where}.`;

  const proposal: GraphChangeProposal = {
    id: `proposal:${slugifyGraph(name)}:${Date.now()}`,
    title: `Add ${name}`,
    summary,
    impact,
    addNodes: [proposedNode],
    addEdges,
    modifyNodes: [],
    removeNodes: [],
    removeEdges: [],
    engine: LOCAL_GRAPH_ENGINE,
    createdAt: now,
  };

  return { proposal };
}

function buildRemoveProposal(
  target: LocalNode,
  graph: ProjectContextGraph,
  nodes: LocalNode[],
  edges: LocalEdge[],
): GraphChangeProposal | null {
  if (!target.id.startsWith("node:")) return null;
  if (target.type === "cluster" || target.type === "project") return null;
  const incident = relatedEdges(expandCluster(target, nodes), edges, "both");
  const nodeMap = new Map(nodes.map((node) => [node.id, node]));
  const affected = uniqueStrings(
    incident.flatMap((edge) => [edge.sourceNodeId, edge.targetNodeId]),
  )
    .filter((id) => id !== target.id)
    .map((id) => nodeMap.get(id)?.name)
    .filter((value): value is string => Boolean(value));
  const relationshipText = incident.length
    ? incident.map((edge) => edgeRelation(edge, nodeMap)).join("; ")
    : "No direct relationships are recorded for it.";
  const now = new Date().toISOString();
  return {
    id: `proposal:remove:${slugifyGraph(target.name)}:${Date.now()}`,
    title: `Remove ${target.name}`,
    summary: `Removes ${target.name} from the Architecture canvas.`,
    impact: incident.length
      ? `Removing ${target.name} also removes ${incident.length} connection${incident.length === 1 ? "" : "s"}${affected.length ? ` and affects ${affected.join(", ")}` : ""}: ${relationshipText}. Nothing changes until you approve.`
      : `Removes ${target.name} from the Architecture canvas. No recorded relationships are affected. Nothing changes until you approve.`,
    addNodes: [],
    addEdges: [],
    modifyNodes: [],
    removeNodes: [target.id],
    removeEdges: incident.map((edge) => edge.id),
    engine: LOCAL_GRAPH_ENGINE,
    createdAt: now,
  };
}

/* ------------------------------------------------------------------ */
/* Security gap check                                                  */
/* ------------------------------------------------------------------ */

type SecurityCheck = {
  key: string;
  label: string;
  proposalName?: string;
  pattern: RegExp;
};

const SECURITY_CHECKS: SecurityCheck[] = [
  {
    key: "authentication",
    label: "Authentication",
    pattern: /\bauth(?:entication)?\b|\blogin\b|\bsign[- ]?in\b|session|\bsso\b|\boauth\b|identit/,
  },
  {
    key: "authorization",
    label: "Authorization and roles",
    proposalName: "Authorization policy",
    pattern: /authori[sz]|permission|\broles?\b|\brbac\b|access control|\bpolicy\b/,
  },
  {
    key: "rate-limiting",
    label: "Rate limiting",
    proposalName: "Rate limiting",
    pattern: /rate.?limit|throttl/,
  },
  {
    key: "encryption",
    label: "Encryption in transit or at rest",
    proposalName: "Encryption layer",
    pattern: /encrypt|\btls\b|\bhttps\b|\bkms\b|at rest/,
  },
  {
    key: "audit",
    label: "Audit logging",
    proposalName: "Audit logging",
    pattern: /\baudit\b|activity log|access log/,
  },
  {
    key: "validation",
    label: "Input validation",
    proposalName: "Input validation",
    pattern: /validat|sanitiz/,
  },
  {
    key: "secrets",
    label: "Secret management",
    proposalName: "Secret manager",
    pattern: /secret|\bvault\b|key management|credential/,
  },
  {
    key: "backup",
    label: "Backup and recovery",
    proposalName: "Backup and recovery",
    pattern: /backup|recovery|disaster/,
  },
];

/* ------------------------------------------------------------------ */
/* Main analyzer                                                       */
/* ------------------------------------------------------------------ */

export function analyzeGraphLocally(input: GraphQueryInput): GraphQueryResult {
  const prompt = cleanText(input.prompt);
  const graph = input.graph;
  const nodes = graph.nodes.filter(
    (node) => node.status !== "proposed" && !node.proposedAction,
  ) as LocalNode[];
  const nodeIds = new Set(nodes.map((node) => node.id));
  const edges = (graph.edges.filter(
    (edge) =>
      edge.status !== "proposed" &&
      !edge.proposedAction &&
      nodeIds.has(edge.sourceNodeId) &&
      nodeIds.has(edge.targetNodeId),
  ) as LocalEdge[]);
  const nodeMap = new Map(nodes.map((node) => [node.id, node]));
  const edgeIdSet = new Set(edges.map((edge) => edge.id));
  const contextNodes = nodes.filter((node) => node.type !== "project");

  const result = (
    partial: Omit<GraphQueryResult, "engine" | "proposal" | "nodeIds" | "edgeIds"> & {
      nodeIds?: string[];
      edgeIds?: string[];
      proposal?: GraphChangeProposal | null;
    },
  ): GraphQueryResult => ({
    answer: partial.answer,
    queryType: partial.queryType,
    nodeIds: uniqueStrings(partial.nodeIds ?? []).filter((id) => nodeIds.has(id)),
    edgeIds: uniqueStrings(partial.edgeIds ?? []).filter((id) => edgeIdSet.has(id)),
    proposal: partial.proposal ?? null,
    engine: LOCAL_GRAPH_ENGINE,
  });

  if (contextNodes.length === 0) {
    return result({
      answer:
        "This project has no context nodes yet. Add architecture components or workspaces first, then ask again.",
      queryType: "none",
    });
  }

  const lower = prompt.toLowerCase();
  const tokens = queryTokens(prompt);

  /* ---------- 1. Missing security components ---------- */

  if (
    /\bmissing\b[^.]*\bsecurity\b|\bsecurity\b[^.]*\b(missing|gaps?|coverage)\b|\bsecurity (audit|review|check)\b/.test(
      lower,
    )
  ) {
    const corpus = nodes
      .filter((node) => node.type !== "project")
      .map((node) => `${node.name} ${node.description}`)
      .join(" ")
      .toLowerCase();
    const present = SECURITY_CHECKS.filter((check) => check.pattern.test(corpus));
    const missing = SECURITY_CHECKS.filter((check) => !present.includes(check));
    const securityNodes = nodes.filter(
      (node) =>
        node.category === "security" ||
        node.type === "auth" ||
        node.type === "security",
    );
    let proposal: GraphChangeProposal | null = null;
    let proposalText = "";
    if (missing.length > 0) {
      const first = missing.find((check) => check.proposalName) ?? missing[0];
      const profile = pickAddProfile(first.proposalName ?? first.label);
      const built = buildAddProposal(
        first.proposalName ?? first.label,
        profile,
        prompt,
        graph,
        nodes,
        edges,
      );
      proposal = built.proposal;
      if (proposal) {
        proposalText = ` Proposed: add ${proposal.addNodes[0]?.name} to cover the first gap. Review the change below.`;
      }
    }
    const answer = `Security coverage found in this graph: ${
      present.length > 0
        ? present.map((check) => check.label).join(", ")
        : "none of the checked controls are represented"
    }. Not represented: ${
      missing.length > 0
        ? missing.map((check) => check.label).join(", ")
        : "none of the common controls checked"
    }.${proposalText}`;
    const relatedEdgesList = relatedEdges(securityNodes, edges, "both");
    return result({
      answer,
      queryType: "missing-security",
      nodeIds: [
        ...securityNodes.map((node) => node.id),
        ...relatedEdgesList.flatMap((edge) => [edge.sourceNodeId, edge.targetNodeId]),
      ],
      edgeIds: relatedEdgesList.map((edge) => edge.id),
      proposal,
    });
  }

  /* ---------- 2. Tight coupling ---------- */

  if (/tightly coupled|coupling|coupled|most connected|bottleneck|single point/.test(lower)) {
    const score = new Map<string, { out: number; in: number }>();
    for (const edge of edges) {
      if (edge.relationshipType === "contains") continue;
      const source = score.get(edge.sourceNodeId) ?? { out: 0, in: 0 };
      source.out += 1;
      score.set(edge.sourceNodeId, source);
      const target = score.get(edge.targetNodeId) ?? { out: 0, in: 0 };
      target.in += 1;
      score.set(edge.targetNodeId, target);
    }
    const ranked = Array.from(score.entries())
      .map(([id, counts]) => ({
        node: nodeMap.get(id),
        total: counts.out + counts.in,
        out: counts.out,
        in: counts.in,
      }))
      .filter(
        (entry): entry is { node: LocalNode; total: number; out: number; in: number } =>
          Boolean(entry.node) &&
          entry.node!.type !== "cluster" &&
          entry.node!.type !== "project",
      )
      .sort((a, b) => b.total - a.total || a.node.name.localeCompare(b.node.name))
      .slice(0, 5);
    if (ranked.length === 0) {
      return result({
        answer:
          "This graph has no recorded component-to-component relationships yet, so coupling cannot be measured. Create connections on the Architecture canvas first.",
        queryType: "coupling",
      });
    }
    const topIds = new Set(ranked.map((entry) => entry.node.id));
    const coupledEdges = edges.filter(
      (edge) =>
        edge.relationshipType !== "contains" &&
        (topIds.has(edge.sourceNodeId) || topIds.has(edge.targetNodeId)),
    );
    const answer = `Most connected components by recorded relationships: ${ranked
      .map(
        (entry) =>
          `${entry.node.name} — ${entry.total} link${entry.total === 1 ? "" : "s"} (${entry.out} outgoing, ${entry.in} incoming)`,
      )
      .join("; ")}. High link counts mark components where a change has the widest effect.`;
    return result({
      answer,
      queryType: "coupling",
      nodeIds: ranked.map((entry) => entry.node.id),
      edgeIds: coupledEdges.map((edge) => edge.id),
    });
  }

  /* ---------- 3. Add request (before impact so "add" is not read as analysis) ---------- */

  if (
    /^\s*(?:please\s+|mind[,\s]+|can you\s+|could you\s+|would you\s+)?(?:add|introduce|create|include)\b/i.test(
      prompt,
    )
  ) {
    const rawSubject = extractAddSubject(prompt);
    const profile = pickAddProfile(`${rawSubject} ${prompt}`);
    const subject = isGenericSubject(rawSubject) ? profile.defaultName : rawSubject;
    const built = buildAddProposal(subject, profile, prompt, graph, nodes, edges);
    if (built.existing) {
      const existing = built.existing;
      const related = relatedEdges(expandCluster(existing, nodes), edges, "both");
      return result({
        answer: `${existing.name} already exists in the graph as ${nodeLabel(existing)} in ${nodeMap.get(existing.parentId ?? "")?.name ?? "the project"}. No change is needed.`,
        queryType: "explain",
        nodeIds: [existing.id, ...related.flatMap((edge) => [edge.sourceNodeId, edge.targetNodeId])],
        edgeIds: related.map((edge) => edge.id),
      });
    }
    if (!built.proposal) {
      return result({
        answer:
          "I could not turn that request into a supported architecture change.",
        queryType: "none",
      });
    }
    const proposal = built.proposal;
    const added = proposal.addNodes[0];
    const anchors = uniqueStrings(
      proposal.addEdges.flatMap((edge) => [edge.sourceNodeId, edge.targetNodeId]),
    ).filter((id) => id !== added.id);
    return result({
      answer: `Proposed change: ${proposal.summary} ${proposal.impact} Review the change below before it is saved.`,
      queryType: "propose-add",
      nodeIds: anchors,
      edgeIds: [],
      proposal,
    });
  }

  /* ---------- 4. Impact analysis ---------- */

  if (
    /what would happen|what happens if|what if (?:i|we)\b|impact of|effect of|consequence|if (?:i|we) (?:removed|remove|delete|deleted|drop)/.test(
      lower,
    )
  ) {
    const ranked = rankNodes(tokens, nodes);
    const target = ranked[0]?.node;
    if (!target) {
      return result({
        answer: `I could not find a component that matches “${shortText(prompt, 80)}”. Name a component, table, endpoint, or workspace to analyze its impact.`,
        queryType: "impact",
      });
    }
    const targets = expandCluster(target, nodes);
    const targetIds = new Set(targets.map((node) => node.id));
    const affected = relatedEdges(targets, edges, "both");
    const affectedNodes = uniqueStrings(
      affected.flatMap((edge) => [edge.sourceNodeId, edge.targetNodeId]),
    ).filter((id) => !targetIds.has(id));
    const incoming = affected.filter((edge) => targetIds.has(edge.targetNodeId));
    const outgoing = affected.filter((edge) => targetIds.has(edge.sourceNodeId));
    const describe = (list: LocalEdge[]) =>
      list
        .slice(0, 6)
        .map((edge) => edgeRelation(edge, nodeMap))
        .join("; ");
    const parts: string[] = [];
    if (incoming.length > 0) {
      parts.push(`Affected on the incoming side (${incoming.length}): ${describe(incoming)}.`);
    }
    if (outgoing.length > 0) {
      parts.push(`Affected on the outgoing side (${outgoing.length}): ${describe(outgoing)}.`);
    }
    const answer =
      parts.length > 0
        ? `If ${target.name} were removed, ${targets.length === 1 ? "it" : `${targets.length} context items`} would lose ${affected.length} direct relationship${affected.length === 1 ? "" : "s"}, touching ${affectedNodes.length} connected item${affectedNodes.length === 1 ? "" : "s"}. ${parts.join(" ")} This is an impact analysis only; the graph is unchanged.`
        : `${target.name} has no recorded direct relationships, so removing it would not affect other components in this graph. This is an impact analysis only; the graph is unchanged.`;
    return result({
      answer,
      queryType: "impact",
      nodeIds: [target.id, ...affectedNodes],
      edgeIds: affected.map((edge) => edge.id),
    });
  }

  /* ---------- 5. Remove request ---------- */

  if (
    /^\s*(?:please\s+|mind[,\s]+|can you\s+|could you\s+)?(?:remove|delete|drop)\b/i.test(
      prompt,
    )
  ) {
    const subject = prompt
      .replace(
        /^\s*(?:please\s+|mind[,\s]+|can you\s+|could you\s+)?(?:remove|delete|drop)\s+(?:the\s+|a\s+|an\s+)?/i,
        "",
      )
      .replace(/\s+from\s+(?:the\s+|this\s+|our\s+)?(?:project|architecture|graph|context graph|canvas).*$/i, "")
      .replace(/[.?!]+$/g, "")
      .trim();
    const removeTokens = queryTokens(subject);
    const ranked = rankNodes(removeTokens, nodes);
    const target = ranked[0]?.node;
    if (!target) {
      return result({
        answer: `I could not find “${shortText(subject || prompt, 80)}” in this graph. Nothing was changed.`,
        queryType: "propose-remove",
      });
    }
    const proposal = buildRemoveProposal(target, graph, nodes, edges);
    if (proposal) {
      const related = relatedEdges(expandCluster(target, nodes), edges, "both");
      return result({
        answer: `Proposed change: ${proposal.summary} ${proposal.impact}`,
        queryType: "propose-remove",
        nodeIds: [target.id, ...related.flatMap((edge) => [edge.sourceNodeId, edge.targetNodeId])],
        edgeIds: related.map((edge) => edge.id),
        proposal,
      });
    }
    const related = relatedEdges(expandCluster(target, nodes), edges, "both");
    return result({
      answer: `${target.name} comes from ${PROVENANCE_LABELS[target.provenance]} (${GRAPH_NODE_TYPE_LABELS[target.type].toLowerCase()}). It cannot be removed from the graph here. Edit the source workspace instead. No change was made.`,
      queryType: "propose-remove",
      nodeIds: [target.id, ...related.flatMap((edge) => [edge.sourceNodeId, edge.targetNodeId])],
      edgeIds: related.map((edge) => edge.id),
    });
  }

  /* ---------- 6. Dependents (who depends on X) ---------- */

  if (
    /which .*depend on|what depends on|who depends on|dependents of|used by|what uses|which (?:services|components|nodes) (?:depend|use)/.test(
      lower,
    )
  ) {
    const subject = prompt
      .replace(/^.*?\b(?:depend on|depends on|dependents of|used by|what uses)\b\s*/i, "")
      .replace(/[?.!]+$/g, "");
    const targetTokens = queryTokens(subject).length > 0 ? queryTokens(subject) : tokens;
    const ranked = rankNodes(targetTokens, nodes);
    const target = ranked[0]?.node;
    if (!target) {
      return result({
        answer: `I could not find a node that matches “${shortText(subject || prompt, 80)}” to check its dependents.`,
        queryType: "dependents",
      });
    }
    const targets = expandCluster(target, nodes);
    const targetIds = new Set(targets.map((node) => node.id));
    const incoming = relatedEdges(targets, edges, "in");
    const sources = uniqueStrings(incoming.map((edge) => edge.sourceNodeId));
    const answer =
      sources.length > 0
        ? `Components that depend on ${target.name}: ${sources
            .map((id) => nodeMap.get(id)?.name ?? "Unknown")
            .join(", ")}. Recorded paths: ${incoming
            .slice(0, 6)
            .map((edge) => edgeRelation(edge, nodeMap))
            .join("; ")}.`
        : `No components have a recorded dependency on ${target.name} in this project. ${
            target.type === "cluster"
              ? `Its ${Math.max(0, targets.length - 1)} child nodes have no incoming links from outside the workspace.`
              : ""
          }`.trim();
    return result({
      answer,
      queryType: "dependents",
      nodeIds: [target.id, ...sources],
      edgeIds: incoming.map((edge) => edge.id),
    });
  }

  /* ---------- 7. Dependencies (what X depends on) ---------- */

  if (/dependenc|depend on|depends on|rely on|relies on|uses\b/.test(lower)) {
    const subject = prompt
      .replace(/^.*?\b(?:dependencies of|dependency of|depend on|depends on|rely on|relies on|uses)\b\s*/i, "")
      .replace(/[?.!]+$/g, "");
    const targetTokens = queryTokens(subject).length > 0 ? queryTokens(subject) : tokens;
    const ranked = rankNodes(targetTokens, nodes);
    const target = ranked[0]?.node;
    if (!target) {
      return result({
        answer: `I could not find a node that matches “${shortText(subject || prompt, 80)}” to list its dependencies.`,
        queryType: "dependencies",
      });
    }
    const targets = expandCluster(target, nodes);
    const outgoing = relatedEdges(targets, edges, "out");
    const destinationIds = uniqueStrings(outgoing.map((edge) => edge.targetNodeId));
    const answer =
      destinationIds.length > 0
        ? `${target.name} depends on: ${destinationIds
            .map((id) => nodeMap.get(id)?.name ?? "Unknown")
            .join(", ")}. Recorded paths: ${outgoing
            .slice(0, 6)
            .map((edge) => edgeRelation(edge, nodeMap))
            .join("; ")}.`
        : `${target.name} has no recorded outgoing dependencies in this project.`;
    return result({
      answer,
      queryType: "dependencies",
      nodeIds: [target.id, ...destinationIds],
      edgeIds: outgoing.map((edge) => edge.id),
    });
  }

  /* ---------- 8. Pipeline / flow ---------- */

  if (/\bpipeline\b|show (?:me )?the complete|end[- ]to[- ]end|data flow|flow of/.test(lower)) {
    const ranked = rankNodes(tokens, nodes);
    const seeds = ranked.slice(0, 3).map((entry) => entry.node);
    if (seeds.length === 0) {
      return result({
        answer: `I could not find a pipeline or flow matching “${shortText(prompt, 80)}” in this graph.`,
        queryType: "pipeline",
      });
    }
    const included = new Set<string>(seeds.map((node) => node.id));
    for (const seed of seeds) {
      for (const child of expandCluster(seed, nodes)) included.add(child.id);
    }
    const seedParents = new Set(
      seeds
        .map((seed) => nodeMap.get(seed.parentId ?? ""))
        .filter((node): node is LocalNode => Boolean(node))
        .map((node) => node.id),
    );
    if (seedParents.size > 0 && seeds.every((seed) => seed.type === "cluster")) {
      for (const parentId of seedParents) included.add(parentId);
    }
    const nodeById = new Map(nodes.map((node) => [node.id, node]));
    let frontier = Array.from(included);
    for (let hop = 0; hop < 2; hop += 1) {
      const next: string[] = [];
      for (const edge of edges) {
        if (edge.relationshipType === "contains") continue;
        const sIn = included.has(edge.sourceNodeId);
        const tIn = included.has(edge.targetNodeId);
        if (sIn && !tIn && nodeById.get(edge.targetNodeId)?.type !== "cluster" && nodeById.get(edge.targetNodeId)?.type !== "project") {
          included.add(edge.targetNodeId);
          next.push(edge.targetNodeId);
        } else if (tIn && !sIn && nodeById.get(edge.sourceNodeId)?.type !== "cluster" && nodeById.get(edge.sourceNodeId)?.type !== "project") {
          included.add(edge.sourceNodeId);
          next.push(edge.sourceNodeId);
        }
      }
      frontier = next;
      if (frontier.length === 0 || included.size > 16) break;
    }
    const includedList = Array.from(included).slice(0, 18);
    const includedSet = new Set(includedList);
    const flowEdges = edges.filter(
      (edge) =>
        edge.relationshipType !== "contains" &&
        includedSet.has(edge.sourceNodeId) &&
        includedSet.has(edge.targetNodeId),
    );
    const names = includedList
      .map((id) => nodeById.get(id))
      .filter(
        (node): node is LocalNode =>
          node !== undefined && node.type !== "cluster" && node.type !== "project",
      )
      .map((node) => node.name);
    const answer =
      flowEdges.length > 0
        ? `Context for “${tokens.join(" ") || shortText(prompt, 40)}” covers ${names.length} nodes. Connections: ${flowEdges
            .slice(0, 10)
            .map((edge) => edgeRelation(edge, nodeMap))
            .join("; ")}${flowEdges.length > 10 ? "; …" : ""}. The highlighted section shows these nodes and links.`
        : `Context for “${tokens.join(" ") || shortText(prompt, 40)}” covers ${names.length} nodes: ${names.join(", ")}. No direct links are recorded between them yet.`;
    return result({
      answer,
      queryType: "pipeline",
      nodeIds: includedList,
      edgeIds: flowEdges.map((edge) => edge.id),
    });
  }

  /* ---------- 9. Explain / show ---------- */

  if (/how .*work|show me|explain|tell me about|describe|what is|what does|walk me through|overview/.test(lower)) {
    const ranked = rankNodes(tokens, nodes);
    if (ranked.length > 0) {
      const focus = ranked[0].node;
      const others = ranked.slice(1, 3).map((entry) => entry.node);
      if (focus.type === "cluster") {
        const children = nodes.filter((node) => node.parentId === focus.id);
        const childIds = new Set(children.map((node) => node.id));
        const innerEdges = edges.filter(
          (edge) =>
            edge.relationshipType !== "contains" &&
            childIds.has(edge.sourceNodeId) &&
            childIds.has(edge.targetNodeId),
        );
        const outEdges = relatedEdges([focus], edges, "out");
        const inEdges = relatedEdges([focus], edges, "in");
        const childNames = children.map((node) => node.name);
        const answer = `${focus.name} is a workspace cluster (${CATEGORY_META[focus.category].label}) with ${children.length} node${children.length === 1 ? "" : "s"}${childNames.length ? `: ${childNames.slice(0, 10).join(", ")}${childNames.length > 10 ? ", …" : ""}` : ""}. ${focus.description} ${
          innerEdges.length > 0
            ? `Internal relationships: ${innerEdges.slice(0, 6).map((edge) => edgeRelation(edge, nodeMap)).join("; ")}.`
            : "No internal relationships are recorded between its nodes."
        } ${inEdges.length + outEdges.length > 0 ? `Workspace dependencies: ${[...inEdges, ...outEdges].slice(0, 4).map((edge) => edgeRelation(edge, nodeMap)).join("; ")}.` : ""}`;
        return result({
          answer,
          queryType: "explain",
          nodeIds: [focus.id, ...children.map((node) => node.id)],
          edgeIds: [
            ...innerEdges.map((edge) => edge.id),
            ...inEdges.map((edge) => edge.id),
            ...outEdges.map((edge) => edge.id),
          ],
        });
      }
      const related = relatedEdges(expandCluster(focus, nodes), edges, "both");
      const parent = nodeMap.get(focus.parentId ?? "");
      const neighborIds = uniqueStrings(
        related.flatMap((edge) => [edge.sourceNodeId, edge.targetNodeId]),
      ).filter((id) => id !== focus.id);
      const relationshipText =
        related.length > 0
          ? `Connections: ${related.slice(0, 8).map((edge) => edgeRelation(edge, nodeMap)).join("; ")}${related.length > 8 ? "; …" : ""}.`
          : "No direct relationships are recorded for it.";
      const answer = `${focus.name} — ${GRAPH_NODE_TYPE_LABELS[focus.type]} in ${parent ? `the ${parent.name} workspace` : "this project"} (${STATUS_LABELS[focus.status].toLowerCase()}, source: ${PROVENANCE_LABELS[focus.provenance]}). ${focus.description} ${relationshipText}${others.length ? ` Other related nodes: ${others.map(nodeLabel).join(", ")}.` : ""}`;
      return result({
        answer,
        queryType: "explain",
        nodeIds: [focus.id, ...neighborIds, ...others.map((node) => node.id)],
        edgeIds: related.map((edge) => edge.id),
      });
    }
  }

  /* ---------- 10. Fallback search ---------- */

  const fallbackTokens = tokens.length > 0 ? tokens : queryTokens(prompt);
  const ranked = rankNodes(fallbackTokens, nodes);
  if (ranked.length > 0) {
    const top = ranked.slice(0, 4).map((entry) => entry.node);
    const topIds = new Set(top.map((node) => node.id));
    const links = edges.filter(
      (edge) =>
        edge.relationshipType !== "contains" &&
        (topIds.has(edge.sourceNodeId) || topIds.has(edge.targetNodeId)),
    );
    return result({
      answer: `Closest matches in this project: ${top.map(nodeLabel).join(", ")}. They are highlighted in the graph. Select a result to inspect it, or ask about a specific component, dependency, or change.`,
      queryType: "search",
      nodeIds: top.map((node) => node.id),
      edgeIds: links.map((edge) => edge.id),
    });
  }

  return result({
    answer: `I could not match “${shortText(prompt, 90)}” to nodes in this project. Try naming a component, table, endpoint, workspace, or decision.`,
    queryType: "none",
  });
}

/* ------------------------------------------------------------------ */
/* Request validation                                                  */
/* ------------------------------------------------------------------ */

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function safeString(value: unknown, max: number): string {
  return typeof value === "string" ? cleanText(value).slice(0, max) : "";
}

function safeEnum<T extends string>(value: unknown, allowed: T[], fallback: T): T {
  return typeof value === "string" && (allowed as string[]).includes(value)
    ? (value as T)
    : fallback;
}

export function normalizeQueryGraph(
  raw: unknown,
): { ok: true; graph: ProjectContextGraph } | { ok: false; message: string } {
  const data = asRecord(raw);
  if (!data) return { ok: false, message: "Send graph nodes and edges." };
  const rawNodes = data.nodes;
  const rawEdges = data.edges;
  if (!Array.isArray(rawNodes) || !Array.isArray(rawEdges)) {
    return { ok: false, message: "Send graph nodes and edges." };
  }
  if (rawNodes.length === 0) {
    return { ok: false, message: "The graph has no nodes." };
  }
  if (rawNodes.length > 500 || rawEdges.length > 1800) {
    return { ok: false, message: "The graph is too large for a query." };
  }

  const nodes: ContextNode[] = [];
  for (const entry of rawNodes) {
    const item = asRecord(entry);
    if (!item) continue;
    const id = safeString(item.id, 160);
    const name = safeString(item.name, 120);
    if (!id || !name) continue;
    const metadataRaw = asRecord(item.metadata);
    const metadata: Record<string, string> = {};
    if (metadataRaw) {
      for (const [key, value] of Object.entries(metadataRaw).slice(0, 10)) {
        if (typeof value === "string") metadata[key.slice(0, 40)] = value.slice(0, 160);
      }
    }
    const status = safeEnum(item.status, STATUSES, "confirmed");
    if (status === "proposed" || item.proposedAction) continue;
    nodes.push({
      id,
      projectId: safeString(item.projectId, 80) || "project",
      name,
      type: safeEnum(item.type, NODE_TYPES, "custom"),
      category: safeEnum(item.category, GRAPH_CATEGORIES, "architecture"),
      description: safeString(item.description, 500),
      status,
      parentId: typeof item.parentId === "string" ? item.parentId.slice(0, 160) : null,
      metadata,
      source: safeString(item.source, 120),
      provenance: safeEnum(item.provenance, PROVENANCES, "user"),
      createdAt: safeString(item.createdAt, 40),
      updatedAt: safeString(item.updatedAt, 40),
    });
  }
  if (nodes.length === 0) {
    return { ok: false, message: "The graph has no valid nodes." };
  }
  const nodeIds = new Set(nodes.map((node) => node.id));
  const edges: ContextEdge[] = [];
  for (const entry of rawEdges) {
    const item = asRecord(entry);
    if (!item) continue;
    const id = safeString(item.id, 260);
    const sourceNodeId = safeString(item.sourceNodeId, 160);
    const targetNodeId = safeString(item.targetNodeId, 160);
    if (!id || !nodeIds.has(sourceNodeId) || !nodeIds.has(targetNodeId)) continue;
    if (sourceNodeId === targetNodeId) continue;
    const status = safeEnum(item.status, STATUSES, "confirmed");
    if (status === "proposed" || item.proposedAction) continue;
    edges.push({
      id,
      projectId: safeString(item.projectId, 80) || "project",
      sourceNodeId,
      targetNodeId,
      relationshipType: safeEnum(item.relationshipType, RELATIONSHIPS, "relates-to"),
      description: safeString(item.description, 260),
      provenance: safeEnum(item.provenance, PROVENANCES, "user"),
      status,
    });
  }

  const clusters = Array.isArray(data.clusters)
    ? data.clusters
        .map((entry) => {
          const item = asRecord(entry);
          if (!item) return null;
          const id = safeString(item.id, 160);
          const name = safeString(item.name, 120);
          if (!id || !name) return null;
          return {
            id,
            name,
            category: safeEnum(item.category, GRAPH_CATEGORIES, "architecture"),
          };
        })
        .filter((entry): entry is { id: string; name: string; category: GraphCategory } => Boolean(entry))
        .slice(0, 60)
    : [];

  return {
    ok: true,
    graph: {
      projectId: safeString(data.projectId, 80) || "project",
      projectName: safeString(data.projectName, 120) || "Project",
      generatedAt: safeString(data.generatedAt, 40),
      nodes,
      edges,
      clusters,
      isEmpty: Boolean(data.isEmpty),
    },
  };
}
