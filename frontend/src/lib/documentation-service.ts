import { apiRequest } from "@/lib/api-client";
import { resolveWorkspaceId } from "@/lib/project-service";

export type ProjectDocumentItem = {
  id: string;
  project_id: string;
  filename: string;
  file_ext: string;
  file_size_bytes: number;
  ingestion_status: "pending" | "processing" | "processed" | "failed";
  error_message: string | null;
  version: number;
  last_processed_at: string | null;
  created_at: string;
  extracted_preview: string;
};

export type DocumentProposalItem = {
  id: string;
  project_id: string;
  document_id: string;
  status: "pending" | "approved" | "rejected" | "partially_approved";
  summary: string;
  extracted_data: {
    summary?: string;
    requirements?: Array<{ title?: string; kind?: string; detail?: string; evidence?: string }>;
    components?: Array<{ name?: string; type?: string; description?: string; evidence?: string }>;
    tables?: Array<{ name?: string; columns?: string[]; detail?: string; evidence?: string }>;
    endpoints?: Array<{ method?: string; path?: string; summary?: string; evidence?: string }>;
    security?: Array<{ control?: string; detail?: string; evidence?: string }>;
    infrastructure?: Array<{ service?: string; detail?: string; evidence?: string }>;
    conflicts?: Array<{ existing?: string; incoming?: string; reason?: string }>;
  };
  impact_analysis: {
    affected_workspaces?: string[];
    new_components?: string[];
    affected_components?: string[];
    conflicts?: Array<{ existing?: string; incoming?: string; reason?: string }>;
    evidence?: string[];
  };
  applied_items: string[];
  reviewed_at: string | null;
  created_at: string;
};

export const documentationService = {
  async list(
    userId: string,
    projectId: string,
  ): Promise<{ documents: ProjectDocumentItem[]; proposals: DocumentProposalItem[] }> {
    const workspaceId = await resolveWorkspaceId(userId);
    return apiRequest(`/api/v1/workspaces/${workspaceId}/projects/${projectId}/documents`);
  },

  async upload(
    userId: string,
    projectId: string,
    file: File,
  ): Promise<{ document: ProjectDocumentItem; proposal: DocumentProposalItem | null }> {
    const workspaceId = await resolveWorkspaceId(userId);
    const formData = new FormData();
    formData.append("file", file);
    return apiRequest(
      `/api/v1/workspaces/${workspaceId}/projects/${projectId}/documents/upload`,
      { method: "POST", body: formData },
    );
  },

  async reprocess(
    userId: string,
    projectId: string,
    documentId: string,
  ): Promise<{ document: ProjectDocumentItem; proposal: DocumentProposalItem | null }> {
    const workspaceId = await resolveWorkspaceId(userId);
    return apiRequest(
      `/api/v1/workspaces/${workspaceId}/projects/${projectId}/documents/${documentId}/reprocess`,
      { method: "POST" },
    );
  },

  async remove(userId: string, projectId: string, documentId: string): Promise<void> {
    const workspaceId = await resolveWorkspaceId(userId);
    await apiRequest(
      `/api/v1/workspaces/${workspaceId}/projects/${projectId}/documents/${documentId}`,
      { method: "DELETE" },
    );
  },

  async approveProposal(
    userId: string,
    projectId: string,
    proposalId: string,
    selectedCategories?: string[],
  ): Promise<{ proposal: DocumentProposalItem }> {
    const workspaceId = await resolveWorkspaceId(userId);
    return apiRequest(
      `/api/v1/workspaces/${workspaceId}/projects/${projectId}/documents/proposals/${proposalId}/approve`,
      {
        method: "POST",
        body: selectedCategories ? { selected_categories: selectedCategories } : {},
      },
    );
  },

  async rejectProposal(
    userId: string,
    projectId: string,
    proposalId: string,
  ): Promise<{ proposal: DocumentProposalItem }> {
    const workspaceId = await resolveWorkspaceId(userId);
    return apiRequest(
      `/api/v1/workspaces/${workspaceId}/projects/${projectId}/documents/proposals/${proposalId}/reject`,
      { method: "POST" },
    );
  },
};
