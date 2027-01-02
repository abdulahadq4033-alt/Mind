import type { IconName } from "@/components/icon";
import { deriveSchema } from "@/lib/schema";
import type {
  CanvasEdge,
  CanvasNode,
  EndpointSpec,
  KeyValue,
  NodeType,
  Project,
  ProjectPlan,
  TableSpec,
} from "@/lib/types";

/* ------------------------------------------------------------------ */
/* Schema-driven workspace definitions (shared by server and client). */
/* These definitions are data, never executable code.                 */
/* ------------------------------------------------------------------ */

export const WORKSPACE_TYPES = [
  "architecture",
  "database",
  "apis",
  "auth",
  "security",
  "infrastructure",
  "documentation",
  "ai",
  "frontend",
  "testing",
  "integrations",
  "monitoring",
  "custom",
] as const;

export type WorkspaceType = (typeof WORKSPACE_TYPES)[number];

export const WORKSPACE_TYPE_META: Record<
  WorkspaceType,
  { label: string; icon: IconName }
> = {
  architecture: { label: "Architecture", icon: "layers" },
  database: { label: "Database", icon: "database" },
  apis: { label: "APIs", icon: "plug" },
  auth: { label: "Authentication", icon: "key" },
  security: { label: "Security", icon: "shield" },
  infrastructure: { label: "Infrastructure", icon: "cloud" },
  documentation: { label: "Documentation", icon: "book" },
  ai: { label: "AI / ML", icon: "spark" },
  frontend: { label: "Frontend", icon: "layout" },
  testing: { label: "Testing", icon: "check" },
  integrations: { label: "Integrations", icon: "link" },
  monitoring: { label: "Monitoring", icon: "eye" },
  custom: { label: "Custom", icon: "box" },
};

export const WORKSPACE_TYPE_LABELS = Object.fromEntries(
  WORKSPACE_TYPES.map((type) => [type, WORKSPACE_TYPE_META[type].label]),
) as Record<WorkspaceType, string>;

export const NODE_TYPE_VALUES: NodeType[] = [
  "frontend",
  "backend",
  "database",
  "auth",
  "api",
  "infra",
  "external",
  "ai",
];

export type WorkspaceSection = {
  id: string;
  title: string;
  body: string;
  items: string[];
};

export type WorkspaceService = {
  name: string;
  purpose: string;
  technology: string;
};

export type WorkspaceInitialData = {
  facts: KeyValue[];
  sections: WorkspaceSection[];
  services: WorkspaceService[];
  tasks: string[];
};

export type WorkspaceDefinition = {
  id: string;
  name: string;
  type: WorkspaceType;
  description: string;
  initialData: WorkspaceInitialData;
  requiredComponents: string[];
  dependencies: string[];
  relationships: string[];
  configuration: KeyValue[];
};

export type PlanningEngineInfo = {
  mode: "local" | "model";
  label: string;
  note: string;
  model?: string;
};

export type ResearchReference = {
  id: string;
  title: string;
  url: string;
  source: "github" | "docs";
  pattern: string;
  why: string;
  limitations: string[];
  verified: boolean;
  meta?: string;
};

export type PlanningResearch = {
  status: "live" | "none" | "unavailable";
  summary: string;
  queries: string[];
  references: ResearchReference[];
  checkedAt: string;
};

export type ProjectUnderstanding = {
  summary: string;
  coreFunctionality: string[];
  functional: string[];
  nonFunctional: string[];
  technologies: string[];
  data: string[];
  integrations: string[];
  security: string[];
  infrastructure: string[];
  scalability: string[];
  followUps: string[];
};

export type TechnologyChoice = {
  name: string;
  role: string;
  reason: string;
};

export type CrossWorkspaceDependency = {
  from: string;
  to: string;
  note: string;
};

export type ArchitecturePlan = {
  summary: string;
  nodes: CanvasNode[];
  edges: CanvasEdge[];
  tables: TableSpec[];
  endpoints: EndpointSpec[];
};

export type PlanningProposal = {
  id: string;
  name: string;
  description: string;
  category: string;
  understanding: ProjectUnderstanding;
  workspaces: WorkspaceDefinition[];
  architecture: ArchitecturePlan;
  dependencies: CrossWorkspaceDependency[];
  technologies: TechnologyChoice[];
  engine: PlanningEngineInfo;
  research: PlanningResearch;
  createdAt: string;
  lastChange?: string;
};

export type ProjectPlanning = {
  category: string;
  source: "scratch" | "ai";
  proposalId: string;
  engine: PlanningEngineInfo;
  research: PlanningResearch;
  understanding: ProjectUnderstanding;
  technologies: TechnologyChoice[];
  dependencies: CrossWorkspaceDependency[];
  architectureSummary: string;
  approvedAt: string;
  changeLog: string[];
};

/* ------------------------------------------------------------------ */
/* Small helpers                                                       */
/* ------------------------------------------------------------------ */

export function slugify(value: string, fallback = "workspace"): string {
  const slug = value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 32);
  return slug || fallback;
}

export function emptyInitialData(): WorkspaceInitialData {
  return { facts: [], sections: [], services: [], tasks: [] };
}

export function createBlankWorkspace(
  existingIds: string[],
  name = "New workspace",
  type: WorkspaceType = "custom",
): WorkspaceDefinition {
  const base = slugify(name);
  let id = base;
  let n = 2;
  while (existingIds.includes(id)) {
    id = `${base}-${n}`;
    n += 1;
  }
  return {
    id,
    name,
    type,
    description: "Describe what this workspace covers.",
    initialData: emptyInitialData(),
    requiredComponents: [],
    dependencies: [],
    relationships: [],
    configuration: [],
  };
}

export function buildPlanFromProposal(proposal: PlanningProposal): ProjectPlan {
  const find = (type: WorkspaceType) =>
    proposal.workspaces.find((workspace) => workspace.type === type);
  const security = find("security");
  const infrastructure = find("infrastructure");
  const docs = find("documentation");
  return {
    endpoints: proposal.architecture.endpoints,
    tables: proposal.architecture.tables,
    security: security
      ? security.initialData.facts.map((fact) => ({ label: fact.key, value: fact.value }))
      : [],
    infrastructure: infrastructure
      ? infrastructure.initialData.facts.map((fact) => ({ label: fact.key, value: fact.value }))
      : [],
    docs: docs
      ? docs.initialData.sections.map((section) => ({
          id: `doc-${section.id}`,
          title: section.title,
          body: section.body,
        }))
      : [],
  };
}

export function proposalFromProject(project: Project): PlanningProposal | null {
  const planning = project.planning;
  if (!planning || !project.workspaces || project.workspaces.length === 0) {
    return null;
  }
  return {
    id: planning.proposalId,
    name: project.name,
    description: project.description,
    category: planning.category,
    understanding: planning.understanding,
    workspaces: project.workspaces,
    architecture: {
      summary: planning.architectureSummary,
      nodes: project.items.filter(
        (item): item is CanvasNode => item.kind === "node",
      ),
      edges: project.edges,
      tables: project.plan.tables,
      endpoints: project.plan.endpoints,
    },
    dependencies: planning.dependencies,
    technologies: planning.technologies,
    engine: planning.engine,
    research: planning.research,
    createdAt: planning.approvedAt,
  };
}

export function applyRefinedProposal(
  project: Project,
  proposal: PlanningProposal,
  note: string,
): Project {
  const planning = project.planning;
  if (!planning) return project;
  const plan = buildPlanFromProposal(proposal);
  const sameTables =
    project.plan.tables.map((table) => table.name).join("|") ===
    plan.tables.map((table) => table.name).join("|");
  const schema = sameTables && project.schema ? project.schema : deriveSchema(plan);

  const nodes = proposal.architecture.nodes;
  const nodeIds = new Set(nodes.map((node) => node.id));
  const edges: CanvasEdge[] = [...proposal.architecture.edges];
  const edgeIds = new Set(edges.map((edge) => edge.id));
  for (const edge of project.edges) {
    if (!edgeIds.has(edge.id) && nodeIds.has(edge.from) && nodeIds.has(edge.to)) {
      edges.push(edge);
      edgeIds.add(edge.id);
    }
  }
  const nonNodeItems = project.items.filter((item) => item.kind !== "node");

  return {
    ...project,
    items: [...nodes, ...nonNodeItems],
    edges,
    plan,
    schema,
    workspaces: proposal.workspaces,
    planning: {
      ...planning,
      understanding: proposal.understanding,
      technologies: proposal.technologies,
      dependencies: proposal.dependencies,
      architectureSummary: proposal.architecture.summary,
      approvedAt: new Date().toISOString(),
      changeLog: [...planning.changeLog, note].slice(-20),
    },
  };
}

/* ------------------------------------------------------------------ */
/* Validation: every definition is checked before it is persisted.    */
/* ------------------------------------------------------------------ */

type Result<T> = { ok: true; value: T } | { ok: false; errors: string[] };

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function text(value: unknown, max = 2000): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function textList(value: unknown, maxItems = 40, maxLen = 400): string[] {
  if (!Array.isArray(value)) return [];
  const out: string[] = [];
  for (const entry of value) {
    if (typeof entry !== "string") continue;
    const clean = entry.trim().slice(0, maxLen);
    if (clean) out.push(clean);
    if (out.length >= maxItems) break;
  }
  return out;
}

function kvList(value: unknown, maxItems = 40): KeyValue[] {
  if (!Array.isArray(value)) return [];
  const out: KeyValue[] = [];
  for (const entry of value) {
    if (!isRecord(entry)) continue;
    const key = text(entry.key, 120);
    const val = text(entry.value, 1200);
    if (key) out.push({ key, value: val });
    if (out.length >= maxItems) break;
  }
  return out;
}

function number(value: unknown, fallback = 0): number {
  return typeof value === "number" && Number.isFinite(value)
    ? Math.round(value)
    : fallback;
}

function normalizeWorkspace(
  raw: unknown,
  index: number,
): Result<WorkspaceDefinition> {
  const errors: string[] = [];
  const label = `Workspace ${index + 1}`;
  if (!isRecord(raw)) return { ok: false, errors: [`${label} is not an object.`] };

  const type = text(raw.type, 40) as WorkspaceType;
  if (!WORKSPACE_TYPES.includes(type)) {
    errors.push(`${label} has an unknown type "${text(raw.type, 40)}".`);
  }
  const name = text(raw.name, 60);
  if (!name) errors.push(`${label} needs a name.`);
  const id = slugify(text(raw.id, 48) || name);
  const description = text(raw.description, 600);
  if (!description) errors.push(`${label} "${name || "Untitled"}" needs a description.`);

  const data = isRecord(raw.initialData) ? raw.initialData : {};
  const sections: WorkspaceSection[] = [];
  if (Array.isArray(data.sections)) {
    for (let i = 0; i < data.sections.length && sections.length < 24; i += 1) {
      const entry = data.sections[i];
      if (!isRecord(entry)) continue;
      const title = text(entry.title, 120);
      if (!title) continue;
      sections.push({
        id: slugify(text(entry.id, 48) || `${title}-${i}`, `section-${i + 1}`),
        title,
        body: text(entry.body, 4000),
        items: textList(entry.items, 20, 300),
      });
    }
  }
  const services: WorkspaceService[] = [];
  if (Array.isArray(data.services)) {
    for (const entry of data.services) {
      if (!isRecord(entry)) continue;
      const serviceName = text(entry.name, 120);
      if (!serviceName) continue;
      services.push({
        name: serviceName,
        purpose: text(entry.purpose, 600),
        technology: text(entry.technology, 160),
      });
      if (services.length >= 24) break;
    }
  }
  const initialData: WorkspaceInitialData = {
    facts: kvList(data.facts, 24),
    sections,
    services,
    tasks: textList(data.tasks, 24, 300),
  };

  if (errors.length > 0) return { ok: false, errors };
  return {
    ok: true,
    value: {
      id,
      name,
      type,
      description,
      initialData,
      requiredComponents: textList(raw.requiredComponents, 24, 120),
      dependencies: textList(raw.dependencies, 16, 48).map((dep) => slugify(dep)),
      relationships: textList(raw.relationships, 16, 300),
      configuration: kvList(raw.configuration, 24),
    },
  };
}

function normalizeUnderstanding(raw: unknown): ProjectUnderstanding {
  const data = isRecord(raw) ? raw : {};
  return {
    summary: text(data.summary, 2000),
    coreFunctionality: textList(data.coreFunctionality, 16, 300),
    functional: textList(data.functional, 24, 300),
    nonFunctional: textList(data.nonFunctional, 20, 300),
    technologies: textList(data.technologies, 24, 120),
    data: textList(data.data, 24, 300),
    integrations: textList(data.integrations, 20, 200),
    security: textList(data.security, 20, 300),
    infrastructure: textList(data.infrastructure, 20, 300),
    scalability: textList(data.scalability, 16, 300),
    followUps: textList(data.followUps, 4, 240),
  };
}

function normalizeNodes(raw: unknown): Result<CanvasNode[]> {
  if (!Array.isArray(raw)) return { ok: false, errors: ["Architecture components must be a list."] };
  if (raw.length === 0) return { ok: false, errors: ["Architecture needs at least one component."] };
  if (raw.length > 80) return { ok: false, errors: ["Architecture has too many components (max 80)."] };
  const nodes: CanvasNode[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < raw.length; i += 1) {
    const entry = raw[i];
    if (!isRecord(entry)) return { ok: false, errors: [`Component ${i + 1} is not an object.`] };
    const id = text(entry.id || entry.key, 48);
    const name = text(entry.name || entry.title, 80);
    const type = text(entry.type, 24) as NodeType;
    if (!id || seen.has(id)) return { ok: false, errors: [`Component ${i + 1} needs a unique id.`] };
    if (!name) return { ok: false, errors: [`Component ${i + 1} needs a name.`] };
    if (!NODE_TYPE_VALUES.includes(type)) {
      return { ok: false, errors: [`Component "${name}" has an unknown type.`] };
    }
    seen.add(id);
    nodes.push({
      id,
      kind: "node",
      type,
      name,
      description: text(entry.description || entry.summary, 500),
      x: number(entry.x, 60 + (i % 4) * 260),
      y: number(entry.y, 60 + Math.floor(i / 4) * 150),
      properties: kvList(entry.properties, 12),
      config: kvList(entry.config, 12),
    });
  }
  return { ok: true, value: nodes };
}

function normalizeEdges(raw: unknown, nodeIds: Set<string>): Result<CanvasEdge[]> {
  if (!Array.isArray(raw)) return { ok: true, value: [] };
  const edges: CanvasEdge[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < raw.length && edges.length < 120; i += 1) {
    const entry = raw[i];
    if (!isRecord(entry)) continue;
    const from = text(entry.from, 48);
    const to = text(entry.to, 48);
    if (!nodeIds.has(from) || !nodeIds.has(to) || from === to) {
      return { ok: false, errors: [`Connection ${i + 1} points to a missing component.`] };
    }
    let id = text(entry.id, 96) || `${from}-${to}`;
    if (seen.has(id)) id = `${id}-${i + 1}`;
    seen.add(id);
    const label = text(entry.label, 60);
    edges.push(label ? { id, from, to, label } : { id, from, to });
  }
  return { ok: true, value: edges };
}

function normalizeTables(raw: unknown): Result<TableSpec[]> {
  if (!Array.isArray(raw)) return { ok: true, value: [] };
  const tables: TableSpec[] = [];
  for (const entry of raw) {
    if (!isRecord(entry)) continue;
    const name = text(entry.name, 60);
    const columns = textList(entry.columns, 40, 60);
    if (!name || columns.length === 0) continue;
    tables.push({ name, columns });
    if (tables.length >= 30) break;
  }
  return { ok: true, value: tables };
}

function normalizeEndpoints(raw: unknown): Result<EndpointSpec[]> {
  if (!Array.isArray(raw)) return { ok: true, value: [] };
  const methods: EndpointSpec["method"][] = ["GET", "POST", "PATCH", "DELETE"];
  const endpoints: EndpointSpec[] = [];
  for (const entry of raw) {
    if (!isRecord(entry)) continue;
    const method = text(entry.method, 10).toUpperCase() as EndpointSpec["method"];
    const path = text(entry.path, 160);
    if (!methods.includes(method) || !path.startsWith("/")) continue;
    endpoints.push({ method, path, summary: text(entry.summary, 240) });
    if (endpoints.length >= 40) break;
  }
  return { ok: true, value: endpoints };
}

function normalizeResearch(raw: unknown): PlanningResearch {
  const data = isRecord(raw) ? raw : {};
  const statusRaw = text(data.status, 20);
  const status: PlanningResearch["status"] =
    statusRaw === "live" || statusRaw === "none" ? statusRaw : "unavailable";
  const references: ResearchReference[] = [];
  if (Array.isArray(data.references)) {
    for (const entry of data.references) {
      if (!isRecord(entry)) continue;
      const url = text(entry.url, 400);
      const title = text(entry.title, 200);
      if (!title || !/^https?:\/\//i.test(url)) continue;
      const source = text(entry.source, 20) === "docs" ? "docs" : "github";
      references.push({
        id: text(entry.id, 60) || `ref-${references.length + 1}`,
        title,
        url,
        source,
        pattern: text(entry.pattern, 300),
        why: text(entry.why, 400),
        limitations: textList(entry.limitations, 6, 240),
        verified: entry.verified === true,
        meta: text(entry.meta, 160),
      });
      if (references.length >= 12) break;
    }
  }
  return {
    status,
    summary: text(data.summary, 600),
    queries: textList(data.queries, 6, 160),
    references,
    checkedAt: text(data.checkedAt, 40) || new Date().toISOString(),
  };
}

function normalizeEngine(raw: unknown): PlanningEngineInfo {
  const data = isRecord(raw) ? raw : {};
  const mode = text(data.mode, 10) === "model" ? "model" : "local";
  const label = text(data.label, 160) || (mode === "model" ? "AI model planner" : "Local rule-based planner");
  const note =
    text(data.note, 400) ||
    (mode === "model"
      ? "A configured language model produced the plan structure."
      : "Built with a rule-based analyzer in this app. No language model was called.");
  const model = text(data.model, 80);
  return model ? { mode, label, note, model } : { mode, label, note };
}

export function validateProposal(raw: unknown): Result<PlanningProposal> {
  if (!isRecord(raw)) return { ok: false, errors: ["The proposal is not an object."] };
  const errors: string[] = [];

  const name = text(raw.name, 60);
  if (name.length < 2) errors.push("The project needs a name.");
  const description = text(raw.description, 600);
  const category = text(raw.category, 80) || "Software project";

  if (!Array.isArray(raw.workspaces) || raw.workspaces.length === 0) {
    return { ok: false, errors: ["The proposal needs at least one workspace."] };
  }
  if (raw.workspaces.length > 16) errors.push("The proposal has too many workspaces (max 16).");
  const workspaces: WorkspaceDefinition[] = [];
  const workspaceIds = new Set<string>();
  for (let i = 0; i < raw.workspaces.length; i += 1) {
    const parsed = normalizeWorkspace(raw.workspaces[i], i);
    if (!parsed.ok) {
      errors.push(...parsed.errors);
      continue;
    }
    if (workspaceIds.has(parsed.value.id)) {
      parsed.value.id = `${parsed.value.id}-${i + 1}`;
    }
    workspaceIds.add(parsed.value.id);
    workspaces.push(parsed.value);
  }
  if (workspaces.length > 0 && !workspaces.some((w) => w.type === "architecture")) {
    errors.push("The proposal needs an Architecture workspace.");
  }
  for (const workspace of workspaces) {
    workspace.dependencies = workspace.dependencies.filter((dep) =>
      workspaceIds.has(dep),
    );
    if (workspace.dependencies.includes(workspace.id)) {
      workspace.dependencies = workspace.dependencies.filter((dep) => dep !== workspace.id);
    }
  }

  const architectureRaw = isRecord(raw.architecture) ? raw.architecture : {};
  const nodesResult = normalizeNodes(architectureRaw.nodes);
  if (!nodesResult.ok) {
    errors.push(...nodesResult.errors);
    return { ok: false, errors };
  }
  const nodes = nodesResult.value;
  const nodeIds = new Set(nodes.map((node) => node.id));
  const edgesResult = normalizeEdges(architectureRaw.edges, nodeIds);
  if (!edgesResult.ok) {
    errors.push(...edgesResult.errors);
    return { ok: false, errors };
  }
  const tablesResult = normalizeTables(architectureRaw.tables);
  if (!tablesResult.ok) return { ok: false, errors: tablesResult.errors };
  const endpointsResult = normalizeEndpoints(architectureRaw.endpoints);
  if (!endpointsResult.ok) return { ok: false, errors: endpointsResult.errors };

  const technologies: TechnologyChoice[] = [];
  if (Array.isArray(raw.technologies)) {
    for (const entry of raw.technologies) {
      if (!isRecord(entry)) continue;
      const techName = text(entry.name, 80);
      if (!techName) continue;
      technologies.push({
        name: techName,
        role: text(entry.role, 120),
        reason: text(entry.reason, 300),
      });
      if (technologies.length >= 20) break;
    }
  }

  const dependencies: CrossWorkspaceDependency[] = [];
  if (Array.isArray(raw.dependencies)) {
    for (const entry of raw.dependencies) {
      if (!isRecord(entry)) continue;
      const from = text(entry.from, 48);
      const to = text(entry.to, 48);
      if (!workspaceIds.has(from) || !workspaceIds.has(to) || from === to) continue;
      dependencies.push({ from, to, note: text(entry.note, 240) });
      if (dependencies.length >= 40) break;
    }
  }

  if (errors.length > 0) return { ok: false, errors };

  return {
    ok: true,
    value: {
      id: text(raw.id, 64) || `proposal-${Date.now().toString(36)}`,
      name,
      description: description || "Architecture plan created with Mind.",
      category,
      understanding: normalizeUnderstanding(raw.understanding),
      workspaces,
      architecture: {
        summary: text(architectureRaw.summary, 2000),
        nodes,
        edges: edgesResult.value,
        tables: tablesResult.value,
        endpoints: endpointsResult.value,
      },
      dependencies,
      technologies,
      engine: normalizeEngine(raw.engine),
      research: normalizeResearch(raw.research),
      createdAt: text(raw.createdAt, 40) || new Date().toISOString(),
      ...(text(raw.lastChange, 400) ? { lastChange: text(raw.lastChange, 400) } : {}),
    },
  };
}
