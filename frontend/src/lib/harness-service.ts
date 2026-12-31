import { apiRequest } from "@/lib/api-client";
import { resolveWorkspaceId } from "@/lib/project-service";

export type HarnessRunItem = {
  id: string;
  project_id: string;
  objective: string;
  workspace_section: string;
  status: "running" | "waiting_for_approval" | "completed" | "failed" | "cancelled";
  context_refs: Array<Record<string, unknown>>;
  task_plan: Array<{ step: number; title: string; status: string }>;
  tool_calls: Array<{ tool: string; permission_tier: string; status: string; summary: string }>;
  pending_approval: {
    tool: string;
    permission_tier: string;
    instruction: string;
    reason: string;
  } | null;
  files_changed: string[];
  verification_results: Record<string, unknown>;
  summary: string;
  error_message: string | null;
};

export const harnessService = {
  async startRun(
    userId: string,
    projectId: string,
    objective: string,
    workspaceSection: string,
  ): Promise<HarnessRunItem> {
    const workspaceId = await resolveWorkspaceId(userId);
    return apiRequest<HarnessRunItem>(
      `/api/v1/workspaces/${workspaceId}/projects/${projectId}/harness/runs`,
      { method: "POST", body: { objective, workspace_section: workspaceSection } },
    );
  },

  async approveRun(
    userId: string,
    projectId: string,
    runId: string,
  ): Promise<HarnessRunItem> {
    const workspaceId = await resolveWorkspaceId(userId);
    return apiRequest<HarnessRunItem>(
      `/api/v1/workspaces/${workspaceId}/projects/${projectId}/harness/runs/${runId}/approve`,
      { method: "POST" },
    );
  },

  async cancelRun(
    userId: string,
    projectId: string,
    runId: string,
  ): Promise<HarnessRunItem> {
    const workspaceId = await resolveWorkspaceId(userId);
    return apiRequest<HarnessRunItem>(
      `/api/v1/workspaces/${workspaceId}/projects/${projectId}/harness/runs/${runId}/cancel`,
      { method: "POST" },
    );
  },
};
