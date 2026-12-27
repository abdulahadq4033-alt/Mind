import { makeId } from "@/lib/seed";
import type { Project } from "@/lib/types";
import type { DesignRecord } from "@/lib/design/types";

/* ------------------------------------------------------------------ */
/* UI/UX User Flow & Interaction Graph                                 */
/* Separate from the Project Context Graph: this model describes user  */
/* journeys, pages, UI states and transitions. Shared entity          */
/* references (route, component, API, auth service) link the two.      */
/* The renderer (SVG editor in the Design Importer workspace) reads    */
/* these plain data structures only. Directed cycles are allowed.      */
/* ------------------------------------------------------------------ */

export type FlowNodeCategory =
  | "page"
  | "loading"
  | "error"
  | "success"
  | "modal"
  | "dropdown"
  | "form"
  | "empty"
  | "auth"
  | "notification"
  | "responsive"
  | "custom";

export type FlowTransitionType =
  | "navigate"
  | "click"
  | "submit"
  | "redirect"
  | "conditional"
  | "auth"
  | "api"
  | "retry"
  | "back"
  | "modal-open"
  | "modal-close"
  | "timed"
  | "error"
  | "fallback";

export type FlowProvenance = "discovered" | "imported" | "inferred" | "manual";
export type FlowVerification = "verified" | "proposed" | "unverified";

export type FlowNode = {
  id: string;
  projectId: string;
  category: FlowNodeCategory;
  name: string;
  description: string;
  route?: string;
  componentRef?: string;
  apiRef?: string;
  authRef?: string;
  state?: string;
  trigger?: string;
  x: number;
  y: number;
  groupId?: string;
  annotations?: string;
  provenance: FlowProvenance;
  verification: FlowVerification;
  sourcePath?: string;
  evidence?: string;
};

export type FlowEdge = {
  id: string;
  source: string;
  target: string;
  type: FlowTransitionType;
  label: string;
  trigger: string;
  condition?: string;
  componentRef?: string;
  apiRef?: string;
  authRef?: string;
  provenance: FlowProvenance;
  verification: FlowVerification;
};

export type FlowGroup = {
  id: string;
  name: string;
  nodeIds: string[];
  collapsed?: boolean;
};

export type UiFlowGraph = {
  id: string;
  projectId: string;
  name: string;
  description: string;
  source: "manual" | "frontend-analysis" | "design";
  designId?: string;
  designName?: string;
  createdAt: string;
  updatedAt: string;
  nodes: FlowNode[];
  edges: FlowEdge[];
  groups: FlowGroup[];
  notes: string[];
};

export type FlowFinding = {
  id: string;
  severity: "high" | "medium" | "low" | "info";
  category:
    | "dead-end"
    | "unreachable"
    | "missing-navigation"
    | "missing-state"
    | "broken-transition"
    | "loop"
    | "long-journey"
    | "missing-path"
    | "inconsistent-navigation"
    | "accessibility"
    | "responsive"
    | "structure";
  title: string;
  explanation: string;
  suggestion: string;
  nodeIds: string[];
  edgeIds: string[];
};

export const FLOW_NODE_META: Record<FlowNodeCategory, { label: string; color: string; glyph: string }> = {
  page: { label: "Page / route", color: "#e7e5df", glyph: "▭" },
  loading: { label: "Loading / skeleton", color: "#9a9993", glyph: "◌" },
  error: { label: "Error state", color: "#e08b7a", glyph: "!" },
  success: { label: "Success / confirmation", color: "#9fc9a6", glyph: "✓" },
  modal: { label: "Modal / dialog", color: "#c9c3ee", glyph: "▣" },
  dropdown: { label: "Dropdown / popover", color: "#b4c7e0", glyph: "▾" },
  form: { label: "Form / multi-step", color: "#d9c48f", glyph: "≡" },
  empty: { label: "Empty state", color: "#a7a7a2", glyph: "∅" },
  auth: { label: "Auth state", color: "#e0b47f", glyph: "⚿" },
  notification: { label: "Notification / toast", color: "#b7d6cf", glyph: "•" },
  responsive: { label: "Responsive / mobile state", color: "#b9b7e6", glyph: "▯" },
  custom: { label: "Custom state", color: "#cfcdc7", glyph: "◇" },
};

export const FLOW_EDGE_LABELS: Record<FlowTransitionType, string> = {
  navigate: "Page navigation",
  click: "Button click",
  submit: "Form submission",
  redirect: "Automatic redirect",
  conditional: "Conditional navigation",
  auth: "Authentication transition",
  api: "API response transition",
  retry: "Retry action",
  back: "Back navigation",
  "modal-open": "Modal open",
  "modal-close": "Modal close",
  timed: "Timed transition",
  error: "Error transition",
  fallback: "Fallback transition",
};

export const FLOW_PROVENANCE_LABEL: Record<FlowProvenance, string> = {
  discovered: "Discovered from source",
  imported: "Imported with design",
  inferred: "AI-proposed (unconfirmed)",
  manual: "Created manually",
};

export const FLOW_VERIFICATION_LABEL: Record<FlowVerification, string> = {
  verified: "Verified against source",
  proposed: "Proposed — needs confirmation",
  unverified: "Unverified",
};

export function emptyFlowGraph(projectId: string, name = "Untitled flow", source: UiFlowGraph["source"] = "manual"): UiFlowGraph {
  const now = new Date().toISOString();
  return {
    id: makeId("flow"),
    projectId,
    name,
    description: "",
    source,
    createdAt: now,
    updatedAt: now,
    nodes: [],
    edges: [],
    groups: [],
    notes: [],
  };
}

function clean(value: string, max = 160): string {
  return value.replace(/\s+/g, " ").trim().slice(0, max);
}

function layout(nodes: Array<Omit<FlowNode, "x" | "y">>, columns = 4): FlowNode[] {
  return nodes.map((node, index) => ({
    ...node,
    x: 80 + (index % columns) * 250,
    y: 80 + Math.floor(index / columns) * 150,
  }));
}

/* ------------------------------------------------------------------ */
/* B. Design-based flow generation                                     */
/* ------------------------------------------------------------------ */

export function flowFromDesign(record: DesignRecord): UiFlowGraph {
  const projectId = record.projectId;
  const now = new Date().toISOString();
  const id = makeId("flow");
  const nodes: Array<Omit<FlowNode, "x" | "y">> = [];
  const edges: FlowEdge[] = [];
  const pageNodeId = new Map<string, string>();
  const routeNodeId = new Map<string, string>();
  const addNode = (node: Omit<FlowNode, "id" | "x" | "y" | "projectId">): string => {
    const nodeId = makeId("fn");
    nodes.push({ ...node, id: nodeId, projectId });
    return nodeId;
  };
  for (const page of record.spec.pages) {
    const nodeId = addNode({
      category: /login|sign in|sign up|auth|verify|password/i.test(`${page.name} ${page.route ?? ""}`) ? "auth" : "page",
      name: page.name,
      description: `Page from the imported design "${record.name}". ${page.description}`,
      route: page.route,
      state: "Default view",
      provenance: "imported",
      verification: page.evidence === "observed" ? "proposed" : "unverified",
      sourcePath: page.sourcePath,
      evidence: `DesignSpec page (${page.evidence}): ${page.layout}`,
    });
    pageNodeId.set(page.id, nodeId);
    if (page.route) routeNodeId.set(page.route.replace(/\/$/, "") || "/", nodeId);
  }
  const firstPage = record.spec.pages[0]?.id;
  for (const component of record.spec.components) {
    const kind = component.kind.toLowerCase();
    const name = component.name.toLowerCase();
    const category: FlowNodeCategory =
      /modal|dialog|drawer|sheet/.test(name) || kind === "modal" ? "modal"
        : /loading|skeleton|spinner/.test(name) || kind === "loading" ? "loading"
          : /error|failure|not found|404|500/.test(name) || kind === "error" ? "error"
            : /success|confirm|complete|done/.test(name) || kind === "success" ? "success"
              : /empty|no results/.test(name) || kind === "empty" ? "empty"
                : /toast|notification|alert|banner/.test(name) || kind === "notification" ? "notification"
                  : /dropdown|popover|menu/.test(name) || kind === "dropdown" ? "dropdown"
                    : /auth|login|sign in|sign up|session/.test(name) || kind === "auth" ? "auth"
                      : /form|input|field|search/.test(name) || kind === "form" ? "form"
                        : /responsive|mobile/.test(name) ? "responsive"
                          : "custom";
    const nodeId = addNode({
      category,
      name: component.name,
      description: `Design component (${component.kind}). ${component.description}`,
      route: record.spec.pages.find((page) => page.id === component.pageId)?.route,
      componentRef: component.name,
      state: `${component.kind} state`,
      provenance: "imported",
      verification: "unverified",
      sourcePath: component.sourcePath,
      evidence: `DesignSpec component (${component.evidence}, ${component.confidence} confidence)`,
    });
    if (component.pageId && pageNodeId.has(component.pageId)) {
      const edge: FlowEdge = {
        id: makeId("fe"),
        source: pageNodeId.get(component.pageId)!,
        target: nodeId,
        type: category === "modal" ? "modal-open" : category === "form" ? "submit" : "click",
        label: category === "modal" ? "opens" : category === "form" ? "submits" : "shows",
        trigger: category === "modal" ? "User opens the modal" : category === "form" ? "Form interaction" : "Component interaction",
        condition: "Inferred from the component's page assignment in the DesignSpec",
        componentRef: component.name,
        provenance: "inferred",
        verification: "unverified",
      };
      edges.push(edge);
    }
  }
  /* Navigation items -> edges from the first page. */
  for (const item of record.spec.navigation.slice(0, 12)) {
    const target = routeNodeId.get(item.target.replace(/\/$/, "") || "/");
    if (!target || !firstPage) continue;
    const source = pageNodeId.get(firstPage);
    if (!source || source === target) continue;
    const dup = edges.some((edge) => edge.source === source && edge.target === target);
    if (dup) continue;
    edges.push({
      id: makeId("fe"),
      source,
      target,
      type: "navigate",
      label: item.label,
      trigger: `Navigate to ${item.label}`,
      condition: "Inferred from the design navigation list",
      provenance: "inferred",
      verification: "unverified",
    });
  }
  /* Interaction rules that clearly describe navigation or modals. */
  for (const interaction of record.spec.interactions.slice(0, 8)) {
    if (!/navigate|redirect|open|close|submit|retry|back/i.test(`${interaction.name} ${interaction.behavior}`)) continue;
    const from = firstPage ? pageNodeId.get(firstPage) : undefined;
    const targetCategory: FlowNodeCategory = /error|fail/i.test(interaction.behavior) ? "error" : /success|confirm/i.test(interaction.behavior) ? "success" : /modal|dialog/i.test(interaction.behavior) ? "modal" : "page";
    let target = nodes.find((node) => node.category === targetCategory)?.id;
    if (!target && targetCategory !== "page") {
      target = addNode({
        category: targetCategory,
        name: `${targetCategory === "error" ? "Error" : targetCategory === "success" ? "Success" : targetCategory === "modal" ? "Modal" : "Next"} state`,
        description: `Proposed from the design interaction rule: ${interaction.behavior}`,
        state: `${targetCategory} state`,
        provenance: "inferred",
        verification: "proposed",
        evidence: `DesignSpec interaction (${interaction.evidence})`,
      });
    }
    if (!from || !target || from === target) continue;
    edges.push({
      id: makeId("fe"),
      source: from,
      target,
      type: targetCategory === "error" ? "error" : targetCategory === "success" ? "conditional" : targetCategory === "modal" ? "modal-open" : "navigate",
      label: interaction.name,
      trigger: interaction.trigger,
      condition: interaction.behavior,
      provenance: "inferred",
      verification: "unverified",
    });
  }
  const laid = layout(nodes, 4);
  /* Second pass: assign edges after node positions exist (already have IDs). */
  return {
    id,
    projectId,
    name: `${record.name} — proposed journey`,
    description: `User journey proposed from the imported design "${record.name}" (${record.source.kind}). Every edge is inferred and marked for confirmation until a user verifies it.`,
    source: "design",
    designId: record.id,
    designName: record.name,
    createdAt: now,
    updatedAt: now,
    nodes: laid,
    edges,
    groups: [],
    notes: [
      "Generated from the DesignSpec. Imported pages are marked imported; transitions and inferred states are AI-proposed and unverified.",
      "Connect to real routes and components in your frontend, then verify each transition.",
    ],
  };
}

/* ------------------------------------------------------------------ */
/* A. Static extraction from the project's frontend source files       */
/* ------------------------------------------------------------------ */

type SourceText = { path: string; content: string; label: string };

function projectSourceTexts(project: Project): SourceText[] {
  const texts: SourceText[] = [];
  for (const integration of project.openSourceIntegrations ?? []) {
    for (const file of integration.files) {
      if (/\.(tsx|jsx|ts|js|vue|svelte|html?)$/i.test(file.targetPath)) {
        texts.push({ path: file.targetPath, content: file.content, label: `Open-source import ${integration.repository.fullName}` });
      }
    }
  }
  for (const integration of project.designImports ?? []) {
    for (const file of integration.files) {
      if (/\.(tsx|jsx|ts|js|vue|svelte|html?)$/i.test(file.targetPath)) {
        texts.push({ path: file.targetPath, content: file.content, label: `Design import "${integration.designName}"` });
      }
    }
  }
  return texts;
}

function routeForSource(path: string): string | null {
  const clean = path.replace(/\\/g, "/");
  let match = /(?:^|\/)(?:src\/)?app\/(.*)\/page\.(tsx|jsx|ts|js)$/.exec(clean);
  if (match) {
    const parts = match[1].split("/").filter((part) => !/^\(.*\)$/.test(part) && !part.startsWith("@"));
    return `/${parts.map((part) => part.replace(/^\[\.\.\.[^\]]+\]$/, "*").replace(/^\[([^\]]+)\]$/, ":$1")).join("/")}`;
  }
  if (/(?:^|\/)(?:src\/)?app\/page\.(tsx|jsx|ts|js)$/.test(clean)) return "/";
  match = /(?:^|\/)(?:src\/)?pages\/(.*)\.(tsx|jsx|ts|js)$/.exec(clean);
  if (match && !match[1].startsWith("api/") && !match[1].startsWith("_")) {
    const name = match[1].replace(/\/index$/, "").replace(/^index$/, "");
    return name ? `/${name}` : "/";
  }
  if (/\.html?$/i.test(clean)) {
    const base = clean.split("/").pop()!.replace(/\.html?$/i, "");
    return base === "index" ? "/" : `/${base}`;
  }
  return null;
}

export type FlowExtractionResult = {
  graph: UiFlowGraph;
  inspectedFiles: number;
  notes: string[];
};

export function extractFlowFromProject(project: Project): FlowExtractionResult {
  const now = new Date().toISOString();
  const graph = emptyFlowGraph(project.id, `${project.name} — frontend flows`, "frontend-analysis");
  graph.createdAt = now;
  graph.updatedAt = now;
  const sources = projectSourceTexts(project);
  const notes: string[] = [];
  const nodes: Array<Omit<FlowNode, "x" | "y">> = [];
  const edges: FlowEdge[] = [];
  const routeNode = new Map<string, string>();
  const fileNode = new Map<string, string>();
  const addNode = (node: Omit<FlowNode, "id" | "x" | "y" | "projectId">): string => {
    const id = makeId("fn");
    nodes.push({ ...node, id, projectId: project.id });
    return id;
  };
  const addEdge = (edge: Omit<FlowEdge, "id">) => {
    if (edge.source === edge.target) return;
    const exists = edges.some((entry) => entry.source === edge.source && entry.target === edge.target && entry.type === edge.type && entry.label === edge.label);
    if (exists) return;
    edges.push({ ...edge, id: makeId("fe") });
  };

  if (sources.length === 0) {
    notes.push("This project has no stored frontend source files yet. Routes and interactions can only be discovered after frontend files are in the project (for example from a design import, an open-source import, or an applied flow proposal). Nothing was invented.");
  }

  /* 1. Routes from real files and from project plan endpoints / canvas routes. */
  for (const source of sources) {
    const route = routeForSource(source.path);
    if (!route || routeNode.has(route)) continue;
    const authGuarded = /redirect\s*\(\s*["']\/login|requireAuth|getServerSession|useSession|AuthGate|isAuthenticated/.test(source.content);
    const nodeId = addNode({
      category: /^\/?(login|signin|sign-in|signup|sign-up|register|auth)\b/i.test(route) ? "auth" : "page",
      name: route === "/" ? "Home" : route.split("/").filter(Boolean).map((part) => part.replace(/^:/, "").replace(/\b\w/g, (c) => c.toUpperCase())).join(" / "),
      description: `Route ${route} discovered from ${source.path} (${source.label}).${authGuarded ? " The file contains an authentication guard or redirect." : ""}`,
      route,
      componentRef: source.path,
      authRef: authGuarded ? "Session check in source file" : undefined,
      state: "Default view",
      provenance: "discovered",
      verification: "verified",
      sourcePath: source.path,
      evidence: `Static route match in ${source.path}`,
    });
    routeNode.set(route, nodeId);
    fileNode.set(source.path, nodeId);
  }
  /* Auxiliary states from conventional Next.js files. */
  for (const source of sources) {
    const loading = /(?:^|\/)(loading)\.(tsx|jsx|ts|js)$/.exec(source.path);
    const error = /(?:^|\/)(error|not-found)\.(tsx|jsx|ts|js)$/.exec(source.path);
    if (!loading && !error) continue;
    const dir = source.path.replace(/\/[^/]+$/, "");
    const ownerRoute = sources.find((entry) => entry.path.startsWith(`${dir}/`) && routeForSource(entry.path));
    const ownerId = ownerRoute ? routeNode.get(routeForSource(ownerRoute.path)!) : undefined;
    const nodeId = addNode({
      category: loading ? "loading" : "error",
      name: loading ? `Loading state (${dir.split("/").pop() ?? "app"})` : `${error![1] === "not-found" ? "Not found" : "Error"} state`,
      description: `${loading ? "Loading UI" : "Error boundary"} discovered from ${source.path}.`,
      route: ownerRoute ? routeForSource(ownerRoute.path) ?? undefined : undefined,
      state: loading ? "loading" : "error",
      provenance: "discovered",
      verification: "verified",
      sourcePath: source.path,
      evidence: `Conventional ${loading ? "loading" : "error"} file`,
    });
    if (ownerId) {
      addEdge({
        source: ownerId,
        target: nodeId,
        type: loading ? "timed" : "error",
        label: loading ? "while loading" : "on error",
        trigger: loading ? "Route data is loading" : "Route throws or is missing",
        componentRef: source.path,
        provenance: "discovered",
        verification: "verified",
      });
    }
  }

  /* 2. Canvas nodes with route properties (architecture workspace). */
  for (const item of project.items) {
    if (item.kind !== "node" || item.type !== "frontend") continue;
    const routeProp = item.properties.find((property) => /^(route|path)$/i.test(property.key))?.value;
    if (!routeProp || routeNode.has(routeProp)) continue;
    const nodeId = addNode({
      category: "page",
      name: item.name,
      description: `Frontend canvas component. Route "${routeProp}" comes from the component properties. No source file is stored for this node, so its interactions cannot be inspected.`,
      route: routeProp,
      componentRef: item.name,
      state: "Default view",
      provenance: "discovered",
      verification: "verified",
      evidence: `Architecture canvas component "${item.name}" property Route: ${routeProp}`,
    });
    routeNode.set(routeProp, nodeId);
  }
  /* 3. Plan endpoints become API references, not pages. */
  const endpoints = new Set((project.plan?.endpoints ?? []).map((endpoint) => `${endpoint.method} ${endpoint.path}`));

  /* 4. Interaction extraction from imported frontend code. */
  for (const source of sources.slice(0, 80)) {
    const ownerId = fileNode.get(source.path) ?? routeNode.get(routeForSource(source.path) ?? "");
    if (!ownerId) continue;
    const shortPath = source.path.split("/").slice(-2).join("/");
    const content = source.content;
    /* Navigation links */
    const hrefRe = /<(?:Link|a|NavLink|RouterLink)\b[^>]*?href\s*=\s*["']([^"']+)["']/g;
    let match: RegExpExecArray | null;
    while ((match = hrefRe.exec(content))) {
      const raw = match[1];
      if (!raw.startsWith("/") || raw.startsWith("//") || raw.includes(":")) continue;
      const target = routeNode.get(raw.replace(/\/$/, "") || "/");
      if (!target || target === ownerId) continue;
      addEdge({
        source: ownerId,
        target,
        type: "navigate",
        label: `Link → ${raw}`,
        trigger: `Navigation link to ${raw}`,
        componentRef: source.path.split("/").pop(),
        provenance: "discovered",
        verification: "verified",
      });
    }
    /* Programmatic router navigation */
    const pushRe = /(?:router|navigate)\.(?:push|replace)\(\s*["'`]([^"'`]+)["'`]/g;
    while ((match = pushRe.exec(content))) {
      const raw = match[1];
      const target = routeNode.get(raw.replace(/\/$/, "") || "/");
      if (target && target !== ownerId) {
        addEdge({
          source: ownerId,
          target,
          type: /replace/.test(match[0]) ? "redirect" : "navigate",
          label: `Router → ${raw}`,
          trigger: `Programmatic navigation to ${raw}`,
          condition: /(?:if|auth|!user|session)/i.test(content.slice(Math.max(0, match.index - 160), match.index)) ? "Conditional in source — inspect the guard" : undefined,
          componentRef: source.path.split("/").pop(),
          provenance: "discovered",
          verification: "verified",
        });
      }
    }
    /* Authentication redirects */
    const redirectRe = /redirect\(\s*["'`](\/[^"'`]*)["'`]/g;
    while ((match = redirectRe.exec(content))) {
      const raw = match[1];
      const target = routeNode.get(raw.replace(/\/$/, "") || "/");
      if (!target || target === ownerId) continue;
      addEdge({
        source: ownerId,
        target,
        type: /login|signin|sign-in|auth/.test(raw) ? "auth" : "redirect",
        label: `Redirect → ${raw}`,
        trigger: /login|signin|sign-in|auth/.test(raw) ? "Unauthenticated access" : "Server redirect in source",
        condition: "Guard or condition in the source file",
        authRef: /login|signin|sign-in|auth/.test(raw) ? "Authentication service redirect" : undefined,
        provenance: "discovered",
        verification: "verified",
      });
    }
    /* Forms */
    const formRe = /<form\b([^>]*)>([\s\S]{0,1400}?)<\/form>/g;
    while ((match = formRe.exec(content))) {
      const attrs = match[1];
      const onSubmit = /onSubmit\s*=\s*\{([^}]{0,80})/.exec(attrs)?.[1] ?? "";
      const action = /action\s*=\s*["']([^"']+)["']/.exec(attrs)?.[1];
      if (!onSubmit && !action) continue;
      const formId = addNode({
        category: "form",
        name: `${shortPath} form`,
        description: `Form discovered in ${source.path}. Submission handler: ${clean(onSubmit || action || "form action", 80)}.`,
        route: routeForSource(source.path) ?? undefined,
        componentRef: source.path.split("/").pop(),
        apiRef: action ?? undefined,
        state: "form",
        provenance: "discovered",
        verification: "verified",
        sourcePath: source.path,
        evidence: `Static <form> match at character ${match.index}`,
      });
      addEdge({
        source: ownerId,
        target: formId,
        type: "click",
        label: "Form",
        trigger: "User opens the form",
        provenance: "discovered",
        verification: "verified",
      });
      /* Success/error states rendered by the same file next to the submit handler. */
      const hasError = /(?:error|err|failed|failure|invalid)[A-Za-z]*\s*(?:&&|\?|\)|\})/i.test(content);
      const hasSuccess = /(?:success|submitted|saved|complete|done)[A-Za-z]*\s*(?:&&|\?|\)|\})/i.test(content);
      for (const [flag, category, label, type] of [
        [hasError, "error", "Error feedback", "error"],
        [hasSuccess, "success", "Success feedback", "conditional"],
      ] as const) {
        if (!flag) continue;
        const stateId = addNode({
          category,
          name: `${shortPath} — ${label}`,
          description: `${label} conditionally rendered in ${source.path} (static pattern match in the same file as the form). Exact condition text is not parsed.`,
          route: routeForSource(source.path) ?? undefined,
          componentRef: source.path.split("/").pop(),
          state: label.toLowerCase(),
          provenance: "discovered",
          verification: "unverified",
          sourcePath: source.path,
        });
        addEdge({
          source: formId,
          target: stateId,
          type,
          label,
          trigger: type === "error" ? "Submission fails" : "Submission succeeds",
          condition: "Conditional rendering pattern in the same file — confirm the guard",
          provenance: "discovered",
          verification: "unverified",
        });
      }
    }
    /* Buttons with handlers that set state or navigate */
    const buttonRe = /<button\b([^>]*)>([\s\S]{0,160}?)<\/button>/g;
    let buttonCount = 0;
    while ((match = buttonRe.exec(content)) && buttonCount < 10) {
      const attrs = match[1];
      const label = clean(match[2].replace(/<[^>]+>/g, ""), 40);
      const onClick = /onClick\s*=\s*\{([^}]{0,120})/.exec(attrs)?.[1];
      if (!onClick || !/set[A-Z]|open|show|toggle|submit|send|delete|save|retry|navigate|router\.|push\(|replace\(/.test(onClick)) continue;
      const name = label || clean(onClick, 32) || "Button";
      const category: FlowNodeCategory = /open|show|toggle|modal|dialog/i.test(onClick) ? "modal" : /retry/i.test(onClick) ? "error" : "custom";
      const stateId = addNode({
        category,
        name: `${name} action (${shortPath})`,
        description: `Interactive button in ${source.path}. Handler: ${clean(onClick, 90)}. The resulting UI state is inferred from the handler expression and needs confirmation.`,
        route: routeForSource(source.path) ?? undefined,
        componentRef: source.path.split("/").pop(),
        trigger: "click",
        state: "interaction",
        provenance: "discovered",
        verification: "unverified",
        sourcePath: source.path,
        evidence: `Static <button onClick> match`,
      });
      addEdge({
        source: ownerId,
        target: stateId,
        type: category === "modal" ? "modal-open" : /retry/i.test(onClick) ? "retry" : "click",
        label: name,
        trigger: "click",
        condition: clean(onClick, 110),
        componentRef: source.path.split("/").pop(),
        provenance: "discovered",
        verification: "unverified",
      });
      buttonCount += 1;
    }
    /* API calls referenced in the file */
    const fetchRe = /fetch\(\s*["'`]([^"'`]+)["'`]/g;
    while ((match = fetchRe.exec(content)) && nodes.length < 70) {
      const endpoint = match[1];
      const apiId = addNode({
        category: "custom",
        name: `API ${endpoint}`,
        description: `Network request to ${endpoint} found in ${source.path}. ${endpoints.has(endpoint) ? "The path matches a documented project endpoint." : "The path is not listed in the project API plan."} Response handling states are not inferred unless the file renders them.`,
        route: routeForSource(source.path) ?? undefined,
        componentRef: source.path.split("/").pop(),
        apiRef: endpoint,
        state: "api-call",
        provenance: "discovered",
        verification: "verified",
        sourcePath: source.path,
        evidence: `Static fetch() call in ${source.path}`,
      });
      addEdge({
        source: ownerId,
        target: apiId,
        type: "api",
        label: `fetch ${endpoint}`,
        trigger: `Request to ${endpoint}`,
        apiRef: endpoint,
        provenance: "discovered",
        verification: "verified",
      });
    }
    /* Loading patterns */
    if (/\b(isLoading|loading|pending|isPending)\b/.test(content) && /return\s*\(|<\w+/.test(content)) {
      const loadId = addNode({
        category: "loading",
        name: `${shortPath} loading UI`,
        description: `A loading flag (isLoading/loading/pending) is referenced in ${source.path}. The file renders UI, so a loading state may exist. Confirm the exact rendering condition.`,
        route: routeForSource(source.path) ?? undefined,
        componentRef: source.path.split("/").pop(),
        state: "loading",
        provenance: "discovered",
        verification: "unverified",
        sourcePath: source.path,
      });
      addEdge({
        source: ownerId,
        target: loadId,
        type: "conditional",
        label: "while loading",
        trigger: "Loading flag is true",
        condition: "isLoading / loading / pending flag in source",
        provenance: "discovered",
        verification: "unverified",
      });
    }
  }
  /* Project plan endpoints that have no API-call node yet: show documented endpoints as nodes with no incoming transition (analysis reports them). */
  for (const endpoint of project.plan?.endpoints ?? []) {
    if (nodes.some((node) => node.apiRef === endpoint.path)) continue;
    addNode({
      category: "custom",
      name: `${endpoint.method} ${endpoint.path}`,
      description: `${endpoint.summary || "Documented API endpoint."} This node comes from the project API plan. No frontend source file references it yet.`,
      apiRef: endpoint.path,
      state: "api-endpoint",
      provenance: "discovered",
      verification: "verified",
      evidence: "Project plan endpoint",
    });
  }
  graph.nodes = layout(nodes, 4);
  graph.edges = edges;
  graph.notes = notes.length ? notes : [
    `Inspected ${sources.length} stored frontend source file${sources.length === 1 ? "" : "s"}. Routes, links, redirects, forms, buttons, fetch calls and loading flags come from static text patterns.`,
    "Nothing was executed. Conditions marked unverified need confirmation before simulation treats them as confirmed.",
  ];
  graph.description = `Automatically extracted from ${sources.length} stored frontend source file${sources.length === 1 ? "" : "s"} and the project API plan.`;
  return { graph, inspectedFiles: sources.length, notes: graph.notes };
}

/* ------------------------------------------------------------------ */
/* 7. Flow analysis                                                    */
/* ------------------------------------------------------------------ */

function adjacency(graph: UiFlowGraph) {
  const out = new Map<string, FlowEdge[]>();
  const incoming = new Map<string, FlowEdge[]>();
  for (const node of graph.nodes) {
    out.set(node.id, []);
    incoming.set(node.id, []);
  }
  for (const edge of graph.edges) {
    if (!out.has(edge.source) || !incoming.has(edge.target)) continue;
    out.get(edge.source)!.push(edge);
    incoming.get(edge.target)!.push(edge);
  }
  return { out, incoming };
}

export function analyzeFlow(graph: UiFlowGraph): FlowFinding[] {
  const findings: FlowFinding[] = [];
  const nodeById = new Map(graph.nodes.map((node) => [node.id, node]));
  const { out, incoming } = adjacency(graph);
  const add = (finding: Omit<FlowFinding, "id">) => findings.push({ ...finding, id: `ff-${findings.length + 1}` });
  const pages = graph.nodes.filter((node) => node.category === "page" || node.category === "auth");

  if (graph.nodes.length === 0) {
    add({ severity: "info", category: "structure", title: "The flow graph is empty", explanation: "No nodes exist yet, so there is nothing to analyse.", suggestion: "Extract flows from frontend files, generate a flow from an imported design, or add a page node manually.", nodeIds: [], edgeIds: [] });
    return findings;
  }

  /* Broken transitions */
  for (const edge of graph.edges) {
    if (!nodeById.has(edge.source) || !nodeById.has(edge.target)) {
      add({ severity: "high", category: "broken-transition", title: `Broken transition: ${edge.label || edge.type}`, explanation: `Edge ${edge.id} points to a node that no longer exists (${!nodeById.has(edge.source) ? `source ${edge.source}` : `target ${edge.target}`}).`, suggestion: "Delete the edge or reconnect it to an existing node.", nodeIds: [edge.source, edge.target].filter((id) => nodeById.has(id)), edgeIds: [edge.id] });
    }
  }
  /* Entry points */
  const entryIds = new Set<string>();
  const home = pages.find((node) => node.route === "/");
  if (home) entryIds.add(home.id);
  else if (pages.length > 0) entryIds.add(pages[0].id);
  for (const node of graph.nodes) if (node.category === "auth" && !incoming.get(node.id)?.length) entryIds.add(node.id);
  if (pages.length === 0) {
    add({ severity: "medium" as const, category: "missing-navigation", title: "No page or auth node is defined", explanation: "The graph has states but no page or route to anchor a user journey.", suggestion: "Add at least one page node as the entry point.", nodeIds: [], edgeIds: [] });
  }
  /* Unreachable pages */
  const reachable = new Set<string>();
  const queue = [...entryIds];
  while (queue.length) {
    const id = queue.shift()!;
    if (reachable.has(id)) continue;
    reachable.add(id);
    for (const edge of out.get(id) ?? []) if (!reachable.has(edge.target)) queue.push(edge.target);
  }
  for (const node of pages) {
    if (reachable.has(node.id)) continue;
    add({ severity: "medium", category: "unreachable", title: `Unreachable page: ${node.name}`, explanation: `${node.name}${node.route ? ` (${node.route})` : ""} has no path from the entry point${[...entryIds].length ? ` (${[...entryIds].map((id) => nodeById.get(id)?.name).filter(Boolean).join(", ")})` : ""}.`, suggestion: "Add a navigation transition from a reachable page, or confirm that the page is intentionally isolated.", nodeIds: [node.id], edgeIds: [] });
  }
  /* Dead ends */
  for (const node of pages) {
    const outgoing = out.get(node.id) ?? [];
    if (outgoing.length === 0 && graph.nodes.length > 1) {
      add({ severity: "medium", category: "dead-end", title: `Dead-end page: ${node.name}`, explanation: `${node.name} has no outgoing transition. A user who arrives here has no modelled next step.`, suggestion: "Add the next navigation, form or back action, or mark the page as a terminal confirmation state.", nodeIds: [node.id], edgeIds: [] });
    }
  }
  /* Missing navigation paths: pages not connected to each other at all */
  if (pages.length > 1) {
    const weak = pages.filter((node) => (out.get(node.id)?.length ?? 0) === 0 && (incoming.get(node.id)?.length ?? 0) === 0 && !entryIds.has(node.id));
    if (weak.length > 0) {
      add({ severity: "high", category: "missing-navigation", title: `${weak.length} page${weak.length === 1 ? "" : "s"} with no connections`, explanation: `These pages have no incoming or outgoing transitions: ${weak.map((node) => node.name).join(", ")}.`, suggestion: "Connect each page to the navigation structure, or remove it if it is not part of a journey.", nodeIds: weak.map((node) => node.id), edgeIds: [] });
    }
  }
  /* Inconsistent navigation: duplicate routes */
  const byRoute = new Map<string, FlowNode[]>();
  for (const node of graph.nodes) {
    if (!node.route) continue;
    const key = node.route.replace(/\/$/, "") || "/";
    byRoute.set(key, [...(byRoute.get(key) ?? []), node]);
  }
  for (const [route, entries] of byRoute) {
    if (entries.length < 2) continue;
    add({ severity: "low", category: "inconsistent-navigation", title: `Route "${route}" is represented by ${entries.length} nodes`, explanation: `${entries.map((node) => node.name).join(", ")} share the same route. A user or router may not distinguish them.`, suggestion: "Give each state a distinct route or query parameter, or merge the duplicates and model the variation with a condition.", nodeIds: entries.map((node) => node.id), edgeIds: [] });
  }
  /* Missing error/loading states around async work */
  for (const node of graph.nodes) {
    const outgoing = out.get(node.id) ?? [];
    const hasAsync = outgoing.some((edge) => edge.type === "submit" || edge.type === "api");
    if (!hasAsync) continue;
    const targets = outgoing.map((edge) => nodeById.get(edge.target)).filter((entry): entry is FlowNode => Boolean(entry));
    if (!targets.some((target) => target.category === "error")) {
      add({ severity: "medium", category: "missing-state", title: `No error state after ${node.name}`, explanation: `${node.name} has an async submission or API transition, but no reachable error state is modelled.`, suggestion: "Add an error state and a failure transition, then a retry or back path.", nodeIds: [node.id], edgeIds: outgoing.filter((edge) => edge.type === "submit" || edge.type === "api").map((edge) => edge.id) });
    }
    if (!targets.some((target) => target.category === "success")) {
      add({ severity: "low", category: "missing-path", title: `No success path after ${node.name}`, explanation: `${node.name} starts an async action but no success or confirmation state follows it.`, suggestion: "Add the success state or explain where the user goes on success.", nodeIds: [node.id], edgeIds: outgoing.filter((edge) => edge.type === "submit" || edge.type === "api").map((edge) => edge.id) });
    }
    if (!targets.some((target) => target.category === "loading")) {
      add({ severity: "low", category: "missing-state", title: `No loading state for ${node.name}`, explanation: `${node.name} waits on an async action without a modelled loading state.`, suggestion: "Add a loading or disabled state so the user sees progress.", nodeIds: [node.id], edgeIds: outgoing.filter((edge) => edge.type === "submit" || edge.type === "api").map((edge) => edge.id) });
    }
  }
  /* Cycles: report only cycles that are not intentional (auth, retry, back, modal open/close, timed) and are long (4+ edges). */
  const intentional = new Set<FlowTransitionType>(["auth", "retry", "back", "modal-open", "modal-close", "timed"]);
  const seenCycles = new Set<string>();
  const stack: string[] = [];
  const onStack = new Set<string>();
  const visited = new Set<string>();
  const dfs = (id: string) => {
    visited.add(id);
    stack.push(id);
    onStack.add(id);
    for (const edge of out.get(id) ?? []) {
      if (!nodeById.has(edge.source) || !nodeById.has(edge.target)) continue;
      if (onStack.has(edge.target)) {
        const start = stack.indexOf(edge.target);
        const cycle = [...stack.slice(start), edge.target];
        const cycleEdges = graph.edges.filter((entry) => {
          for (let i = 0; i < cycle.length - 1; i += 1) if (entry.source === cycle[i] && entry.target === cycle[i + 1]) return true;
          return false;
        });
        const key = [...cycle].sort().join("|");
        const allIntentional = cycleEdges.length > 0 && cycleEdges.every((entry) => intentional.has(entry.type));
        const isSelfLoop = cycle.length === 2 && cycle[0] === cycle[1];
        if (!allIntentional && !isSelfLoop && cycle.length - 1 >= 4 && !seenCycles.has(key)) {
          seenCycles.add(key);
          add({ severity: "low", category: "loop", title: `Unnecessary navigation loop (${cycle.length - 1} steps)`, explanation: `The journey ${cycle.map((nodeId) => nodeById.get(nodeId)?.name ?? nodeId).join(" → ")} returns to an earlier page without an auth, retry or back transition. Users can get stuck in a loop.`, suggestion: "Confirm that the loop is intended. If not, break it with a clear success or exit path.", nodeIds: cycle.slice(0, -1), edgeIds: cycleEdges.map((entry) => entry.id) });
        }
      } else if (!visited.has(edge.target)) {
        dfs(edge.target);
      }
    }
    onStack.delete(id);
    stack.pop();
  };
  for (const node of graph.nodes) if (!visited.has(node.id)) dfs(node.id);
  /* Long journeys: longest simple path from entry points, capped. */
  let longest: { path: string[]; edges: FlowEdge[] } = { path: [], edges: [] };
  const walk = (id: string, path: string[], edgePath: FlowEdge[], guard: Set<string>) => {
    if (edgePath.length > longest.edges.length) longest = { path: [...path], edges: [...edgePath] };
    if (edgePath.length >= 14) return;
    for (const edge of out.get(id) ?? []) {
      if (guard.has(edge.target) || !nodeById.has(edge.target)) continue;
      guard.add(edge.target);
      path.push(edge.target);
      edgePath.push(edge);
      walk(edge.target, path, edgePath, guard);
      edgePath.pop();
      path.pop();
      guard.delete(edge.target);
    }
  };
  for (const entry of entryIds) walk(entry, [entry], [], new Set([entry]));
  if (longest.edges.length >= 7) {
    add({ severity: "medium", category: "long-journey", title: `Long user journey (${longest.edges.length} steps)`, explanation: `The longest path is ${longest.path.map((id) => nodeById.get(id)?.name ?? id).join(" → ")}. Long journeys make it harder for users to recover from mistakes.`, suggestion: "Shorten the path, add progress cues, and provide a back transition at each step.", nodeIds: longest.path, edgeIds: longest.edges.map((edge) => edge.id) });
  }
  /* Accessibility in navigation */
  for (const edge of graph.edges) {
    if (!nodeById.has(edge.source) || !nodeById.has(edge.target)) continue;
    if ((edge.type === "navigate" || edge.type === "click") && (!edge.label.trim() || edge.label.trim().toLowerCase() === "button")) {
      add({ severity: "low", category: "accessibility", title: "Transition has no descriptive label", explanation: `The ${FLOW_EDGE_LABELS[edge.type]} from ${nodeById.get(edge.source)?.name} has no meaningful label. Assistive technology users need descriptive link and button names.`, suggestion: "Give the transition a clear, action-oriented label.", nodeIds: [edge.source, edge.target], edgeIds: [edge.id] });
    }
  }
  for (const node of pages) {
    if (node.category === "auth" && !node.description) {
      add({ severity: "low", category: "accessibility", title: `Auth state without instructions: ${node.name}`, explanation: "The auth state has no description of what the user must do.", suggestion: "Describe the required step, errors and recovery path for this auth state.", nodeIds: [node.id], edgeIds: [] });
    }
  }
  /* Responsive navigation */
  if (pages.length >= 2 && !graph.nodes.some((node) => node.category === "responsive")) {
    add({ severity: "info", category: "responsive", title: "No responsive or mobile navigation state is modelled", explanation: "The graph has multiple pages but no responsive/mobile-specific node. Responsive navigation differences are unknown from this graph.", suggestion: "If the frontend uses a mobile menu or separate responsive states, add them, or confirm that navigation is identical on all screen sizes.", nodeIds: pages.map((node) => node.id), edgeIds: [] });
  }
  /* Unverified transitions */
  const unverified = graph.edges.filter((edge) => edge.verification !== "verified" && nodeById.has(edge.source) && nodeById.has(edge.target));
  if (unverified.length > 0) {
    add({ severity: "info", category: "structure", title: `${unverified.length} transition${unverified.length === 1 ? " is" : "s are"} not verified`, explanation: "These transitions are proposed or unverified. Simulation marks them so a proposed journey is not mistaken for a working application.", suggestion: "Confirm each transition against the real frontend or design, then set its verification to verified in the inspector.", nodeIds: [...new Set(unverified.map((edge) => edge.source))].slice(0, 8), edgeIds: unverified.map((edge) => edge.id) });
  }
  return findings;
}

export function flowMetrics(graph: UiFlowGraph) {
  const nodeById = new Map(graph.nodes.map((node) => [node.id, node]));
  const validEdges = graph.edges.filter((edge) => nodeById.has(edge.source) && nodeById.has(edge.target));
  const categories: Record<string, number> = {};
  for (const node of graph.nodes) categories[node.category] = (categories[node.category] ?? 0) + 1;
  return {
    nodes: graph.nodes.length,
    edges: validEdges.length,
    pages: graph.nodes.filter((node) => node.category === "page" || node.category === "auth").length,
    verifiedEdges: validEdges.filter((edge) => edge.verification === "verified").length,
    proposedEdges: validEdges.filter((edge) => edge.verification !== "verified").length,
    categories,
  };
}

/** Transitions available from a node during simulation; unverified edges are flagged. */
export function transitionsFrom(graph: UiFlowGraph, nodeId: string): FlowEdge[] {
  const ids = new Set(graph.nodes.map((node) => node.id));
  return graph.edges.filter((edge) => edge.source === nodeId && ids.has(edge.target));
}

/** Evaluate a simple condition expression for the simulation. */
export function evaluateCondition(condition: string | undefined, values: { authenticated?: boolean; attempt?: number }): boolean | null {
  if (!condition || !condition.trim()) return null;
  const text = condition.toLowerCase();
  if (/\bnot\s+(auth|signed in|logged in)|unauthenticated|signed out/.test(text)) return !values.authenticated;
  if (/\bauth(enticated)?\b|signed in|logged in|session/.test(text)) return Boolean(values.authenticated);
  if (/fail|error|network|invalid/.test(text)) return (values.attempt ?? 0) > 0;
  if (/success|valid|ok\b/.test(text)) return true;
  return null;
}

/** Grounded context for any Project Context Graph node. */
export function explainContextNode(input: {
  name: string;
  type: string;
  category: string;
  description: string;
  status: string;
  provenanceLabel: string;
  source: string;
  metadata: Record<string, string>;
  incoming: Array<{ name: string; relation: string; status: string; provenance: string }>;
  outgoing: Array<{ name: string; relation: string; status: string; provenance: string }>;
}): string[] {
  const lines: string[] = [];
  lines.push(`${input.name} is a ${input.type} in the ${input.category} area. ${input.description || "No description is recorded for this node."}`);
  lines.push(`Why it exists: ${input.source || "source not recorded"}. Current status: ${input.status}. Provenance: ${input.provenanceLabel}.`);
  lines.push(input.incoming.length ? `Incoming relationships: ${input.incoming.slice(0, 6).map((entry) => `${entry.name} (${entry.relation})`).join("; ")}.` : "Incoming relationships: none recorded.");
  lines.push(input.outgoing.length ? `Outgoing relationships: ${input.outgoing.slice(0, 6).map((entry) => `${entry.name} (${entry.relation})`).join("; ")}.` : "Outgoing relationships: none recorded.");
  const metaKeys = Object.keys(input.metadata).filter((key) => !/^Kind$/.test(key));
  if (metaKeys.length) lines.push(`Details: ${metaKeys.slice(0, 6).map((key) => `${key}: ${input.metadata[key]}`).join("; ")}.`);
  if (!metaKeys.length) lines.push("Source files and code references: not recorded for this node.");
  return lines;
}
