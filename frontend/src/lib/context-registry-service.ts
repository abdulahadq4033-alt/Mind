import { apiRequest } from "@/lib/api-client";
import { resolveWorkspaceId } from "@/lib/project-service";

export const CONTEXT_ATTACHMENT_TYPES = [
  "specification",
  "requirement",
  "technical_documentation",
  "github_repository",
  "repository_file",
  "repository_directory",
  "selected_repository_component",
  "code_snippet",
  "api_contract",
  "database_schema",
  "mcp_tool_reference",
  "dependency",
  "implementation_task",
  "validation_criteria",
  "test_case",
  "generated_artifact",
] as const;

export type ContextAttachmentType = (typeof CONTEXT_ATTACHMENT_TYPES)[number];

export type ContextAttachmentItem = {
  id: string;
  project_id: string;
  node_id: string;
  attachment_type: ContextAttachmentType;
  title: string;
  source: string;
  content: string | null;
  external_ref: string | null;
  metadata: Record<string, unknown>;
  version: number;
  provenance: string;
  permission_scope: string;
  created_at: string | null;
  updated_at: string | null;
};

export type ContextVersionItem = {
  id: string;
  version: number;
  previous_value: Record<string, unknown> | null;
  updated_value: Record<string, unknown>;
  actor: string;
  reason: string;
  task_id: string | null;
  created_at: string | null;
};

export type NodeContextBundle = {
  revision: number;
  node: {
    id: string;
    key: string;
    type: string;
    title: string;
    status: string;
    provenance: string;
    data: Record<string, unknown>;
  };
  dependencies: Array<{
    direction: string;
    edge_type: string;
    node_id: string;
    key: string;
    type: string;
    title: string;
  }>;
  attachment_references: ContextAttachmentItem[];
  implementation_tasks: Array<{
    id: string;
    key: string;
    title: string;
    status: string;
  }>;
  associated_tools: Array<{
    attachment_id: string;
    tool_id: string;
    name: string;
    description: string;
    required_permissions: string[];
    confirmation_required: boolean;
    available: boolean;
  }>;
};

export const contextRegistryService = {
  async getNodeContext(
    userId: string,
    projectId: string,
    nodeId: string,
  ): Promise<NodeContextBundle> {
    const workspaceId = await resolveWorkspaceId(userId);
    return apiRequest<NodeContextBundle>(
      `/api/v1/workspaces/${workspaceId}/projects/${projectId}/context/nodes/${nodeId}`,
    );
  },

  async listNodeAttachments(
    userId: string,
    projectId: string,
    nodeId: string,
  ): Promise<ContextAttachmentItem[]> {
    const workspaceId = await resolveWorkspaceId(userId);
    const res = await apiRequest<{ items: ContextAttachmentItem[] }>(
      `/api/v1/workspaces/${workspaceId}/projects/${projectId}/context/nodes/${nodeId}/attachments`,
    );
    return res.items;
  },

  async createAttachment(
    userId: string,
    projectId: string,
    payload: {
      node_id: string;
      attachment_type: ContextAttachmentType;
      title: string;
      content?: string;
      external_ref?: string;
      metadata?: Record<string, unknown>;
      permission_scope?: "public_project" | "authorized_agent" | "human_only";
      reason?: string;
    },
  ): Promise<ContextAttachmentItem> {
    const workspaceId = await resolveWorkspaceId(userId);
    return apiRequest<ContextAttachmentItem>(
      `/api/v1/workspaces/${workspaceId}/projects/${projectId}/context/attachments`,
      { method: "POST", body: payload },
    );
  },

  async deleteAttachment(
    userId: string,
    projectId: string,
    attachmentId: string,
  ): Promise<void> {
    const workspaceId = await resolveWorkspaceId(userId);
    await apiRequest(
      `/api/v1/workspaces/${workspaceId}/projects/${projectId}/context/attachments/${attachmentId}`,
      { method: "DELETE" },
    );
  },

  async listVersions(
    userId: string,
    projectId: string,
    attachmentId: string,
  ): Promise<ContextVersionItem[]> {
    const workspaceId = await resolveWorkspaceId(userId);
    const res = await apiRequest<{ items: ContextVersionItem[] }>(
      `/api/v1/workspaces/${workspaceId}/projects/${projectId}/context/attachments/${attachmentId}/versions`,
    );
    return res.items;
  },
};
