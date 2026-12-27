import type { LicenseInfo } from "@/lib/opensource/types";

/* ------------------------------------------------------------------ */
/* Design Importer — structured design representation (DesignSpec).    */
/* The spec is independent of the preview renderer and of the import   */
/* source. Every element records how it was obtained:                  */
/*   observed  -> directly extracted from the imported source          */
/*   inferred  -> derived by heuristics, needs confirmation            */
/*   proposed  -> generated from a design idea or recommendation       */
/* ------------------------------------------------------------------ */

export type DesignImportKind =
  | "image"
  | "markdown"
  | "template"
  | "github"
  | "website"
  | "idea";

export type DesignEvidence = "observed" | "inferred" | "proposed";
export type DesignConfidence = "high" | "medium" | "low";

export type DesignTokenKind =
  | "color"
  | "font"
  | "size"
  | "spacing"
  | "radius"
  | "shadow"
  | "breakpoint";

export type DesignToken = {
  id: string;
  kind: DesignTokenKind;
  name: string;
  value: string;
  evidence: DesignEvidence;
  confidence: DesignConfidence;
  source?: string;
};

export type DesignComponentProp = {
  name: string;
  type: string;
  defaultValue?: string;
  required?: boolean;
};

export type DesignComponent = {
  id: string;
  name: string;
  kind: string;
  role: string;
  description: string;
  pageId?: string;
  parentId?: string;
  evidence: DesignEvidence;
  confidence: DesignConfidence;
  props: DesignComponentProp[];
  variants: string[];
  tokenIds: string[];
  sourcePath?: string;
  lineStart?: number;
  excerpt?: string;
};

export type DesignPage = {
  id: string;
  name: string;
  route?: string;
  layout: string;
  description: string;
  evidence: DesignEvidence;
  sourcePath?: string;
};

export type DesignAsset = {
  id: string;
  name: string;
  kind: "image" | "font" | "icon" | "style" | "file";
  sourcePath: string;
  bytes: number;
  mime: string;
  previewable?: boolean;
  previewHtml?: string;
  excerpt?: string;
};

export type DesignNavigationItem = {
  label: string;
  target: string;
  kind: "link" | "button" | "nav";
  evidence: DesignEvidence;
};

export type DesignInteraction = {
  name: string;
  trigger: string;
  behavior: string;
  evidence: DesignEvidence;
};

export type DesignBreakpoint = {
  name: string;
  width: string;
  behavior: string;
  evidence: DesignEvidence;
};

export type DesignPackageNeed = {
  name: string;
  version?: string;
  dev?: boolean;
  reason: string;
};

export type DesignRequirements = {
  framework: string | null;
  styling: string[];
  packages: DesignPackageNeed[];
  fonts: string[];
  runtime: string|null;
};

export type DesignSourceInfo = {
  kind: DesignImportKind;
  label: string;
  detail: string;
  url?: string;
  owner?: string;
  repo?: string;
  branch?: string;
  commitSha?: string;
  filename?: string;
  mime?: string;
  bytes?: number;
  license: LicenseInfo;
  importedAt: string;
  filesInspected?: number;
  truncated?: boolean;
};

export type DesignSpec = {
  id: string;
  name: string;
  summary: string;
  tokens: DesignToken[];
  pages: DesignPage[];
  components: DesignComponent[];
  assets: DesignAsset[];
  navigation: DesignNavigationItem[];
  breakpoints: DesignBreakpoint[];
  interactions: DesignInteraction[];
  accessibility: string[];
  requirements: DesignRequirements;
  source: DesignSourceInfo;
  confidence: {
    overall: DesignConfidence;
    observed: number;
    inferred: number;
    proposed: number;
    notes: string[];
  };
  assumptions: Array<{ text: string; evidence: DesignEvidence }>;
  analysisNotes: string[];
};

export type DesignSecurityFinding = {
  level: "info" | "warning" | "high";
  title: string;
  detail: string;
  file?: string;
};

export type DesignPreview =
  | { kind: "image"; imageName: string; mime: string; width?: number; height?: number }
  | { kind: "html"; html: string }
  | { kind: "tokens"; text: string }
  | { kind: "text"; text: string };

export type DesignRecord = {
  id: string;
  projectId: string;
  userId: string;
  createdAt: string;
  updatedAt: string;
  status: "ready" | "failed";
  archived: boolean;
  name: string;
  source: DesignSourceInfo;
  spec: DesignSpec;
  preview: DesignPreview;
  security: DesignSecurityFinding[];
  integrationStatus: "none" | "applied";
  appliedIntegrationId?: string;
  sourceFiles?: Array<{
    path: string;
    content: string;
    bytes: number;
    kind: "code" | "style" | "config" | "asset" | "doc";
  }>;
};

export type DesignSummary = {
  id: string;
  projectId: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  archived: boolean;
  status: "ready" | "failed";
  kind: DesignImportKind;
  sourceLabel: string;
  framework: string | null;
  license: { spdx: string | null; name: string; state: LicenseInfo["state"] };
  integrationStatus: "none" | "applied";
  previewKind: DesignPreview["kind"];
  assetUrl?: string;
  componentCount: number;
  pageCount: number;
  overallConfidence: DesignConfidence;
};

/* ---------- Project frontend profile (sent by the client) ---------- */

export type DesignProjectProfile = {
  id: string;
  name: string;
  frameworks: string[];
  styling: string[];
  technologies: string[];
  components: string[];
  routes: string[];
  packages: string[];
  tokens: string[];
  tokensSample?: string;
  entryPoints: string[];
  conventions: string[];
};

/* ---------- Compatibility ---------- */

export type DesignFindingStatus = "compatible" | "adaptation" | "conflict" | "reuse";
export type DesignFindingCategory =
  | "framework"
  | "styling"
  | "components"
  | "routes"
  | "dependencies"
  | "tokens"
  | "assets"
  | "fonts"
  | "license";

export type DesignFinding = {
  id: string;
  category: DesignFindingCategory;
  status: DesignFindingStatus;
  title: string;
  detail: string;
  evidence: string[];
  source?: string;
};

export type DesignCompatReport = {
  counts: Record<DesignFindingStatus, number>;
  findings: DesignFinding[];
  project: {
    name: string;
    frameworks: string[];
    styling: string[];
    components: string[];
    routes: string[];
    packages: string[];
  };
  design: {
    framework: string | null;
    styling: string[];
    components: string[];
    routes: string[];
    packages: string[];
    fonts: string[];
  };
  summary: string;
};

/* ---------- Selective integration ---------- */

export type DesignSelection = {
  pages: string[];
  components: string[];
  tokens: string[];
  assets: string[];
};

export type DesignScopeItem = {
  id: string;
  kind: "page" | "component" | "token" | "asset";
  name: string;
  source?: string;
  destination: string;
  requiredBy: string[];
  dependencies: string[];
  existingInProject: string[];
  conflict: boolean;
  adaptation?: string;
};

export type DesignProposalFile = {
  sourcePath: string;
  targetPath: string;
  action: "add" | "modify" | "conflict";
  bytes: number;
  lines: number;
  content: string;
  reason: string;
};

export type DesignAgentTask = {
  id: string;
  title: string;
  goal: string;
  specSections: string[];
  projectContext: string[];
  targetFiles: string[];
  changes: string[];
  constraints: string[];
  dependencies: string[];
  acceptanceCriteria: string[];
  validation: string[];
  taskMarkdown: string;
};

export type DesignProposal = {
  id: string;
  createdAt: string;
  designId: string;
  designName: string;
  source: DesignSourceInfo;
  selection: DesignSelection;
  scope: DesignScopeItem[];
  compatibility: DesignCompatReport;
  license: LicenseInfo;
  security: DesignSecurityFinding[];
  modifications: {
    createFiles: string[];
    modifyFiles: string[];
    conflictFiles: string[];
    tokenVars: Array<{ name: string; value: string }>;
    packages: DesignPackageNeed[];
    fonts: string[];
    contextGraph: { nodes: number; edges: number };
  };
  files: DesignProposalFile[];
  adaptations: string[];
  explanation: string;
  assumptions: string[];
  agentTasks: DesignAgentTask[];
  patch: string;
  engine: { mode: "local"; label: string; note: string };
};

/* ---------- Persisted integration record (stored on the Project) ---------- */

export type DesignIntegrationFile = {
  sourcePath: string;
  targetPath: string;
  bytes: number;
  lines: number;
  content: string;
};

export type DesignIntegration = {
  id: string;
  projectId: string;
  appliedAt: string;
  designId: string;
  designName: string;
  source: {
    kind: DesignImportKind;
    label: string;
    url?: string;
    owner?: string;
    repo?: string;
    commitSha?: string;
    filename?: string;
  };
  license: { spdx: string | null; name: string; state: LicenseInfo["state"] };
  selection: DesignSelection;
  files: DesignIntegrationFile[];
  tokenVars: Array<{ name: string; value: string }>;
  adaptations: string[];
  requirements: {
    packages: Array<{ name: string; version?: string }>;
    fonts: string[];
    framework: string | null;
  };
  createdNodeIds: string[];
  createdEdgeIds: string[];
  proposalId: string;
  tasksDispatched: string[];
  notes: string[];
};

export type DesignImportSummary = DesignSummary;

export type DesignAskResponse = {
  answer: string;
  citations: Array<{ label: string; detail?: string }>;
  kind: "analysis" | "recommendation" | "overview";
  engine: { mode: "local" | "model"; label: string; note: string };
};
