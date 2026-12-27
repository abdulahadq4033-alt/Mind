import type { CanvasEdge, CanvasNode, EndpointSpec, TableSpec } from "@/lib/types";
import type {
  PlanningEngineInfo,
  PlanningProposal,
  ProjectUnderstanding,
  TechnologyChoice,
} from "@/lib/workspaces";
import { validateProposal } from "@/lib/workspaces";
import { deriveName, pickBlueprint } from "@/lib/planning/blueprints";
import {
  buildWorkspaces,
  dependencyList,
  type Blueprint,
  type NodeSeed,
} from "@/lib/planning/blueprint-types";

/* ------------------------------------------------------------------ */
/* Optional model configuration (server only).                         */
/* ------------------------------------------------------------------ */

export type ModelConfig = { apiKey: string; baseUrl: string; model: string };

export function modelConfig(): ModelConfig | null {
  const apiKey = (process.env.MIND_PLANNING_API_KEY ?? "").trim();
  if (!apiKey) return null;
  const baseUrl = (
    process.env.MIND_PLANNING_BASE_URL?.trim() || "https://api.openai.com/v1"
  ).replace(/\/+$/, "");
  const model = process.env.MIND_PLANNING_MODEL?.trim() || "gpt-4o-mini";
  return { apiKey, baseUrl, model };
}

export function localEngineInfo(): PlanningEngineInfo {
  return {
    mode: "local",
    label: "Local rule-based planner",
    note: "No AI model is connected. This planner uses rules to read your idea and writes a deterministic plan. You can review and edit every part before creation.",
  };
}

export function modelEngineInfo(model: string): PlanningEngineInfo {
  return {
    mode: "model",
    label: `AI model planner (${model})`,
    note: "A configured language model wrote the plan structure. Sources still come from the server's live research check.",
    model,
  };
}

export type PlanningStatus = {
  mode: "local" | "model";
  label: string;
  note: string;
  research: string;
  model?: string;
};

export function getPlanningStatus(): PlanningStatus {
  const config = modelConfig();
  if (config) {
    const engine = modelEngineInfo(config.model);
    return {
      mode: "model",
      label: engine.label,
      note: engine.note,
      research: "Live GitHub Search API and verified official docs",
      model: config.model,
    };
  }
  return {
    mode: "local",
    label: localEngineInfo().label,
    note: localEngineInfo().note,
    research: "Live GitHub Search API and verified official docs",
  };
}

/* ------------------------------------------------------------------ */
/* Understanding                                                       */
/* ------------------------------------------------------------------ */

const FEATURE_RULES: Array<[RegExp, string]> = [
  [/\b(?:log ?in|sign ?in|sign ?up|accounts?|registration|auth)\b/, "User accounts and sign-in"],
  [/payments?|checkout|\bpay\b|stripe|billing|subscriptions?|invoices?/, "Payments or subscription billing"],
  [/\b(?:uploads?|images?|photos?|files?|videos?|media|attachments?)\b/, "File or media uploads"],
  [/\b(?:search|filters?|browse|browsing)\b/, "Search and filtering"],
  [/notifications?|email alert|reminders?|\bnotify\b/, "Email or in-app notifications"],
  [/real[- ]?time|live update|live cursors|multiplayer/, "Live shared updates"],
  [/dashboard|analytics|reports?|metrics?|insights?/, "Dashboard with reporting"],
  [/\b(?:admin|moderation|back ?office)\b/, "Admin and moderation tools"],
  [/\b(?:mobile|ios|android|phones?)\b/, "Responsive mobile experience"],
  [/multi[- ]?tenant|organi[sz]ation|\bteam\b|workspace|invite/, "Teams or organizations with isolated data"],
  [/\b(?:apis?|webhooks?|integrations?|third[- ]party)\b/, "Public or partner API access"],
  [/schedule|booking|calendar|appointment/, "Scheduling and calendar flows"],
  [/rag|retrieval|citation|cite|cite sources|grounded/, "Grounded answers with citations"],
  [/chat|assistant|conversation|prompt|summari[sz]|llm/, "AI-assisted answers or summaries"],
];

const COMPLIANCE_RULES: Array<[RegExp, string]> = [
  [/hipaa|\bphi\b|patient|clinical/, "Role-based access and audit logging for protected health data"],
  [/gdpr|privacy|personal data/, "Data export and deletion requests for user data"],
  [/pci|card data/, "Keep card data with a payment provider to limit PCI scope"],
  [/soc ?2|audit trail|audit log/, "Audit trail for sensitive actions"],
];

const NFR_RULES: Array<[RegExp, string]> = [
  [/accessible|accessibility|a11y|wcag/, "Meet WCAG 2.2 AA accessibility"],
  [/gdpr|privacy/, "Support data export and deletion requests"],
  [/hipaa|\bphi\b/, "Audit access to protected data"],
  [/offline|weak connection|slow network/, "Handle weak connections gracefully"],
  [/fast|sub[- ]?second|performance|low latency/, "Keep key actions fast under load"],
  [/high traffic|millions?|thousands? of users|scale/, "Handle growth in traffic without redesign"],
];

const SCIENCE_MENTIONS: Array<[RegExp, string]> = [
  [/\bstripe\b/, "Stripe"],
  [/\bresend\b/, "Resend"],
  [/\bsendgrid\b/, "SendGrid"],
  [/\bslack\b/, "Slack"],
  [/\bgithub\b/, "GitHub"],
  [/\bgoogle\b/, "Google"],
  [/\bopenai\b|\bgpt\b/, "OpenAI API"],
  [/\bauth0\b/, "Auth0"],
  [/\btwilio\b/, "Twilio"],
  [/\bshopify\b/, "Shopify"],
];

const TECH_MENTIONS: Array<[RegExp, TechnologyChoice]> = [
  [/supabase/, { name: "Supabase", role: "Backend platform", reason: "You mentioned Supabase; it can cover database, auth, and storage." }],
  [/firebase/, { name: "Firebase", role: "Backend platform", reason: "You mentioned Firebase; it can cover data, auth, and hosting." }],
  [/stripe/, { name: "Stripe", role: "Payments", reason: "You mentioned Stripe; hosted checkout keeps card data off your servers." }],
  [/openai|\bgpt\b|llm/, { name: "OpenAI API", role: "Language model", reason: "You mentioned a model provider; keep it behind an adapter so it can be swapped." }],
  [/react native|ios app|android app|mobile app/, { name: "React Native", role: "Mobile client", reason: "You mentioned a mobile app; one React codebase can serve iOS and Android." }],
  [/django|python/, { name: "Django", role: "Backend framework", reason: "You mentioned Python; Django gives an admin, ORM, and clear app structure." }],
  [/mongo/, { name: "MongoDB", role: "Document store", reason: "You mentioned MongoDB; use it where flexible documents fit better than tables." }],
  [/aws|amazon web services/, { name: "AWS", role: "Cloud hosting", reason: "You mentioned AWS; managed compute, storage, and queues are available." }],
  [/kubernetes|\bk8s\b/, { name: "Kubernetes", role: "Orchestration", reason: "You mentioned Kubernetes; adopt it when you need portable, multi-service scaling." }],
  [/next\.?js/, { name: "Next.js", role: "Framework", reason: "You mentioned Next.js; one codebase can hold pages and API routes." }],
];

function unique(values: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const value of values) {
    const key = value.trim().toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(value.trim());
  }
  return out;
}

function buildUnderstanding(prompt: string, blueprint: Blueprint): ProjectUnderstanding {
  const clean = prompt.replace(/\s+/g, " ").trim();
  const lower = clean.toLowerCase();
  const words = clean.split(/\s+/).filter(Boolean);
  const extras = FEATURE_RULES.filter(([pattern]) => pattern.test(lower)).map(
    ([, label]) => label,
  );
  const compliance = COMPLIANCE_RULES.filter(([pattern]) => pattern.test(lower)).map(
    ([, label]) => label,
  );
  const extraNfr = NFR_RULES.filter(([pattern]) => pattern.test(lower)).map(
    ([, label]) => label,
  );
  const mentionedIntegrations = SCIENCE_MENTIONS.filter(([pattern]) =>
    pattern.test(lower),
  ).map(([, label]) => label);

  const mentionedTech = TECH_MENTIONS.filter(([pattern]) => pattern.test(lower)).map(
    ([, choice]) => choice,
  );

  const infraWorkspace = blueprint.workspaceSeeds.find((seed) => seed.type === "infrastructure");
  const integrationWorkspaces = blueprint.workspaceSeeds.filter(
    (seed) => seed.type === "integrations",
  );
  const integrations = unique([
    ...blueprint.nodes.filter((node) => node.type === "external").map((node) => node.name),
    ...integrationWorkspaces.flatMap((seed) => (seed.services ?? []).map(([name]) => name)),
    ...mentionedIntegrations,
  ]).slice(0, 8);
  const infrastructure = (infraWorkspace?.facts ?? [])
    .slice(0, 5)
    .map(([key, value]) => `${key}: ${value}`);

  const followUps = blueprint.followUps
    .filter((followUp) => !followUp.missing.test(lower))
    .map((followUp) => followUp.question);
  if (words.length < 8 && followUps.length < 2) {
    followUps.unshift("What is the main action a user should complete in the product?");
  }

  return {
    summary:
      clean.length > 260 ? `${clean.slice(0, 257).trimEnd()}…` : clean,
    coreFunctionality: blueprint.core,
    functional: unique([...extras, ...blueprint.core.slice(0, 2)]),
    nonFunctional: unique([...blueprint.nonFunctional, ...extraNfr]),
    technologies: unique([
      ...blueprint.technologies.map((tech) => tech.name),
      ...mentionedTech.map((tech) => tech.name),
    ]),
    data: blueprint.tables
      .slice(0, 8)
      .map((table) => `${table.name} (${table.columns.slice(0, 5).join(", ")})`),
    integrations,
    security: unique([...blueprint.security, ...compliance]),
    infrastructure,
    scalability: blueprint.scalability,
    followUps: unique(followUps).slice(0, 3),
  };
}

function chooseTechnologies(blueprint: Blueprint, prompt: string): TechnologyChoice[] {
  const lower = prompt.toLowerCase();
  const list = [...blueprint.technologies];
  for (const [pattern, choice] of TECH_MENTIONS) {
    if (!pattern.test(lower)) continue;
    if (list.some((item) => item.name.toLowerCase() === choice.name.toLowerCase())) continue;
    list.push(choice);
    if (list.length >= 9) break;
  }
  return list;
}

/* ------------------------------------------------------------------ */
/* Architecture layout                                                 */
/* ------------------------------------------------------------------ */

function layoutArchitecture(
  seeds: NodeSeed[],
  edges: Array<[string, string, string?]>,
): { nodes: CanvasNode[]; edges: CanvasEdge[] } {
  const incoming = new Map<string, string[]>();
  const outgoing = new Map<string, string[]>();
  for (const seed of seeds) {
    incoming.set(seed.id, []);
    outgoing.set(seed.id, []);
  }
  for (const [from, to] of edges) {
    if (!incoming.has(to) || !outgoing.has(from)) continue;
    incoming.get(to)!.push(from);
    outgoing.get(from)!.push(to);
  }
  const layer = new Map<string, number>();
  for (const seed of seeds) {
    if (incoming.get(seed.id)!.length === 0) layer.set(seed.id, 0);
  }
  for (let pass = 0; pass < 12; pass += 1) {
    let changed = false;
    for (const seed of seeds) {
      const parents = incoming.get(seed.id)!;
      if (parents.length === 0) continue;
      const known = parents.filter((parent) => layer.has(parent));
      if (known.length === 0) continue;
      const next = Math.min(8, Math.max(...known.map((parent) => layer.get(parent)!)) + 1);
      const current = layer.get(seed.id);
      if (current === undefined || next > current) {
        layer.set(seed.id, next);
        changed = true;
      }
    }
    if (!changed) break;
  }
  for (const seed of seeds) {
    if (!layer.has(seed.id)) layer.set(seed.id, 0);
  }

  const grouped = new Map<number, NodeSeed[]>();
  for (const seed of seeds) {
    const level = layer.get(seed.id)!;
    const group = grouped.get(level) ?? [];
    group.push(seed);
    grouped.set(level, group);
  }
  const nodes: CanvasNode[] = [];
  for (const level of [...grouped.keys()].sort((a, b) => a - b)) {
    const group = grouped.get(level)!;
    group.forEach((seed, index) => {
      nodes.push({
        id: seed.id,
        kind: "node",
        type: seed.type,
        name: seed.name,
        description: seed.description,
        x: 40 + level * 272,
        y: 48 + index * 150,
        properties: seed.properties.map(([key, value]) => ({ key, value })),
        config: [],
      });
    });
  }

  const canvasEdges: CanvasEdge[] = [];
  const seenEdges = new Set<string>();
  for (const [from, to, label] of edges) {
    if (!incoming.has(to) || !outgoing.has(from) || from === to) continue;
    let id = `${from}-${to}`;
    let n = 2;
    while (seenEdges.has(id)) {
      id = `${from}-${to}-${n}`;
      n += 1;
    }
    seenEdges.add(id);
    canvasEdges.push(label ? { id, from, to, label } : { id, from, to });
  }
  return { nodes, edges: canvasEdges };
}

/* ------------------------------------------------------------------ */
/* Plan preparation                                                    */
/* ------------------------------------------------------------------ */

function newId(prefix: string): string {
  const random =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10);
  return `${prefix}-${random}`;
}

export function preparePlan(
  prompt: string,
  nameInput?: string,
): { blueprint: Blueprint; proposal: PlanningProposal } {
  const blueprint = pickBlueprint(prompt);
  const understanding = buildUnderstanding(prompt, blueprint);
  const givenName = (nameInput ?? "").replace(/\s+/g, " ").trim().slice(0, 48);
  const name = givenName.length >= 2 ? givenName : deriveName(prompt, blueprint);
  const workspaces = buildWorkspaces(blueprint.workspaceSeeds);
  const architecture = layoutArchitecture(blueprint.nodes, blueprint.edges);
  const technologies = chooseTechnologies(blueprint, prompt);
  understanding.technologies = unique([
    ...understanding.technologies,
    ...technologies.map((technology) => technology.name),
  ]);

  const tables: TableSpec[] = blueprint.tables.map((table) => ({
    name: table.name,
    columns: [...table.columns],
  }));
  const endpoints: EndpointSpec[] = blueprint.endpoints.map((endpoint) => ({
    method: endpoint.method,
    path: endpoint.path,
    summary: endpoint.summary,
  }));

  const proposal: PlanningProposal = {
    id: newId("proposal"),
    name,
    description: blueprint.pitch,
    category: blueprint.label,
    understanding,
    workspaces,
    architecture: {
      summary: blueprint.pitch,
      nodes: architecture.nodes,
      edges: architecture.edges,
      tables,
      endpoints,
    },
    dependencies: dependencyList(workspaces),
    technologies,
    engine: localEngineInfo(),
    research: {
      status: "unavailable",
      summary: "Research has not run yet.",
      queries: blueprint.researchQueries,
      references: [],
      checkedAt: new Date().toISOString(),
    },
    createdAt: new Date().toISOString(),
  };

  return { blueprint, proposal };
}

export function checkedProposal(raw: unknown): PlanningProposal | null {
  const checked = validateProposal(raw);
  return checked.ok ? checked.value : null;
}
