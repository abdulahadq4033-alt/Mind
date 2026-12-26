import { makeId } from "@/lib/seed";
import type { CanvasEdge, CanvasNode, KeyValue, NodeType, Project } from "@/lib/types";
import type {
  IntegrationProposal,
  OpenSourceIntegration,
  RepoAnalysis,
  RepoNodeType,
} from "@/lib/opensource/types";
import { chooseTargetBase } from "@/lib/opensource/integration";

/* ------------------------------------------------------------------ */
/* Controlled application into the Mind project record.                */
/* The project has no local file tree: integration adds the files to    */
/* the project record under integrations/<owner>-<repo>/..., adds       */
/* canvas components, and records provenance for the Context Graph.     */
/* No existing item or imported file is overwritten.                    */
/* ------------------------------------------------------------------ */

export type ApplyIntegrationResult = {
  project: Project | null;
  note: string;
  error?: string;
};

const CANVAS_NODE_W = 208;
const CANVAS_NODE_H = 92;

export function existingIntegrationPaths(project: Project): string[] {
  return (project.openSourceIntegrations ?? []).flatMap((entry) =>
    entry.files.map((file) => file.targetPath),
  );
}

function graphNodeIdSet(project: Project): Set<string> {
  const ids = new Set<string>();
  for (const entry of project.openSourceIntegrations ?? []) {
    for (const id of entry.createdNodeIds) ids.add(id);
  }
  return ids;
}

/** Node ids created by integrations (used by the Context Graph builder). */
export function importedCanvasNodeIds(project: Project): Set<string> {
  return graphNodeIdSet(project);
}

/** Map graph-style node ids (`node:<canvasId>`) to their import record. */
export function importedNodeIndex(
  project: Project,
): Map<string, OpenSourceIntegration> {
  const map = new Map<string, OpenSourceIntegration>();
  for (const entry of project.openSourceIntegrations ?? []) {
    for (const id of entry.createdNodeIds) map.set(id, entry);
  }
  return map;
}

function canvasTypeFor(
  type: RepoNodeType,
  name: string,
  path: string | undefined,
): NodeType {
  const haystack = `${name} ${path ?? ""}`.toLowerCase();
  if (/(^|\/)(dockerfile|\.github|infra|deploy|k8s|terraform)/.test(haystack) || type === "file" && /(config|yaml|yml)$/.test(haystack) && /(deploy|infra|docker)/.test(haystack)) {
    return "infra";
  }
  if (/\b(ai|llm|openai|anthropic|langchain|embedding|agent|prompt)\b/.test(haystack)) return "ai";
  if (type === "component" || /(component|page|view|screen|layout|hook|\.tsx|\.jsx|\.vue|\.svelte)/.test(haystack)) {
    return "frontend";
  }
  if (type === "model" || /(model|schema|migration|database|repository|prisma|sql)/.test(haystack)) {
    return "database";
  }
  if (/(auth|authentication|login|logout|session|oauth|jwt|passport|bcrypt|token)/.test(haystack)) {
    return "auth";
  }
  if (type === "route" || /(route|api|endpoint|controller|handler|middleware)/.test(haystack)) {
    return "api";
  }
  return "backend";
}

export type ApplyIntegrationInput = {
  analysis: RepoAnalysis;
  proposal: IntegrationProposal;
  sourceFiles?: Map<string, string>;
};

export function applyIntegrationToProject(
  project: Project,
  proposal: IntegrationProposal,
  analysis?: RepoAnalysis | null,
): ApplyIntegrationResult {
  const now = new Date().toISOString();
  const existingPaths = existingIntegrationPaths(project);
  const integrationId = makeId("osi");

  /* Re-check target paths against the current project state. */
  let base: string | null = null;
  if (proposal.files.some((file) => existingPaths.includes(file.targetPath))) {
    base = chooseTargetBase(
      proposal.source.owner,
      proposal.source.repo,
      proposal.source.commitSha,
      existingPaths,
    );
  }
  const files = proposal.files.map((file) => ({
    sourcePath: file.sourcePath,
    targetPath: base ? `${base}/${file.sourcePath}` : file.targetPath,
    bytes: file.bytes,
    lines: file.lines,
    truncated: file.truncated,
    content: file.content,
  }));

  const adaptations: string[] = [];
  if (base) {
    adaptations.push(
      `Existing imported files were detected. Files were placed in ${base}/ to avoid overwriting them.`,
    );
  }
  if (proposal.compatibility.counts.conflict > 0) {
    adaptations.push(
      `Compatibility review needed: ${proposal.compatibility.findings
        .filter((finding) => finding.status === "conflict")
        .map((finding) => finding.title)
        .join("; ")}. The code is stored for reference and needs a port before it can run as-is.`,
    );
  }
  if (!files.some((file) => file.truncated === false) && files.length === 0) {
    return {
      project: null,
      note: "This proposal has no files to add.",
      error: "This proposal has no files to add.",
    };
  }
  if (files.some((file) => file.truncated)) {
    adaptations.push("Long files were truncated in the stored copy. Use the patch or the GitHub link for the full source.");
  }

  /* Existing canvas component names, to resolve naming conflicts explicitly. */
  const existingNames = new Set(
    project.items
      .filter((item): item is CanvasNode => item.kind === "node")
      .map((item) => item.name.trim().toLowerCase()),
  );

  type ComponentSeed = {
    name: string;
    type: RepoNodeType;
    sourcePath?: string;
  };
  const selectedComponents = proposal.selected.filter(
    (entry) =>
      entry.type !== "cluster" &&
      entry.type !== "repository" &&
      entry.type !== "external",
  );
  const seeds: ComponentSeed[] =
    selectedComponents.length > 0
      ? selectedComponents.slice(0, 12).map((entry) => ({
          name: entry.name,
          type: entry.type,
          sourcePath: entry.path,
        }))
      : proposal.requiredFiles
          .filter((file) => file.kind === "code")
          .slice(0, 8)
          .map((file) => ({
            name: file.path.slice(file.path.lastIndexOf("/") + 1).replace(/\.[^.]+$/, ""),
            type: "file" as RepoNodeType,
            sourcePath: file.path,
          }));
  if (seeds.length === 0) {
    const first = proposal.requiredFiles[0];
    if (first) {
      seeds.push({
        name: first.path.slice(first.path.lastIndexOf("/") + 1),
        type: "file",
        sourcePath: first.path,
      });
    }
  }
  if (seeds.length === 0) {
    return {
      project: null,
      note: "Select at least one module, file, or symbol before integrating.",
      error: "Select at least one component.",
    };
  }

  const canvasNodes = project.items.filter(
    (item): item is CanvasNode => item.kind === "node",
  );
  let baseX = canvasNodes.reduce((max, node) => Math.max(max, node.x + CANVAS_NODE_W), 0) + 96;
  if (canvasNodes.length === 0) baseX = 120;
  let baseY = canvasNodes.length > 0 ? 96 : 120;
  if (baseX > 2400) {
    baseX = 160;
    baseY = canvasNodes.reduce((max, node) => Math.max(max, node.y + CANVAS_NODE_H), 0) + 120;
  }

  const targetBaseSlug = files[0]?.targetPath.split("/").slice(0, 2).join("/") ?? "";
  const createdNodeIds: string[] = [];
  const createdEdgeIds: string[] = [];
  const newItems: CanvasNode[] = [];
  const idBySourcePath = new Map<string, string>();
  const idByKey = new Map<string, string>();
  let column = 0;
  let row = 0;

  seeds.forEach((seed, index) => {
    let name = seed.name.slice(0, 80);
    if (existingNames.has(name.trim().toLowerCase())) {
      const renamed = `${seed.name.slice(0, 64)} (imported)`;
      adaptations.push(
        `Renamed imported component "${seed.name}" to "${renamed}" to avoid a name collision with an existing project component.`,
      );
      name = renamed;
    }
    existingNames.add(name.trim().toLowerCase());
    const matchesFile =
      seed.sourcePath &&
      files.find((file) => file.sourcePath === seed.sourcePath);
    const canvasId = makeId("node");
    const x = baseX + column * (CANVAS_NODE_W + 36);
    const y = baseY + row * (CANVAS_NODE_H + 34);
    column += 1;
    if (column >= 4) {
      column = 0;
      row += 1;
    }
    const properties: KeyValue[] = [
      { key: "Source", value: `Open source · ${proposal.source.fullName}` },
      { key: "Repository", value: proposal.source.url },
      { key: "Commit", value: proposal.source.commitSha.slice(0, 12) },
      { key: "License", value: proposal.license.spdx ?? proposal.license.name },
      { key: "Provenance", value: "Imported open-source component" },
      { key: "Imported", value: now.slice(0, 10) },
    ];
    if (seed.sourcePath) properties.push({ key: "Source path", value: seed.sourcePath });
    if (matchesFile) properties.push({ key: "Imported file", value: matchesFile.targetPath });
    const node: CanvasNode = {
      id: canvasId,
      kind: "node",
      type: canvasTypeFor(seed.type, seed.name, seed.sourcePath),
      name,
      description: `Imported from ${proposal.source.fullName} at commit ${proposal.source.commitSha.slice(0, 7)}${seed.sourcePath ? ` (${seed.sourcePath})` : ""}. License: ${proposal.license.spdx ?? proposal.license.name}. Review compatibility and license notes in the Open Source Explorer before use.`.slice(0, 360),
      x: Math.round(x),
      y: Math.round(y),
      properties,
      config: [],
    };
    newItems.push(node);
    createdNodeIds.push(`node:${canvasId}`);
    idByKey.set(seed.sourcePath ? `file:${seed.sourcePath}` : `seed:${index}`, canvasId);
    if (seed.sourcePath && !idBySourcePath.has(seed.sourcePath)) {
      idBySourcePath.set(seed.sourcePath, canvasId);
    }
  });

  /* Edges between imported components from confirmed import edges. */
  const includedPaths = new Set(files.map((file) => file.sourcePath));
  const newEdges: CanvasEdge[] = [];
  const edgePairs = new Set<string>();
  if (analysis) {
    for (const edge of analysis.edges) {
      if (edge.type !== "imports" && edge.type !== "calls") continue;
      const sourcePath = edge.source.startsWith("file:")
        ? edge.source.slice("file:".length)
        : analysis.nodes.find((node) => node.id === edge.source)?.filePath;
      const targetPath = edge.target.startsWith("file:")
        ? edge.target.slice("file:".length)
        : analysis.nodes.find((node) => node.id === edge.target)?.filePath;
      if (!sourcePath || !targetPath) continue;
      if (!includedPaths.has(sourcePath) || !includedPaths.has(targetPath)) continue;
      const from = idBySourcePath.get(sourcePath);
      const to = idBySourcePath.get(targetPath);
      if (!from || !to || from === to) continue;
      const pair = `${from}->${to}`;
      if (edgePairs.has(pair)) continue;
      if (newEdges.length >= 24) break;
      edgePairs.add(pair);
      const canvasEdge: CanvasEdge = {
        id: makeId("edge"),
        from,
        to,
        label: edge.type === "imports" ? "imports" : "calls (inferred)",
      };
      newEdges.push(canvasEdge);
      createdEdgeIds.push(canvasEdge.id);
    }
  }
  void targetBaseSlug;

  const record: OpenSourceIntegration = {
    id: integrationId,
    projectId: project.id,
    appliedAt: now,
    repository: {
      owner: proposal.source.owner,
      repo: proposal.source.repo,
      fullName: proposal.source.fullName,
      url: proposal.source.url,
      branch: proposal.source.branch,
      commitSha: proposal.source.commitSha,
    },
    license: {
      spdx: proposal.license.spdx,
      name: proposal.license.name,
      state: proposal.license.state,
    },
    selected: proposal.selected,
    files,
    adaptations,
    requirements: {
      packages: proposal.externalPackages.map((pkg) => pkg.install),
      envVars: proposal.envVars.map((entry) => entry.name),
      config: proposal.config,
    },
    createdNodeIds,
    createdEdgeIds,
    proposalId: proposal.id,
    notes: [
      `License: ${proposal.license.spdx ?? proposal.license.name}. ${proposal.license.reuse}`,
      "Files are stored in the project record under the target paths. No existing project file was overwritten.",
      "Mind did not run repository code or repository tests.",
    ],
  };

  const addedCount = newItems.length;
  const note = `Imported ${addedCount} component${addedCount === 1 ? "" : "s"} from ${proposal.source.fullName} (${files.length} file${files.length === 1 ? "" : "s"} at ${proposal.source.commitSha.slice(0, 7)}).`;
  const nextPlanning = project.planning
    ? {
        ...project.planning,
        changeLog: [...project.planning.changeLog, note].slice(-20),
      }
    : undefined;

  return {
    project: {
      ...project,
      items: [...project.items, ...newItems],
      edges: [...project.edges, ...newEdges],
      openSourceIntegrations: [...(project.openSourceIntegrations ?? []), record],
      ...(nextPlanning ? { planning: nextPlanning } : {}),
      updatedAt: now,
    },
    note,
  };
}

export function revertIntegrationFromProject(
  project: Project,
  integrationId: string,
): ApplyIntegrationResult {
  const integrations = project.openSourceIntegrations ?? [];
  const record = integrations.find((entry) => entry.id === integrationId);
  if (!record) {
    return {
      project: null,
      note: "That integration is no longer part of this project.",
      error: "That integration is no longer part of this project.",
    };
  }
  const nodeIds = new Set(record.createdNodeIds.map((id) => id.replace(/^node:/, "")));
  const edgeIds = new Set(record.createdEdgeIds.map((id) => id.replace(/^edge:/, "")));
  const items = project.items.filter((item) => !(item.kind === "node" && nodeIds.has(item.id)));
  const edges = project.edges.filter(
    (edge) => !edgeIds.has(edge.id) && !nodeIds.has(edge.from) && !nodeIds.has(edge.to),
  );
  const removedItems = project.items.length - items.length;
  const now = new Date().toISOString();
  const note = `Removed imported components from ${record.repository.fullName} (${removedItems} canvas component${removedItems === 1 ? "" : "s"}).`;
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
      openSourceIntegrations: integrations.filter((entry) => entry.id !== integrationId),
      ...(nextPlanning ? { planning: nextPlanning } : {}),
      updatedAt: now,
    },
    note,
  };
}
