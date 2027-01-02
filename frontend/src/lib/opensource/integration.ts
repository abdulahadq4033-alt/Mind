import { getCachedFile } from "@/lib/opensource/store";
import { analyzeCompatibility, techForPackage } from "@/lib/opensource/compatibility";
import type {
  CompatibilityFinding,
  CompatibilityReport,
  CompatibilityStatus,
  FileKind,
  GraphEngineInfo,
  IntegrationProposal,
  OpenSourceIntegration,
  ProjectProfile,
  ProposedFile,
  RepoAnalysis,
  RepoGraphNode,
  RepoNodeType,
  ScopeFile,
  SecurityFinding,
} from "@/lib/opensource/types";

/* ------------------------------------------------------------------ */
/* Dependency-aware selection -> smallest viable integration unit      */
/* ------------------------------------------------------------------ */

export const LOCAL_ENGINE: GraphEngineInfo = {
  mode: "local",
  label: "Local integration planner",
  note: "Dependencies, compatibility, and license notes come from the pinned repository analysis and rule checks. No AI model is connected.",
};

const MAX_REQUIRED_FILES = 80;
const MAX_PROPOSED_FILES = 110;
const MAX_FILE_CONTENT = 160_000;
const MAX_PATCH_BYTES = 1_400_000;

export type ScopePackage = {
  name: string;
  version?: string;
  ecosystem: string;
  dependencyType: string;
  install: string;
  alreadyPresent: boolean;
};

export type SelectionScope = {
  selected: IntegrationProposal["selected"];
  requiredFiles: ScopeFile[];
  optionalFiles: ScopeFile[];
  externalPackages: ScopePackage[];
  envVars: Array<{ name: string; files: string[] }>;
  config: string[];
  frameworkRequirements: string[];
  limitations: string[];
  counts: {
    selected: number;
    requiredFiles: number;
    optionalFiles: number;
    external: number;
    envVars: number;
    totalFiles: number;
    totalBytes: number;
  };
};

type SelectedNode = { nodeId: string; name: string; type: RepoNodeType; path?: string; node: RepoGraphNode };

function resolveSelected(analysis: RepoAnalysis, selectedIds: string[]): SelectedNode[] {
  const result: SelectedNode[] = [];
  const seen = new Set<string>();
  for (const id of selectedIds) {
    if (seen.has(id)) continue;
    seen.add(id);
    const node = analysis.nodes.find((entry) => entry.id === id);
    if (!node) continue;
    result.push({
      nodeId: node.id,
      name: node.name,
      type: node.type,
      path: node.filePath ?? node.path,
      node,
    });
  }
  return result;
}

function primaryFilePaths(analysis: RepoAnalysis, selected: SelectedNode[]): string[] {
  const files = new Set<string>();
  const filePaths = new Set(analysis.files.map((file) => file.path));
  for (const entry of selected) {
    const node = entry.node;
    if (node.type === "repository") {
      for (const file of analysis.files) {
        if (file.kind === "code" || file.kind === "test") files.add(file.path);
      }
    } else if (node.type === "cluster") {
      if (node.id === "cluster:external-dependencies") continue;
      for (const file of analysis.files) {
        if (file.clusterId === node.id && (file.kind === "code" || file.kind === "test" || file.kind === "config")) {
          files.add(file.path);
        }
      }
    } else if (node.type === "external") {
      /* Selecting a package alone has no source files. */
      continue;
    } else if (node.filePath && filePaths.has(node.filePath)) {
      files.add(node.filePath);
    }
  }
  return [...files].sort();
}

function installCommand(ecosystem: string, name: string, version: string | undefined, dev: boolean): string {
  const spec = version && /^[\d^~>=<]/.test(version) ? `${name}@${version}` : name;
  if (ecosystem === "npm") return `npm install ${dev ? "-D " : ""}${spec}`;
  if (ecosystem === "pypi") return `pip install ${spec}`;
  if (ecosystem === "go") return `go get ${name}`;
  if (ecosystem === "cargo") return `cargo add ${name}`;
  return `install ${name}`;
}

function packagePresent(profile: ProjectProfile, name: string): boolean {
  if (profile.signals.includes(name.toLowerCase())) return true;
  const tech = techForPackage(name);
  return Boolean(tech && profile.signals.includes(tech.toLowerCase()));
}

export function computeSelectionScope(
  analysis: RepoAnalysis,
  selectedIds: string[],
  includeOptional: boolean,
  profile: ProjectProfile,
): SelectionScope {
  const selected = resolveSelected(analysis, selectedIds);
  const limitations: string[] = [];
  const fileByPath = new Map(analysis.files.map((file) => [file.path, file]));
  const nodeIdByFilePath = new Map<string, string>();
  for (const node of analysis.nodes) {
    if (node.type === "file" && node.filePath) nodeIdByFilePath.set(node.filePath, node.id);
  }

  const importEdges = analysis.edges.filter(
    (edge) => edge.type === "imports" && edge.source.startsWith("file:") && edge.target.startsWith("file:"),
  );
  const importsFrom = new Map<string, Array<{ target: string; dynamic: boolean; evidence: string }>>();
  for (const edge of importEdges) {
    const source = edge.source.slice("file:".length);
    const target = edge.target.slice("file:".length);
    const list = importsFrom.get(source) ?? [];
    list.push({
      target,
      dynamic: edge.description === "dynamic import",
      evidence: edge.evidence,
    });
    importsFrom.set(source, list);
  }

  /* Primary selection -> required closure through static internal imports. */
  const primary = primaryFilePaths(analysis, selected).filter((path) => fileByPath.has(path));
  if (selected.length > 0 && primary.length === 0) {
    limitations.push(
      "The selection has no source files of its own. Select a module, file, or symbol to bring code.",
    );
  }
  const requiredReasons = new Map<string, string>();
  const queue: string[] = [];
  for (const path of primary) {
    const file = fileByPath.get(path);
    const reason =
      file?.kind === "test"
        ? "Selected test file"
        : file?.kind === "config"
          ? "Selected configuration file"
          : "Selected component";
    requiredReasons.set(path, reason);
    queue.push(path);
  }
  let truncatedClosure = false;
  while (queue.length > 0) {
    const current = queue.shift()!;
    const file = fileByPath.get(current);
    if (!file) continue;
    for (const imp of importsFrom.get(current) ?? []) {
      if (imp.dynamic) continue;
      const target = fileByPath.get(imp.target);
      if (!target) continue;
      const isStyleOrAsset =
        target.kind === "other" && /\.(css|scss|less|svg|json)$/i.test(target.path);
      if (target.kind !== "code" && target.kind !== "config" && !isStyleOrAsset) continue;
      if (requiredReasons.has(imp.target)) continue;
      if (requiredReasons.size >= MAX_REQUIRED_FILES) {
        truncatedClosure = true;
        continue;
      }
      requiredReasons.set(
        imp.target,
        `Imported by ${current.slice(current.lastIndexOf("/") + 1)}${imp.evidence === "inferred" ? " (inferred import path)" : ""}`,
      );
      queue.push(imp.target);
    }
  }
  if (truncatedClosure) {
    limitations.push(
      `The dependency closure is large. Integration stops at ${MAX_REQUIRED_FILES} files. Review the remaining imports manually.`,
    );
  }

  const toScopeFile = (path: string, reason: string): ScopeFile | null => {
    const file = fileByPath.get(path);
    if (!file) return null;
    return {
      path,
      reason,
      kind: file.kind as FileKind,
      language: file.language,
      bytes: file.bytes,
      clusterId: file.clusterId,
    };
  };

  const requiredFiles: ScopeFile[] = [...requiredReasons.entries()]
    .map(([path, reason]) => toScopeFile(path, reason))
    .filter((file): file is ScopeFile => Boolean(file))
    .sort((a, b) => a.path.localeCompare(b.path));

  /* Optional files: tests, dynamic imports, inferred call targets. */
  const optionalReasons = new Map<string, string>();
  const requiredSet = new Set(requiredReasons.keys());
  const addOptional = (path: string, reason: string) => {
    if (requiredSet.has(path) || optionalReasons.has(path)) return;
    const file = fileByPath.get(path);
    if (!file || file.kind === "docs") return;
    optionalReasons.set(path, reason);
  };
  for (const path of requiredSet) {
    const fileNodeId = nodeIdByFilePath.get(path);
    if (fileNodeId) {
      for (const edge of analysis.edges) {
        if (edge.type !== "tested-by" || edge.source !== fileNodeId) continue;
        const target = edge.target.slice("file:".length);
        addOptional(target, `Tests ${path.slice(path.lastIndexOf("/") + 1)}`);
      }
    }
    for (const imp of importsFrom.get(path) ?? []) {
      if (imp.dynamic) {
        addOptional(imp.target, `Loaded dynamically by ${path.slice(path.lastIndexOf("/") + 1)}`);
      }
    }
  }
  const requiredSymbolIds = new Set(
    analysis.nodes
      .filter((node) => node.filePath && requiredSet.has(node.filePath) && node.type !== "file")
      .map((node) => node.id),
  );
  for (const edge of analysis.edges) {
    if (edge.type !== "calls" || edge.evidence !== "inferred") continue;
    if (!requiredSymbolIds.has(edge.source)) continue;
    const targetNode = analysis.nodes.find((node) => node.id === edge.target);
    if (!targetNode?.filePath) continue;
    if (requiredSet.has(targetNode.filePath)) continue;
    addOptional(
      targetNode.filePath,
      `Referenced by name from ${edge.source.split("#")[1]?.split("@")[0] ?? "a selected component"} (inferred)`,
    );
  }
  /* Optional files only make sense when their own imports stay small. Cap at 24. */
  const optionalFiles: ScopeFile[] = [...optionalReasons.entries()]
    .slice(0, 24)
    .map(([path, reason]) => toScopeFile(path, reason))
    .filter((file): file is ScopeFile => Boolean(file))
    .sort((a, b) => a.path.localeCompare(b.path));

  const includedPaths = new Set([
    ...requiredSet,
    ...(includeOptional ? optionalFiles.map((file) => file.path) : []),
  ]);

  /* External packages used by the included files. */
  const externalPackages: ScopePackage[] = [];
  const seenPackages = new Set<string>();
  for (const dep of analysis.externalDependencies) {
    const used = dep.usedBy.some((path) => includedPaths.has(path));
    const declaredOnlyDev = dep.dependencyType === "dev" && !includeOptional;
    if (!used) continue;
    if (declaredOnlyDev) continue;
    const key = `${dep.ecosystem}:${dep.name}`;
    if (seenPackages.has(key)) continue;
    seenPackages.add(key);
    const dev = dep.dependencyType === "dev";
    externalPackages.push({
      name: dep.name,
      version: dep.version,
      ecosystem: dep.ecosystem,
      dependencyType: dep.dependencyType,
      install: installCommand(dep.ecosystem, dep.name, dep.version, dev),
      alreadyPresent: packagePresent(profile, dep.name),
    });
    if (externalPackages.length >= 40) break;
  }

  const envVars = analysis.envVars
    .filter((entry) => entry.files.some((path) => includedPaths.has(path)))
    .map((entry) => ({
      name: entry.name,
      files: entry.files.filter((path) => includedPaths.has(path)).slice(0, 6),
    }));

  const configFiles = [...includedPaths]
    .filter((path) => fileByPath.get(path)?.kind === "config")
    .sort();

  const techSet = new Set<string>();
  for (const pkg of externalPackages) {
    const tech = techForPackage(pkg.name);
    if (tech) techSet.add(tech);
  }
  const runtimes = new Set<string>();
  for (const path of includedPaths) {
    const language = fileByPath.get(path)?.language;
    if (language === "TypeScript" || language === "JavaScript") runtimes.add("Node.js runtime");
    else if (language === "Python") runtimes.add("Python runtime");
    else if (language === "Go") runtimes.add("Go runtime");
    else if (language === "Rust") runtimes.add("Rust toolchain");
    else if (language === "Java") runtimes.add("JVM");
  }
  const frameworkRequirements = [...new Set([...runtimes, ...techSet])];

  const totalBytes = [...includedPaths].reduce(
    (sum, path) => sum + (fileByPath.get(path)?.bytes ?? 0),
    0,
  );

  return {
    selected: selected.map(({ nodeId, name, type, path }) => ({ nodeId, name, type, path })),
    requiredFiles,
    optionalFiles,
    externalPackages,
    envVars,
    config: configFiles,
    frameworkRequirements,
    limitations,
    counts: {
      selected: selected.length,
      requiredFiles: requiredFiles.length,
      optionalFiles: optionalFiles.length,
      external: externalPackages.length,
      envVars: envVars.length,
      totalFiles: includedPaths.size,
      totalBytes,
    },
  };
}

/* ------------------------------------------------------------------ */
/* Paths, diffs, and proposal generation                               */
/* ------------------------------------------------------------------ */

function safeSlug(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "") || "repo";
}

/** Choose a fresh directory so an integration never overwrites existing files. */
export function chooseTargetBase(
  owner: string,
  repo: string,
  commitSha: string,
  existingPaths: string[],
): string {
  const existing = new Set(existingPaths);
  const base = `integrations/${safeSlug(owner)}-${safeSlug(repo)}`;
  const collides = (candidate: string) =>
    [...existing].some((path) => path === candidate || path.startsWith(`${candidate}/`));
  if (!collides(base)) return base;
  let candidate = `${base}-${commitSha.slice(0, 7)}`;
  if (!collides(candidate)) return candidate;
  let counter = 2;
  while (collides(`${candidate}-${counter}`)) counter += 1;
  return `${candidate}-${counter}`;
}

export function buildUnifiedPatch(
  files: Array<{ targetPath: string; content: string }>,
): string {
  const parts: string[] = [];
  let total = 0;
  for (const file of files) {
    const lines = file.content.split("\n");
    const header = [
      `diff --git a/${file.targetPath} b/${file.targetPath}`,
      "new file mode 100644",
      "--- /dev/null",
      `+++ b/${file.targetPath}`,
      `@@ -0,0 +1,${lines.length} @@`,
    ];
    const body = lines.map((line) => `+${line}`);
    const chunk = [...header, ...body].join("\n");
    if (total + chunk.length > MAX_PATCH_BYTES) {
      parts.push(
        `# Patch truncated: remaining files are listed in the proposal but not in this patch.\n`,
      );
      break;
    }
    parts.push(chunk);
    total += chunk.length;
  }
  return parts.join("\n") + "\n";
}

function hashString(value: string): string {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}

function mergeCompatibility(
  report: CompatibilityReport,
  extra: CompatibilityFinding[],
): CompatibilityReport {
  if (extra.length === 0) return report;
  const findings = [...report.findings, ...extra];
  const counts: Record<CompatibilityStatus, number> = {
    compatible: 0,
    adaptation: 0,
    conflict: 0,
    unknown: 0,
  };
  for (const finding of findings) counts[finding.status] += 1;
  const parts: string[] = [];
  if (counts.compatible) parts.push(`${counts.compatible} compatible`);
  if (counts.adaptation) parts.push(`${counts.adaptation} need adaptation`);
  if (counts.conflict) parts.push(`${counts.conflict} conflict${counts.conflict === 1 ? "" : "s"}`);
  if (counts.unknown) parts.push(`${counts.unknown} need confirmation`);
  return { ...report, findings, counts, summary: parts.join(" · ") };
}

export type ProposalInput = {
  analysis: RepoAnalysis;
  selectedIds: string[];
  includeOptional: boolean;
  profile: ProjectProfile;
  existingPaths: string[];
  existingIntegrations?: OpenSourceIntegration[];
};

export function buildIntegrationProposal(input: ProposalInput): IntegrationProposal {
  const { analysis, selectedIds, includeOptional, profile, existingPaths } = input;
  const scope = computeSelectionScope(analysis, selectedIds, includeOptional, profile);
  const base = chooseTargetBase(
    analysis.repository.owner,
    analysis.repository.name,
    analysis.commitSha,
    existingPaths,
  );

  const fileByPath = new Map(analysis.files.map((file) => [file.path, file]));
  const included = [
    ...scope.requiredFiles,
    ...(includeOptional ? scope.optionalFiles : []),
  ].slice(0, MAX_PROPOSED_FILES);

  const files: ProposedFile[] = included.map((entry) => {
    const raw = getCachedFile(analysis.id, entry.path) ?? "";
    const truncated = raw.length > MAX_FILE_CONTENT;
    const content = truncated ? raw.slice(0, MAX_FILE_CONTENT) : raw;
    const targetPath = `${base}/${entry.path}`;
    return {
      sourcePath: entry.path,
      targetPath,
      content,
      bytes: entry.bytes,
      lines: content ? content.split("\n").length : fileByPath.get(entry.path)?.lines ?? 0,
      truncated,
      renamed: false,
      conflict: false,
      reason: entry.reason,
    };
  });

  /* Name overlap with existing project components (informational, not a file overwrite). */
  const extraFindings: CompatibilityFinding[] = [];
  const lowerNodes = new Set(profile.nodeNames.map((name) => name.toLowerCase()));
  const overlapping = scope.selected
    .filter((entry) => entry.type !== "cluster" && entry.type !== "repository" && entry.type !== "external")
    .filter((entry) => lowerNodes.has(entry.name.toLowerCase()))
    .map((entry) => entry.name);
  if (overlapping.length > 0) {
    extraFindings.push({
      id: "name-overlap",
      area: "Existing components",
      status: "adaptation",
      title: `Name overlap with existing project components (${overlapping.slice(0, 3).join(", ")})`,
      detail: "The project already has components with these names. Mind keeps imported components separate and marks them as imported, so you can resolve the overlap explicitly.",
      evidence: overlapping.slice(0, 6).map((name) => `Existing component: ${name}`),
    });
  }
  if (existingPaths.some((path) => path.startsWith(`integrations/${safeSlug(analysis.repository.owner)}-${safeSlug(analysis.repository.name)}/`))) {
    extraFindings.push({
      id: "previous-import",
      area: "Existing integrations",
      status: "adaptation",
      title: "This repository was integrated before",
      detail: `Existing imported files are untouched. The new files go to ${base}/ at commit ${analysis.commitSha.slice(0, 7)}.`,
      evidence: [`Target directory: ${base}/`],
    });
  }

  const scopePaths = included.map((entry) => entry.path);
  const compatibility = mergeCompatibility(
    analyzeCompatibility(analysis, scopePaths, profile),
    extraFindings,
  );

  const scopePathSet = new Set(scopePaths);
  const security: SecurityFinding[] = analysis.security
    .filter((finding) => finding.category === "sensitive-file" || !finding.path || scopePathSet.has(finding.path))
    .slice(0, 18);

  const patch = buildUnifiedPatch(files.map((file) => ({ targetPath: file.targetPath, content: file.content })));

  /* Preview of the Project Context Graph additions. */
  const selectedNames = scope.selected
    .filter((entry) => entry.type !== "cluster" && entry.type !== "repository" && entry.type !== "external")
    .map((entry) => entry.name)
    .slice(0, 12);
  const graphComponentNames =
    selectedNames.length > 0
      ? selectedNames
      : scope.requiredFiles
          .filter((file) => file.kind === "code")
          .slice(0, 8)
          .map((file) => {
            const baseName = file.path.slice(file.path.lastIndexOf("/") + 1);
            return baseName.replace(/\.[^.]+$/, "");
          });
  const graphEdgesPreview: string[] = [];
  for (const entry of scope.selected.slice(0, 4)) {
    if (entry.type === "cluster") {
      graphEdgesPreview.push(`${entry.name} contains imported components`);
    }
  }
  graphEdgesPreview.push(`${analysis.repository.fullName} (open source) supplies these components`);

  /* Explanation text */
  const lines: string[] = [];
  const repoLabel = analysis.repository.fullName;
  lines.push(
    `This proposal adds ${scope.counts.selected} selected component${scope.counts.selected === 1 ? "" : "s"} from ${repoLabel} at commit ${analysis.commitSha.slice(0, 7)} (${analysis.license.name}${analysis.license.spdx ? `, ${analysis.license.spdx}` : ""}).`,
  );
  lines.push(
    `The integration unit is ${included.length} file${included.length === 1 ? "" : "s"} (${scope.requiredFiles.length} required${includeOptional ? `, ${scope.optionalFiles.length} optional included` : scope.optionalFiles.length ? `, ${scope.optionalFiles.length} optional not included` : ""}). Required files are the selected components plus every file they import.`,
  );
  if (scope.optionalFiles.length > 0 && !includeOptional) {
    lines.push(
      `Optional files are not included: ${scope.optionalFiles.slice(0, 5).map((file) => file.path).join(", ")}${scope.optionalFiles.length > 5 ? ", …" : ""}. Enable optional dependencies when you want tests or lazily loaded files.`,
    );
  }
  if (scope.externalPackages.length > 0) {
    lines.push(
      `External packages: ${scope.externalPackages.slice(0, 8).map((pkg) => pkg.name).join(", ")}${scope.externalPackages.length > 8 ? ", …" : ""}.`,
    );
  } else {
    lines.push("No external packages are needed by the scoped files.");
  }
  if (scope.envVars.length > 0) {
    lines.push(`Environment variables to configure: ${scope.envVars.map((entry) => entry.name).join(", ")}.`);
  }
  lines.push(`Compatibility with ${profile.name}: ${compatibility.summary}.`);
  for (const finding of compatibility.findings) {
    if (finding.status === "conflict" || finding.status === "adaptation") {
      lines.push(`- ${finding.title}: ${finding.detail}`);
    }
  }
  lines.push(`License: ${analysis.license.reuse}`);
  if (analysis.license.obligations.length > 0) {
    lines.push(`Obligations: ${analysis.license.obligations.join(" ")}`);
  }
  lines.push(
    `Files are placed under ${base}/ to match their original layout, so relative imports stay valid and no existing project file is overwritten.`,
  );
  lines.push(
    "Approval adds the files to the project record and the Project Context Graph with open-source provenance. Mind does not execute repository code or run repository tests. Rollback removes the imported files and graph nodes created by this integration.",
  );

  const id = `osp-${hashString(
    `${analysis.id}|${[...selectedIds].sort().join(",")}|${includeOptional ? "opt" : "req"}|${base}`,
  )}`;

  return {
    id,
    createdAt: new Date().toISOString(),
    analysisId: analysis.id,
    source: {
      owner: analysis.repository.owner,
      repo: analysis.repository.name,
      fullName: repoLabel,
      url: analysis.repository.url,
      branch: analysis.branch,
      commitSha: analysis.commitSha,
      license: analysis.license,
      analysisTimestamp: analysis.analyzedAt,
    },
    selected: scope.selected,
    requiredFiles: scope.requiredFiles,
    optionalFiles: scope.optionalFiles,
    externalPackages: scope.externalPackages,
    envVars: scope.envVars,
    config: scope.config,
    frameworkRequirements: scope.frameworkRequirements,
    compatibility,
    license: analysis.license,
    security,
    modifications: {
      addFiles: files.map((file) => file.targetPath),
      modifyFiles: [],
      conflictFiles: files.filter((file) => file.conflict).map((file) => file.targetPath),
      install: scope.externalPackages.map((pkg) => pkg.install),
      configChanges: [
        ...scope.envVars.map((entry) => `Set ${entry.name}`),
        ...scope.config.map((path) => `Add config ${path}`),
      ],
      contextGraph: {
        nodes: graphComponentNames,
        edges: graphEdgesPreview,
      },
    },
    files,
    explanation: lines.join("\n"),
    patch,
    engine: LOCAL_ENGINE,
  };
}

export function scopeFileKindLabel(kind: FileKind): string {
  switch (kind) {
    case "code":
      return "Source";
    case "test":
      return "Test";
    case "config":
      return "Config";
    case "manifest":
      return "Manifest";
    case "docs":
      return "Docs";
    case "license":
      return "License";
    case "workflow":
      return "Workflow";
    default:
      return "File";
  }
}
