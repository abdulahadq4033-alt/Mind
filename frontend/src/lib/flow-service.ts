import { apiRequest } from "@/lib/api-client";
import { resolveWorkspaceId } from "@/lib/project-service";

export type BackendFlowGraph = {
  id: string;
  project_id: string;
  name: string;
  graph_payload: Record<string, unknown>;
  created_at: string;
  updated_at: string;
};

export type FlowAnalysisResult = {
  node_count: number;
  edge_count: number;
  is_cyclic: boolean;
  dead_end_node_ids: string[];
  unreachable_page_ids: string[];
  cycle_count: number;
  non_intentional_cycles: string[][];
};

export const flowService = {
  async list(userId: string, projectId: string): Promise<BackendFlowGraph[]> {
    const workspaceId = await resolveWorkspaceId(userId);
    return apiRequest<BackendFlowGraph[]>(
      `/api/v1/workspaces/${workspaceId}/projects/${projectId}/flows`,
    );
  },

  async create(
    userId: string,
    projectId: string,
    input: { name: string; graph_payload: Record<string, unknown> },
  ): Promise<BackendFlowGraph> {
    const workspaceId = await resolveWorkspaceId(userId);
    return apiRequest<BackendFlowGraph>(
      `/api/v1/workspaces/${workspaceId}/projects/${projectId}/flows`,
      { method: "POST", body: input },
    );
  },

  async update(
    userId: string,
    projectId: string,
    flowId: string,
    input: { name?: string; graph_payload?: Record<string, unknown> },
  ): Promise<BackendFlowGraph> {
    const workspaceId = await resolveWorkspaceId(userId);
    return apiRequest<BackendFlowGraph>(
      `/api/v1/workspaces/${workspaceId}/projects/${projectId}/flows/${flowId}`,
      { method: "PATCH", body: input },
    );
  },

  async remove(userId: string, projectId: string, flowId: string): Promise<void> {
    const workspaceId = await resolveWorkspaceId(userId);
    await apiRequest<void>(
      `/api/v1/workspaces/${workspaceId}/projects/${projectId}/flows/${flowId}`,
      { method: "DELETE" },
    );
  },

  async analyze(
    userId: string,
    projectId: string,
    flowId: string,
  ): Promise<FlowAnalysisResult> {
    const workspaceId = await resolveWorkspaceId(userId);
    return apiRequest<FlowAnalysisResult>(
      `/api/v1/workspaces/${workspaceId}/projects/${projectId}/flows/${flowId}/analyze`,
      { method: "POST" },
    );
  },
};
