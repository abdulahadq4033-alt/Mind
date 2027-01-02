import { ApiError, apiRequest } from "@/lib/api-client";
import { resolveWorkspaceId } from "@/lib/project-service";
import type {
  DesignAskResponse,
  DesignCompatReport,
  DesignImportKind,
  DesignProjectProfile,
  DesignProposal,
  DesignRecord,
  DesignSelection,
  DesignSummary,
} from "@/lib/design/types";

/* Client-side API contract for the Design Importer. Secrets are never stored here. */

export class DesignServiceError extends Error {
  status: number;
  constructor(message: string, status = 0) {
    super(message);
    this.name = "DesignServiceError";
    this.status = status;
  }
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, {
      ...init,
      headers: {
        ...(init?.body ? { "Content-Type": "application/json" } : {}),
        ...(init?.headers ?? {}),
      },
      cache: "no-store",
    });
  } catch {
    throw new DesignServiceError("Could not reach the design service. Check your connection and try again.");
  }
  const data = (await response.json().catch(() => null)) as (T & { ok?: boolean; message?: string }) | null;
  if (!response.ok || !data || data.ok === false) {
    throw new DesignServiceError(data?.message ?? "The design request failed. Try again.", response.status);
  }
  return data;
}

export type DesignImportPayload = {
  projectId: string;
  userId: string;
  kind: DesignImportKind;
  name?: string;
  fileName?: string;
  mime?: string;
  dataBase64?: string;
  text?: string;
  url?: string;
};

export const designService = {
  async list(projectId: string, userId: string): Promise<DesignSummary[]> {
    const params = new URLSearchParams({ projectId, userId });
    const data = await requestJson<{ designs: DesignSummary[] }>(`/api/designs?${params.toString()}`);
    return data.designs ?? [];
  },

  async importDesign(payload: DesignImportPayload): Promise<DesignRecord> {
    const data = await requestJson<{ design: DesignRecord }>("/api/designs", {
      method: "POST",
      body: JSON.stringify(payload),
    });
    return data.design;
  },

  async get(id: string, projectId: string, userId: string): Promise<DesignRecord> {
    const params = new URLSearchParams({ projectId, userId });
    const data = await requestJson<{ design: DesignRecord }>(`/api/designs/${encodeURIComponent(id)}?${params.toString()}`);
    return data.design;
  },

  async update(id: string, input: { projectId: string; userId: string; name?: string; archived?: boolean }): Promise<DesignRecord> {
    const data = await requestJson<{ design: DesignRecord }>(`/api/designs/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify(input),
    });
    return data.design;
  },

  async remove(id: string, projectId: string, userId: string): Promise<void> {
    const params = new URLSearchParams({ projectId, userId });
    await requestJson(`/api/designs/${encodeURIComponent(id)}?${params.toString()}`, { method: "DELETE" });
  },

  async compatibility(record: DesignRecord, profile: DesignProjectProfile): Promise<DesignCompatReport> {
    const data = await requestJson<{ report: DesignCompatReport }>("/api/designs/compat", {
      method: "POST",
      body: JSON.stringify({ id: record.id, projectId: record.projectId, userId: record.userId, profile }),
    });
    return data.report;
  },

  async proposal(input: {
    record: DesignRecord;
    selection: DesignSelection;
    profile: DesignProjectProfile;
    existingPaths: string[];
  }): Promise<DesignProposal> {
    const data = await requestJson<{ proposal: DesignProposal }>("/api/designs/proposal", {
      method: "POST",
      body: JSON.stringify({
        id: input.record.id,
        projectId: input.record.projectId,
        userId: input.record.userId,
        selection: input.selection,
        profile: input.profile,
        existingPaths: input.existingPaths,
      }),
    });
    return data.proposal;
  },

  async ask(record: DesignRecord, question: string, profile: DesignProjectProfile | null): Promise<DesignAskResponse> {
    if (record.userId && record.projectId) {
      try {
        const workspaceId = await resolveWorkspaceId(record.userId);
        return await apiRequest<DesignAskResponse>(
          `/api/v1/workspaces/${workspaceId}/projects/${record.projectId}/designs/ask`,
          {
            method: "POST",
            body: {
              design_id: record.id,
              question,
              spec: record.spec,
              profile,
            },
          },
        );
      } catch (cause) {
        if (cause instanceof ApiError && cause.status !== 503) {
          throw new DesignServiceError(cause.message, cause.status);
        }
      }
    }
    const data = await requestJson<{ result: DesignAskResponse }>("/api/designs/ask", {
      method: "POST",
      body: JSON.stringify({ id: record.id, projectId: record.projectId, userId: record.userId, question, profile }),
    });
    return data.result;
  },

  async persistToBackend(
    userId: string,
    projectId: string,
    record: DesignRecord,
  ): Promise<{ id: string; current_revision: number }> {
    const workspaceId = await resolveWorkspaceId(userId);
    return apiRequest<{ id: string; current_revision: number }>(
      `/api/v1/workspaces/${workspaceId}/projects/${projectId}/designs`,
      {
        method: "POST",
        body: {
          name: record.name,
          kind: record.spec.source.kind,
          spec_payload: record.spec as unknown as Record<string, unknown>,
        },
      },
    );
  },

  async approveInBackend(
    userId: string,
    projectId: string,
    backendDesignId: string,
  ): Promise<{ id: string; approved_revision: number | null }> {
    const workspaceId = await resolveWorkspaceId(userId);
    return apiRequest<{ id: string; approved_revision: number | null }>(
      `/api/v1/workspaces/${workspaceId}/projects/${projectId}/designs/${backendDesignId}/approve`,
      { method: "POST" },
    );
  },

  async synthesize(
    userId: string,
    projectId: string,
    prompt: string,
    autoApprove = false,
  ): Promise<{
    proposal_id: string;
    proposal_status: string;
    design_id: string;
    design_revision: number;
    graph_revision: number;
    affected_nodes: string[];
    proposed_changes: string[];
    references_used: string[];
  }> {
    const workspaceId = await resolveWorkspaceId(userId);
    return apiRequest(
      `/api/v1/workspaces/${workspaceId}/projects/${projectId}/designs/synthesize`,
      {
        method: "POST",
        body: { prompt, auto_approve: autoApprove },
      },
    );
  },

  async persistProposal(
    userId: string,
    projectId: string,
    sourceRef: string,
    proposal: DesignProposal,
  ): Promise<{ id: string; status: string }> {
    const workspaceId = await resolveWorkspaceId(userId);
    return apiRequest<{ id: string; status: string }>(
      `/api/v1/workspaces/${workspaceId}/projects/${projectId}/designs/proposals`,
      {
        method: "POST",
        body: {
          source_ref: sourceRef,
          proposal_payload: proposal as unknown as Record<string, unknown>,
        },
      },
    );
  },

  async decideProposal(
    userId: string,
    projectId: string,
    proposalId: string,
    decision: "approve" | "reject" | "rollback",
  ): Promise<{ id: string; status: string }> {
    const workspaceId = await resolveWorkspaceId(userId);
    return apiRequest<{ id: string; status: string }>(
      `/api/v1/workspaces/${workspaceId}/projects/${projectId}/designs/proposals/${proposalId}/${decision}`,
      { method: "POST" },
    );
  },
};

export function assetUrlFor(record: DesignRecord): string | null {
  if (record.preview.kind !== "image") return null;
  const params = new URLSearchParams({
    id: record.id,
    projectId: record.projectId,
    userId: record.userId,
    name: record.preview.imageName,
  });
  return `/api/designs/asset?${params.toString()}`;
}
