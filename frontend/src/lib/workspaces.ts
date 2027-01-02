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

export type DetailedTechAlternative = {
  name: string;
  why_not_primary: string;
  tradeoffs: string[];
};

export type DetailedTechRecommendation = {
  id: string;
  category: string;
  name: string;
  role: string;
  purpose: string;
  why: string;
  advantages: string[];
  limitations: string[];
  alternatives: DetailedTechAlternative[];
  compatibility: string[];
  hosting_cost_implications: string;
  documentation_url?: string | null;
  confidence: string;
  uncertainty_note?: string | null;
  status: string;
  replacement_name?: string | null;
  replaced_from?: string | null;
};

export type DetailedPlanRoadmapPhase = {
  id: string;
  name: string;
  objective: string;
  tasks: string[];
  dependencies: string[];
  deliverables: string[];
  acceptance_criteria: string[];
  risks: string[];
};

export type DetailedPlanTask = {
  id: string;
  title: string;
  description: string;
  category: string;
  dependencies: string[];
  priority: string;
  complexity: string;
  expected_output: string;
  completion_criteria: string[];
  phase_id?: string | null;
};

export type DetailedPlanDecision = {
  id: string;
  title: string;
  category: string;
  decision: string;
  rationale: string;
  alternatives_considered: string[];
  status: string;
};

export type DetailedPlanRisk = {
  id: string;
  title: string;
  description: string;
  severity: string;
  category: string;
  mitigation: string;
};

export type DetailedPlanQuestion = {
  question: string;
  why_it_matters: string;
  default_assumption?: string | null;
};

export type DetailedPlan = {
  id: string;
  name: string;
  description: string;
  category: string;
  application_type: string;
  intent: string;
  overview: {
    objective: string;
    problem: string;
    target_users: string[];
    core_functionality: string[];
    expected_outcome: string;
  };
  functional_requirements: Array<{
    id: string;
    title: string;
    description: string;
    priority: string;
    source: string;
    acceptance_criteria: string[];
    feature?: string | null;
  }>;
  non_functional_requirements: Array<{
    id: string;
    category: string;
    requirement: string;
    rationale: string;
    priority: string;
    source: string;
  }>;
  features: string[];
  user_roles: Array<{ name: string; description: string; goals: string[] }>;
  constraints: string[];
  complexity: { level: string; score: number; reasons: string[] };
  architecture_requirements: string[];
  architecture: {
    summary: string;
    nodes: Array<Record<string, unknown>>;
    edges: Array<{ source: string; target: string; type?: string }>;
  };
  database: {
    entities: Array<{
      name: string;
      purpose: string;
      columns: Array<{
        name: string;
        type: string;
        nullable?: boolean;
        primary_key?: boolean;
        unique?: boolean;
        note?: string;
      }>;
      relationships: string[];
      indexes: string[];
      constraints: string[];
    }>;
    relationships: string[];
    notes: string[];
  };
  api_plan: {
    style: string;
    endpoints: Array<{ method: string; path: string; purpose: string; auth?: string }>;
    notes: string[];
  };
  roadmap: DetailedPlanRoadmapPhase[];
  tasks: DetailedPlanTask[];
  decisions: DetailedPlanDecision[];
  risks: DetailedPlanRisk[];
  assumptions: Array<{ text: string; reason: string }>;
  open_questions: DetailedPlanQuestion[];
  ambiguity: {
    missing_information: string[];
    follow_up_questions: DetailedPlanQuestion[];
    assumptions: Array<{ text: string; reason: string }>;
  };
  tech_stack: {
    recommendations: DetailedTechRecommendation[];
    compatibility: { compatible: boolean; issues: string[]; notes: string[] };
    decision_history: Array<Record<string, unknown>>;
  };
  validation: {
    valid: boolean;
    issues: Array<{ code: string; severity: string; message: string; field?: string | null }>;
    checks_run: string[];
  };
  generation_metadata: {
    engine: string;
    provider?: string | null;
    model?: string | null;
    fallback_reason?: string | null;
  };
  workspace_definition?: {
    name: string;
    category: string;
    navigation: string[];
    agent_responsibilities: string[];
    integration_requirements: string[];
    tasks: string[];
  };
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
  plan?: DetailedPlan;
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
  plan?: DetailedPlan;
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
    ...(planning.plan ? { plan: planning.plan } : {}),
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
      ...(proposal.plan ? { plan: proposal.plan } : {}),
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

function recordList<T>(
  raw: unknown,
  map: (entry: Record<string, unknown>, index: number) => T | null,
  max = 80,
): T[] {
  if (!Array.isArray(raw)) return [];
  const out: T[] = [];
  for (let i = 0; i < raw.length && out.length < max; i += 1) {
    if (!isRecord(raw[i])) continue;
    const mapped = map(raw[i], i);
    if (mapped !== null) out.push(mapped);
  }
  return out;
}

function bool(value: unknown): boolean {
  return value === true;
}

function planQuestion(entry: Record<string, unknown>): DetailedPlanQuestion | null {
  const question = text(entry.question, 500);
  if (!question) return null;
  const fallback = text(entry.default_assumption, 500);
  return {
    question,
    why_it_matters: text(entry.why_it_matters, 500),
    ...(fallback ? { default_assumption: fallback } : {}),
  };
}

function normalizeDetailedPlan(raw: unknown): DetailedPlan | undefined {
  if (!isRecord(raw)) return undefined;
  const overview = isRecord(raw.overview) ? raw.overview : {};
  const complexity = isRecord(raw.complexity) ? raw.complexity : {};
  const architecture = isRecord(raw.architecture) ? raw.architecture : {};
  const database = isRecord(raw.database) ? raw.database : {};
  const apiPlan = isRecord(raw.api_plan) ? raw.api_plan : {};
  const ambiguity = isRecord(raw.ambiguity) ? raw.ambiguity : {};
  const techStack = isRecord(raw.tech_stack) ? raw.tech_stack : {};
  const compatibility = isRecord(techStack.compatibility) ? techStack.compatibility : {};
  const validation = isRecord(raw.validation) ? raw.validation : {};
  const metadata = isRecord(raw.generation_metadata) ? raw.generation_metadata : {};
  const workspace = isRecord(raw.workspace_definition) ? raw.workspace_definition : {};
  const assumptions = recordList<{ text: string; reason: string }>(
    raw.assumptions,
    (entry) => {
      const value = text(entry.text, 600);
      return value ? { text: value, reason: text(entry.reason, 400) } : null;
    },
    20,
  );
  const openQuestions = recordList(raw.open_questions, planQuestion, 10);
  const nodes = Array.isArray(architecture.nodes)
    ? architecture.nodes.filter(isRecord)
    : [];
  const edges = recordList<{ source: string; target: string; type?: string }>(
    architecture.edges,
    (entry) => {
      const source = text(entry.source, 80);
      const target = text(entry.target, 80);
      if (!source || !target) return null;
      const type = text(entry.type, 60);
      return type ? { source, target, type } : { source, target };
    },
    120,
  );
  return {
    id: text(raw.id, 80) || `plan-${Date.now().toString(36)}`,
    name: text(raw.name, 200),
    description: text(raw.description, 2000),
    category: text(raw.category, 80),
    application_type: text(raw.application_type, 160),
    intent: text(raw.intent, 120) || "build_application",
    overview: {
      objective: text(overview.objective, 1500),
      problem: text(overview.problem, 1500),
      target_users: textList(overview.target_users, 20, 300),
      core_functionality: textList(overview.core_functionality, 30, 400),
      expected_outcome: text(overview.expected_outcome, 1500),
    },
    functional_requirements: recordList(
      raw.functional_requirements,
      (entry, index) => {
        const title = text(entry.title, 240);
        if (!title) return null;
        const feature = text(entry.feature, 200);
        return {
          id: text(entry.id, 40) || `fr-${index + 1}`,
          title,
          description: text(entry.description, 1000),
          priority: text(entry.priority, 20) || "P1",
          source: text(entry.source, 30) || "assumed",
          acceptance_criteria: textList(entry.acceptance_criteria, 12, 400),
          ...(feature ? { feature } : {}),
        };
      },
      40,
    ),
    non_functional_requirements: recordList(
      raw.non_functional_requirements,
      (entry, index) => {
        const requirement = text(entry.requirement, 800);
        if (!requirement) return null;
        return {
          id: text(entry.id, 40) || `nfr-${index + 1}`,
          category: text(entry.category, 80),
          requirement,
          rationale: text(entry.rationale, 600),
          priority: text(entry.priority, 20) || "P1",
          source: text(entry.source, 30) || "assumed",
        };
      },
      30,
    ),
    features: textList(raw.features, 40, 300),
    user_roles: recordList(
      raw.user_roles,
      (entry) => {
        const roleName = text(entry.name, 120);
        if (!roleName) return null;
        return {
          name: roleName,
          description: text(entry.description, 600),
          goals: textList(entry.goals, 10, 300),
        };
      },
      15,
    ),
    constraints: textList(raw.constraints, 25, 400),
    complexity: {
      level: text(complexity.level, 30) || "medium",
      score: number(complexity.score, 0),
      reasons: textList(complexity.reasons, 12, 400),
    },
    architecture_requirements: textList(raw.architecture_requirements, 25, 400),
    architecture: {
      summary: text(architecture.summary, 2000),
      nodes,
      edges,
    },
    database: {
      entities: recordList(
        database.entities,
        (entry) => {
          const entityName = text(entry.name, 80);
          if (!entityName) return null;
          return {
            name: entityName,
            purpose: text(entry.purpose, 500),
            columns: recordList(
              entry.columns,
              (column) => {
                const columnName = text(column.name, 80);
                if (!columnName) return null;
                return {
                  name: columnName,
                  type: text(column.type, 80),
                  nullable: bool(column.nullable),
                  primary_key: bool(column.primary_key),
                  unique: bool(column.unique),
                  note: text(column.note, 200),
                };
              },
              40,
            ),
            relationships: textList(entry.relationships, 15, 300),
            indexes: textList(entry.indexes, 15, 200),
            constraints: textList(entry.constraints, 15, 200),
          };
        },
        40,
      ),
      relationships: textList(database.relationships, 30, 300),
      notes: textList(database.notes, 15, 400),
    },
    api_plan: {
      style: text(apiPlan.style, 60) || "REST",
      endpoints: recordList(
        apiPlan.endpoints,
        (entry) => {
          const path = text(entry.path, 200);
          if (!path.startsWith("/")) return null;
          return {
            method: text(entry.method, 10).toUpperCase() || "GET",
            path,
            purpose: text(entry.purpose, 400),
            auth: text(entry.auth, 100),
          };
        },
        60,
      ),
      notes: textList(apiPlan.notes, 15, 400),
    },
    roadmap: recordList(
      raw.roadmap,
      (entry, index) => {
        const phaseName = text(entry.name, 160);
        if (!phaseName) return null;
        return {
          id: text(entry.id, 40) || `phase-${index + 1}`,
          name: phaseName,
          objective: text(entry.objective, 800),
          tasks: textList(entry.tasks, 20, 300),
          dependencies: textList(entry.dependencies, 10, 60),
          deliverables: textList(entry.deliverables, 15, 300),
          acceptance_criteria: textList(entry.acceptance_criteria, 15, 400),
          risks: textList(entry.risks, 10, 300),
        };
      },
      15,
    ),
    tasks: recordList(
      raw.tasks,
      (entry, index) => {
        const title = text(entry.title, 240);
        if (!title) return null;
        return {
          id: text(entry.id, 40) || `task-${index + 1}`,
          title,
          description: text(entry.description, 1000),
          category: text(entry.category, 80),
          dependencies: textList(entry.dependencies, 15, 60),
          priority: text(entry.priority, 20) || "P1",
          complexity: text(entry.complexity, 30) || "medium",
          expected_output: text(entry.expected_output, 500),
          completion_criteria: textList(entry.completion_criteria, 12, 400),
          ...(text(entry.phase_id, 40) ? { phase_id: text(entry.phase_id, 40) } : {}),
        };
      },
      80,
    ),
    decisions: recordList(
      raw.decisions,
      (entry, index) => {
        const title = text(entry.title, 240);
        if (!title) return null;
        return {
          id: text(entry.id, 40) || `decision-${index + 1}`,
          title,
          category: text(entry.category, 80),
          decision: text(entry.decision, 800),
          rationale: text(entry.rationale, 1000),
          alternatives_considered: textList(entry.alternatives_considered, 12, 200),
          status: text(entry.status, 40) || "proposed",
        };
      },
      40,
    ),
    risks: recordList(
      raw.risks,
      (entry, index) => {
        const title = text(entry.title, 240);
        if (!title) return null;
        return {
          id: text(entry.id, 40) || `risk-${index + 1}`,
          title,
          description: text(entry.description, 800),
          severity: text(entry.severity, 30) || "warning",
          category: text(entry.category, 80) || "technical",
          mitigation: text(entry.mitigation, 800),
        };
      },
      25,
    ),
    assumptions,
    open_questions: openQuestions,
    ambiguity: {
      missing_information: textList(ambiguity.missing_information, 15, 300),
      follow_up_questions: recordList(ambiguity.follow_up_questions, planQuestion, 10),
      assumptions: recordList(
        ambiguity.assumptions,
        (entry) => {
          const value = text(entry.text, 600);
          return value ? { text: value, reason: text(entry.reason, 400) } : null;
        },
        20,
      ),
    },
    tech_stack: {
      recommendations: recordList(
        techStack.recommendations,
        (entry, index) => {
          const techName = text(entry.name, 120);
          if (!techName) return null;
          return {
            id: text(entry.id, 80) || `tech-${index + 1}`,
            category: text(entry.category, 60),
            name: techName,
            role: text(entry.role, 120),
            purpose: text(entry.purpose, 600),
            why: text(entry.why, 1200),
            advantages: textList(entry.advantages, 15, 300),
            limitations: textList(entry.limitations, 15, 300),
            alternatives: recordList(
              entry.alternatives,
              (alt) => {
                const altName = text(alt.name, 120);
                if (!altName) return null;
                return {
                  name: altName,
                  why_not_primary: text(alt.why_not_primary, 600),
                  tradeoffs: textList(alt.tradeoffs, 8, 300),
                };
              },
              10,
            ),
            compatibility: textList(entry.compatibility, 10, 300),
            hosting_cost_implications: text(entry.hosting_cost_implications, 800),
            documentation_url: text(entry.documentation_url, 400) || null,
            confidence: text(entry.confidence, 20) || "medium",
            uncertainty_note: text(entry.uncertainty_note, 500) || null,
            status: text(entry.status, 30) || "recommended",
            replacement_name: text(entry.replacement_name, 120) || null,
            replaced_from: text(entry.replaced_from, 120) || null,
          };
        },
        40,
      ),
      compatibility: {
        compatible: compatibility.compatible !== false,
        issues: textList(compatibility.issues, 20, 500),
        notes: textList(compatibility.notes, 20, 500),
      },
      decision_history: Array.isArray(techStack.decision_history)
        ? (techStack.decision_history
            .filter(isRecord)
            .slice(0, 40) as Array<Record<string, unknown>>)
        : [],
    },
    validation: {
      valid: validation.valid !== false,
      issues: recordList(
        validation.issues,
        (entry) => {
          const message = text(entry.message, 600);
          if (!message) return null;
          return {
            code: text(entry.code, 80),
            severity: text(entry.severity, 30) || "warning",
            message,
            ...(text(entry.field, 80) ? { field: text(entry.field, 80) } : {}),
          };
        },
        30,
      ),
      checks_run: textList(validation.checks_run, 30, 120),
    },
    generation_metadata: {
      engine: text(metadata.engine, 30) === "model" ? "model" : "deterministic",
      provider: text(metadata.provider, 80) || null,
      model: text(metadata.model, 160) || null,
      fallback_reason: text(metadata.fallback_reason, 600) || null,
    },
    ...(text(raw.workspace_definition, 1) || Object.keys(workspace).length > 0
      ? {
          workspace_definition: {
            name: text(workspace.name, 200),
            category: text(workspace.category, 80),
            navigation: textList(workspace.navigation, 30, 120),
            agent_responsibilities: textList(workspace.agent_responsibilities, 30, 300),
            integration_requirements: textList(workspace.integration_requirements, 30, 300),
            tasks: textList(workspace.tasks, 60, 300),
          },
        }
      : {}),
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
      ...(normalizeDetailedPlan(raw.plan)
        ? { plan: normalizeDetailedPlan(raw.plan) }
        : {}),
    },
  };
}
