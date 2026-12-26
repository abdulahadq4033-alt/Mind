/* ------------------------------------------------------------------ */
/* MIND — OPEN SOURCE EXPLORER                                         */
/* Shared data model. Independent of the graph rendering engine.      */
/* ------------------------------------------------------------------ */

export type GraphEngineInfo = {
  mode: "local" | "model";
  label: string;
  note: string;
  model?: string;
};

/* ---------- Discovery ---------- */

export type RepositorySummary = {
  id: number;
  owner: string;
  name: string;
  fullName: string;
  url: string;
  description: string;
  language: string | null;
  languages?: Array<{ name: string; percent: number }>;
  stars: number;
  forks: number;
  openIssues: number;
  pushedAt: string;
  updatedAt: string;
  license: string | null;
  licenseName: string | null;
  defaultBranch: string;
  topics: string[];
  archived: boolean;
  sizeKb: number;
};

/* ---------- Analysis ---------- */

export type SourceEvidence = "static" | "inferred" | "proposed";

export type FileKind =
  | "code"
  | "config"
  | "docs"
  | "test"
  | "manifest"
  | "license"
  | "workflow"
  | "other";

export type RepoNodeType =
  | "repository"
  | "cluster"
  | "file"
  | "function"
  | "class"
  | "method"
  | "interface"
  | "component"
  | "route"
  | "model"
  | "external";

export type RepoEdgeType =
  | "contains"
  | "imports"
  | "calls"
  | "extends"
  | "implements"
  | "depends-on"
  | "uses"
  | "tested-by";

export type AnalysisConfidence = "high" | "medium" | "low";

export type RepoGraphNode = {
  id: string;
  type: RepoNodeType;
  name: string;
  path?: string;
  filePath?: string;
  clusterId?: string;
  parentId?: string;
  lineStart?: number;
  lineEnd?: number;
  language?: string;
  description: string;
  exported?: boolean;
  signature?: string;
  evidence: SourceEvidence;
  confidence: AnalysisConfidence;
  analysisLevel?: "symbol" | "file";
  meta?: Record<string, string>;
};

export type RepoGraphEdge = {
  id: string;
  source: string;
  target: string;
  type: RepoEdgeType;
  evidence: SourceEvidence;
  confidence: AnalysisConfidence;
  description?: string;
};

export type RepoCluster = {
  id: string;
  name: string;
  kind: string;
  description: string;
  path: string;
  fileCount: number;
  symbolCount: number;
  languages: string[];
};

export type RepoFile = {
  path: string;
  language: string;
  kind: FileKind;
  bytes: number;
  lines: number;
  clusterId: string | null;
  analyzed: boolean;
  analysisLevel: "symbol" | "file" | "none";
  symbolCount: number;
  importCount: number;
  isRoute: boolean;
  exported: string[];
  limitation?: string;
};

export type LicenseState =
  | "identified"
  | "attribution-required"
  | "additional-obligations"
  | "none-detected"
  | "review-required";

export type LicenseInfo = {
  state: LicenseState;
  spdx: string | null;
  name: string;
  file: string | null;
  copyrightNotices: string[];
  attributionRequired: boolean;
  obligations: string[];
  reuse: string;
};

export type SecurityFinding = {
  id: string;
  severity: "high" | "medium" | "low" | "info";
  category: "sensitive-file" | "script" | "pattern";
  title: string;
  path: string | null;
  line?: number;
  detail: string;
};

export type ExternalDependency = {
  name: string;
  version?: string;
  ecosystem: "npm" | "pypi" | "go" | "cargo" | "other";
  dependencyType: "runtime" | "dev" | "peer" | "unknown";
  usedBy: string[];
  declared: boolean;
};

export type EnvVar = {
  name: string;
  files: string[];
};

export type ManifestInfo = {
  path: string;
  ecosystem: string;
  name?: string;
  dependencyCount: number;
};

export type RepoAnalysis = {
  id: string;
  repository: RepositorySummary;
  commitSha: string;
  branch: string;
  analyzedAt: string;
  languages: Array<{ name: string; percent: number }>;
  nodes: RepoGraphNode[];
  edges: RepoGraphEdge[];
  clusters: RepoCluster[];
  files: RepoFile[];
  stats: {
    filesInRepo: number;
    filesAnalyzed: number;
    codeFiles: number;
    symbolCount: number;
    edgeCount: number;
    directoryCount: number;
    skippedFiles: number;
    truncated: boolean;
  };
  limits: string[];
  license: LicenseInfo;
  security: SecurityFinding[];
  externalDependencies: ExternalDependency[];
  envVars: EnvVar[];
  manifests: ManifestInfo[];
  frameworkHints: string[];
  readme: { path: string | null; excerpt: string };
  analysisEngine: {
    label: string;
    method: string;
    note: string;
  };
};

export type RepoFileContent = {
  path: string;
  content: string;
  bytes: number;
  lines: number;
  truncated: boolean;
  language: string;
  onGitHub: string;
};

/* ---------- Repository assistant ---------- */

export type RepoAnswerCitation = {
  path: string;
  lineStart?: number;
  lineEnd?: number;
  nodeId?: string;
  label: string;
};

export type RepoAnswer = {
  answer: string;
  citations: RepoAnswerCitation[];
  nodeIds: string[];
  engine: GraphEngineInfo;
  notFound?: boolean;
  followUps?: string[];
};

/* ---------- Project profile and compatibility ---------- */

export type ProjectProfile = {
  id: string;
  name: string;
  description: string;
  technologies: string[];
  signals: string[];
  nodeNames: string[];
  endpoints: string[];
  tables: string[];
  existingPackages: string[];
  clusters: string[];
};

export type CompatibilityStatus =
  | "compatible"
  | "adaptation"
  | "conflict"
  | "unknown";

export type CompatibilityFinding = {
  id: string;
  area: string;
  status: CompatibilityStatus;
  title: string;
  detail: string;
  evidence: string[];
};

export type CompatibilityReport = {
  projectStack: string[];
  repoStack: string[];
  findings: CompatibilityFinding[];
  counts: Record<CompatibilityStatus, number>;
  summary: string;
};

/* ---------- Dependency-aware selection and integration ---------- */

export type ScopeFile = {
  path: string;
  reason: string;
  kind: FileKind;
  language: string;
  bytes: number;
  clusterId: string | null;
};

export type ProposedFile = {
  sourcePath: string;
  targetPath: string;
  content: string;
  bytes: number;
  lines: number;
  truncated: boolean;
  renamed: boolean;
  conflict: boolean;
  reason: string;
};

export type IntegrationProposal = {
  id: string;
  createdAt: string;
  analysisId: string;
  source: {
    owner: string;
    repo: string;
    fullName: string;
    url: string;
    branch: string;
    commitSha: string;
    license: LicenseInfo;
    analysisTimestamp: string;
  };
  selected: Array<{
    nodeId: string;
    name: string;
    type: RepoNodeType;
    path?: string;
  }>;
  requiredFiles: ScopeFile[];
  optionalFiles: ScopeFile[];
  externalPackages: Array<{
    name: string;
    version?: string;
    ecosystem: string;
    dependencyType: string;
    install: string;
    alreadyPresent: boolean;
  }>;
  envVars: Array<{ name: string; files: string[] }>;
  config: string[];
  frameworkRequirements: string[];
  compatibility: CompatibilityReport;
  license: LicenseInfo;
  security: SecurityFinding[];
  modifications: {
    addFiles: string[];
    modifyFiles: string[];
    conflictFiles: string[];
    install: string[];
    configChanges: string[];
    contextGraph: { nodes: string[]; edges: string[] };
  };
  files: ProposedFile[];
  explanation: string;
  patch: string;
  engine: GraphEngineInfo;
};

/* ---------- Persisted integration record (stored on the Project) ---------- */

export type OpenSourceIntegrationFile = {
  sourcePath: string;
  targetPath: string;
  bytes: number;
  lines: number;
  truncated: boolean;
  content: string;
};

export type OpenSourceIntegration = {
  id: string;
  projectId: string;
  appliedAt: string;
  repository: {
    owner: string;
    repo: string;
    fullName: string;
    url: string;
    branch: string;
    commitSha: string;
  };
  license: {
    spdx: string | null;
    name: string;
    state: LicenseState;
  };
  selected: Array<{
    nodeId: string;
    name: string;
    type: RepoNodeType;
    path?: string;
  }>;
  files: OpenSourceIntegrationFile[];
  adaptations: string[];
  requirements: {
    packages: string[];
    envVars: string[];
    config: string[];
  };
  createdNodeIds: string[];
  createdEdgeIds: string[];
  proposalId: string;
  notes: string[];
};
