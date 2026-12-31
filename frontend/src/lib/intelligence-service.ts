import { apiRequest } from "@/lib/api-client";
import { resolveWorkspaceId } from "@/lib/project-service";

export type IntelligenceStatus = {
  project_id: string;
  indexed_file_count: number;
  chunk_count: number;
  languages: string[];
  embedding_status: {
    model: string;
    device: string;
    loaded: boolean;
    error: string | null;
  };
  risk_prediction: {
    available: boolean;
    status: string;
    labeled_samples: number;
  };
};

export type SemanticSearchHit = {
  chunk_id: string;
  file_path: string;
  language: string;
  symbol_name: string | null;
  symbol_kind: string;
  start_line: number;
  end_line: number;
  content: string;
  score: number;
};

export type ArchitectureFindingItem = {
  component: string;
  finding_type: string;
  severity: string;
  description: string;
  certainty: string;
};

export const intelligenceService = {
  async getStatus(userId: string, projectId: string): Promise<IntelligenceStatus> {
    const workspaceId = await resolveWorkspaceId(userId);
    return apiRequest<IntelligenceStatus>(
      `/api/v1/workspaces/${workspaceId}/projects/${projectId}/intelligence/status`,
    );
  },

  async searchCode(
    userId: string,
    projectId: string,
    query: string,
  ): Promise<{ results: SemanticSearchHit[] }> {
    const workspaceId = await resolveWorkspaceId(userId);
    return apiRequest<{ results: SemanticSearchHit[] }>(
      `/api/v1/workspaces/${workspaceId}/projects/${projectId}/intelligence/search?q=${encodeURIComponent(query)}`,
    );
  },

  async analyzeArchitecture(
    userId: string,
    projectId: string,
  ): Promise<{ node_count: number; edge_count: number; findings: ArchitectureFindingItem[] }> {
    const workspaceId = await resolveWorkspaceId(userId);
    return apiRequest<{ node_count: number; edge_count: number; findings: ArchitectureFindingItem[] }>(
      `/api/v1/workspaces/${workspaceId}/projects/${projectId}/intelligence/analyze`,
      { method: "POST" },
    );
  },
};
