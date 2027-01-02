import { ApiError, apiRequest } from "@/lib/api-client";
import { resolveWorkspaceId } from "@/lib/project-service";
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

export type ActionProposal = {
  id: string;
  status: string;
  operation: string;
  target_id: string;
  target_name: string;
  target_kind: string;
  summary: string;
  current_state: Record<string, unknown>;
  proposed_state: Record<string, unknown>;
  affected_fields: string[];
  affected_dependencies: string[];
  conflicts: string[];
  reversible: boolean;
  requires_explicit_approval: boolean;
  patch: Record<string, unknown>;
};

export type GraphQueryResult = {
  answer: string;
  nodeIds: string[];
  edgeIds: string[];
  proposal: GraphChangeProposal | null;
  actionProposal: ActionProposal | null;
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

type BackendGraphQueryResponse = {
  answer: string;
  node_ids: string[];
  edge_ids: string[];
  proposal: unknown;
  action_proposal?: ActionProposal | null;
  engine: {
    mode: string;
    label: string;
    note: string;
    model?: string | null;
  };
};

type BackendNode = {
  id: string;
  key: string;
  type: string;
  title: string;
  data: Record<string, unknown>;
  status: string;
  provenance: string;
};

type BackendEdge = {
  id: string;
  source_id: string;
  target_id: string;
  type: string;
  provenance: string;
};

export const graphService = {
  async fetchBackendGraph(
    userId: string,
    projectId: string,
  ): Promise<{ nodes: BackendNode[]; edges: BackendEdge[] }> {
    const workspaceId = await resolveWorkspaceId(userId);
    const [nodesRes, edgesRes] = await Promise.all([
      apiRequest<{ items: BackendNode[] }>(
        `/api/v1/workspaces/${workspaceId}/projects/${projectId}/nodes?limit=100`,
      ),
      apiRequest<{ items: BackendEdge[] }>(
        `/api/v1/workspaces/${workspaceId}/projects/${projectId}/edges?limit=100`,
      ),
    ]);
    return { nodes: nodesRes.items, edges: edgesRes.items };
  },

  async query(
    prompt: string,
    graph: ProjectContextGraph,
    context?: {
      userId?: string;
      projectId?: string;
      history?: Array<{ role: "user" | "assistant"; content: string }>;
      selections?: Array<{
        id: string;
        kind: string;
        module: string;
        name: string;
        description?: string;
        metadata?: Record<string, unknown>;
      }>;
      pendingProposal?: ActionProposal | null;
    },
  ): Promise<GraphQueryResult> {
    if (!context?.userId || !context?.projectId) {
      throw new GraphServiceError("Sign in and open a project to query the backend graph.");
    }
    try {
      const workspaceId = await resolveWorkspaceId(context.userId);
      const snapshot = graphSnapshotForQuery(graph);
      const result = await apiRequest<BackendGraphQueryResponse>(
        `/api/v1/workspaces/${workspaceId}/projects/${context.projectId}/analysis/query`,
        {
          method: "POST",
          body: {
            prompt,
            nodes: snapshot.nodes,
            edges: snapshot.edges,
            history: context.history ?? [],
            selections: context.selections ?? [],
            pending_proposal: context.pendingProposal ?? null,
          },
        },
      );
      const engine = readEngine(result.engine);
      return {
        answer: result.answer,
        nodeIds: stringArray(result.node_ids),
        edgeIds: stringArray(result.edge_ids),
        proposal: readProposal(result.proposal, engine),
        actionProposal: result.action_proposal ?? null,
        engine,
      };
    } catch (cause) {
      if (cause instanceof ApiError) {
        throw new GraphServiceError(cause.message);
      }
      throw new GraphServiceError(
        cause instanceof Error ? cause.message : "Could not reach the Mind graph service.",
      );
    }
  },

  async approveAction(
    userId: string,
    projectId: string,
    proposalId: string,
  ): Promise<{ result: Record<string, unknown>; project: Record<string, unknown> }> {
    const workspaceId = await resolveWorkspaceId(userId);
    return apiRequest<{ result: Record<string, unknown>; project: Record<string, unknown> }>(
      `/api/v1/workspaces/${workspaceId}/projects/${projectId}/actions/${proposalId}/approve`,
      { method: "POST" },
    );
  },

  async rejectAction(
    userId: string,
    projectId: string,
    proposalId: string,
  ): Promise<{ proposal_id: string; status: string }> {
    const workspaceId = await resolveWorkspaceId(userId);
    return apiRequest<{ proposal_id: string; status: string }>(
      `/api/v1/workspaces/${workspaceId}/projects/${projectId}/actions/${proposalId}/reject`,
      { method: "POST" },
    );
  },
};

/* Re-export for components that only import this service. */
export { CATEGORY_META };
