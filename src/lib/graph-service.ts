import {
  CATEGORY_META,
  GRAPH_CATEGORIES,
  GRAPH_NODE_TYPE_LABELS,
  RELATIONSHIP_LABELS,
  graphSnapshotForQuery,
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
/* Client for /api/graph/query.                                        */
/* The graph model stays the source of truth; this service only sends  */
/* a sanitized snapshot and validates the response.                    */
/* ------------------------------------------------------------------ */

export type GraphQueryResult = {
  answer: string;
  nodeIds: string[];
  edgeIds: string[];
  proposal: GraphChangeProposal | null;
  engine: GraphEngineInfo;
};

export class GraphServiceError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "GraphServiceError";
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function stringArray(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((entry): entry is string => typeof entry === "string")
    : [];
}

function readEngine(value: unknown): GraphEngineInfo {
  if (!isRecord(value)) {
    return {
      mode: "local",
      label: "Local graph analyzer",
      note: "No AI model is connected.",
    };
  }
  return {
    mode: value.mode === "model" ? "model" : "local",
    label: typeof value.label === "string" ? value.label : "Local graph analyzer",
    note: typeof value.note === "string" ? value.note : "",
    ...(typeof value.model === "string" ? { model: value.model } : {}),
  };
}

function readNode(value: unknown): ContextNode | null {
  if (!isRecord(value)) return null;
  const id = typeof value.id === "string" ? value.id : "";
  const name = typeof value.name === "string" ? value.name : "";
  if (!id || !name) return null;
  const type = (
    typeof value.type === "string" && value.type in GRAPH_NODE_TYPE_LABELS
      ? value.type
      : "custom"
  ) as GraphNodeType;
  const category = (
    typeof value.category === "string" &&
    (GRAPH_CATEGORIES as string[]).includes(value.category)
      ? value.category
      : "architecture"
  ) as GraphCategory;
  const status = (
    ["confirmed", "proposed", "discovered", "deprecated"].includes(
      String(value.status),
    )
      ? value.status
      : "proposed"
  ) as ContextStatus;
  const metadata: Record<string, string> = {};
  if (isRecord(value.metadata)) {
    for (const [key, entry] of Object.entries(value.metadata)) {
      if (typeof entry === "string") metadata[key] = entry;
    }
  }
  return {
    id,
    projectId: typeof value.projectId === "string" ? value.projectId : "project",
    name,
    type,
    category,
    description: typeof value.description === "string" ? value.description : "",
    status,
    parentId: typeof value.parentId === "string" ? value.parentId : null,
    metadata,
    source: typeof value.source === "string" ? value.source : "",
    provenance: (
      typeof value.provenance === "string" ? value.provenance : "ai-proposal"
    ) as ContextProvenance,
    createdAt: typeof value.createdAt === "string" ? value.createdAt : "",
    updatedAt: typeof value.updatedAt === "string" ? value.updatedAt : "",
  };
}

function readProposal(value: unknown, fallbackEngine: GraphEngineInfo): GraphChangeProposal | null {
  if (!isRecord(value)) return null;
  const title = typeof value.title === "string" ? value.title : "";
  const summary = typeof value.summary === "string" ? value.summary : "";
  if (!title || !summary) return null;
  const addNodes = Array.isArray(value.addNodes)
    ? value.addNodes
        .map(readNode)
        .filter((node): node is ContextNode => Boolean(node))
        .map((node) => ({ ...node, status: "proposed" as const }))
    : [];
  const addEdges: ContextEdge[] = Array.isArray(value.addEdges)
    ? value.addEdges.flatMap((entry) => {
        if (!isRecord(entry)) return [];
        const id = typeof entry.id === "string" ? entry.id : "";
        const sourceNodeId =
          typeof entry.sourceNodeId === "string" ? entry.sourceNodeId : "";
        const targetNodeId =
          typeof entry.targetNodeId === "string" ? entry.targetNodeId : "";
        if (!id || !sourceNodeId || !targetNodeId) return [];
        const relationshipType = (
          typeof entry.relationshipType === "string" &&
          entry.relationshipType in RELATIONSHIP_LABELS
            ? entry.relationshipType
            : "connects-to"
        ) as ContextRelationship;
        return [
          {
            id,
            projectId:
              typeof entry.projectId === "string" ? entry.projectId : "project",
            sourceNodeId,
            targetNodeId,
            relationshipType,
            description:
              typeof entry.description === "string" ? entry.description : "",
            provenance: "ai-proposal" as const,
            status: "proposed" as const,
          },
        ];
      })
    : [];
  if (addNodes.length === 0 && addEdges.length === 0 && stringArray(value.removeNodes).length === 0) {
    return null;
  }
  const modifyNodes = Array.isArray(value.modifyNodes)
    ? value.modifyNodes.flatMap((entry) => {
        if (!isRecord(entry)) return [];
        const nodeId = typeof entry.nodeId === "string" ? entry.nodeId : "";
        const change = typeof entry.change === "string" ? entry.change : "";
        return nodeId && change ? [{ nodeId, change }] : [];
      })
    : [];
  return {
    id: typeof value.id === "string" ? value.id : `proposal:${Date.now()}`,
    title,
    summary,
    impact: typeof value.impact === "string" ? value.impact : "",
    addNodes,
    addEdges,
    modifyNodes,
    removeNodes: stringArray(value.removeNodes),
    removeEdges: stringArray(value.removeEdges),
    engine: readEngine(value.engine ?? fallbackEngine),
    createdAt: typeof value.createdAt === "string" ? value.createdAt : "",
  };
}

export const graphService = {
  async query(
    prompt: string,
    graph: ProjectContextGraph,
  ): Promise<GraphQueryResult> {
    let response: Response;
    try {
      response = await fetch("/api/graph/query", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prompt,
          graph: graphSnapshotForQuery(graph),
        }),
      });
    } catch {
      throw new GraphServiceError(
        "Could not reach the graph service. Check your connection and try again.",
      );
    }
    let data: unknown = null;
    try {
      data = await response.json();
    } catch {
      data = null;
    }
    if (!response.ok) {
      const message =
        isRecord(data) && typeof data.message === "string"
          ? data.message
          : `The graph service returned HTTP ${response.status}.`;
      throw new GraphServiceError(message);
    }
    const result = isRecord(data) ? data.result : null;
    if (!isRecord(result) || typeof result.answer !== "string") {
      throw new GraphServiceError("The graph service returned an invalid response.");
    }
    const engine = readEngine(result.engine);
    return {
      answer: result.answer,
      nodeIds: stringArray(result.nodeIds),
      edgeIds: stringArray(result.edgeIds),
      proposal: readProposal(result.proposal, engine),
      engine,
    };
  },
};

/* Re-export for components that only import this service. */
export { CATEGORY_META };
