import { ApiError, apiRequest } from "@/lib/api-client";
import { resolveWorkspaceId } from "@/lib/project-service";
import type {
  IntegrationProposal,
  ProjectProfile,
  RepoAnalysis,
  RepoAnswer,
  RepoFileContent,
  RepositorySummary,
} from "@/lib/opensource/types";
import type { SelectionScope } from "@/lib/opensource/integration";

/* Client-side API contract for the Open Source Explorer. */

export class OpenSourceError extends Error {
  status: number;
  kind: string;
  constructor(message: string, status = 0, kind = "error") {
    super(message);
    this.name = "OpenSourceError";
    this.status = status;
    this.kind = kind;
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
    throw new OpenSourceError(
      "Could not reach the repository service. Check your connection and try again.",
      0,
      "network",
    );
  }
  const data = (await response.json().catch(() => null)) as
    | (T & { ok?: boolean; message?: string; kind?: string })
    | null;
  if (!response.ok || !data || data.ok === false) {
    throw new OpenSourceError(
      data?.message ??
        (response.status === 429
          ? "GitHub rate limit reached. Try again in a minute."
          : "The repository request failed. Try again."),
      response.status,
      data?.kind ?? "error",
    );
  }
  return data;
}

export type RepoSearchResponse = {
  items: RepositorySummary[];
  total: number;
  incomplete: boolean;
  source: string;
};

export const openSourceService = {
  async searchRepositories(
    query: string,
    options: { language?: string; sort?: "best" | "stars" | "updated"; page?: number } = {},
  ): Promise<RepoSearchResponse> {
    const params = new URLSearchParams({ q: query });
    if (options.language) params.set("language", options.language);
    const sort = options.sort && options.sort !== "best" ? options.sort : "";
    if (sort) params.set("sort", sort);
    if (options.page) params.set("page", String(options.page));
    const data = await requestJson<
      RepoSearchResponse & { ok: boolean; items: RepositorySummary[] }
    >(`/api/opensource/search?${params.toString()}`);
    return {
      items: data.items ?? [],
      total: data.total ?? 0,
      incomplete: Boolean(data.incomplete),
      source: data.source ?? "GitHub Search API",
    };
  },

  async analyze(url: string, ref?: string): Promise<RepoAnalysis> {
    const data = await requestJson<{ ok: boolean; analysis: RepoAnalysis }>(
      "/api/opensource/analyze",
      {
        method: "POST",
        body: JSON.stringify({ url, ...(ref ? { ref } : {}) }),
      },
    );
    return data.analysis;
  },

  async getFile(id: string, path: string): Promise<RepoFileContent> {
    const params = new URLSearchParams({ id, path });
    const data = await requestJson<{ ok: boolean; file: RepoFileContent }>(
      `/api/opensource/file?${params.toString()}`,
    );
    return data.file;
  },

  async ask(
    id: string,
    question: string,
    profile: ProjectProfile | null,
    nodeId?: string | null,
    context?: {
      userId?: string;
      projectId?: string;
      analysis?: RepoAnalysis;
      history?: Array<{ role: "user" | "assistant"; content: string }>;
    },
  ): Promise<RepoAnswer> {
    if (!context?.userId || !context?.projectId || !context?.analysis) {
      throw new OpenSourceError(
        "Sign in and analyze a repository inside a project to ask the assistant.",
        400,
        "validation",
      );
    }

    let retrievedFiles: Array<{ path: string; content: string }> = [];
    try {
      const cacheRes = await fetch("/api/opensource/ask", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, question, nodeId: nodeId ?? null }),
        cache: "no-store",
      });
      if (cacheRes.ok) {
        const cacheData = (await cacheRes.json().catch(() => null)) as {
          retrievedFiles?: Array<{ path: string; content: string }>;
        } | null;
        if (Array.isArray(cacheData?.retrievedFiles)) {
          retrievedFiles = cacheData.retrievedFiles;
        }
      }
    } catch {
      // Backend will still fetch manifest/source files from GitHub at commit_sha.
    }

    try {
      const workspaceId = await resolveWorkspaceId(context.userId);
      return await apiRequest<RepoAnswer>(
        `/api/v1/workspaces/${workspaceId}/projects/${context.projectId}/opensource/ask`,
        {
          method: "POST",
          body: {
            owner: context.analysis.repository.owner,
            repo: context.analysis.repository.name,
            commit_sha: context.analysis.commitSha,
            question,
            history: context.history ?? [],
            selected_node_id: nodeId ?? null,
            analysis: context.analysis,
            retrieved_files: retrievedFiles,
            project_profile: profile ?? null,
          },
        },
      );
    } catch (cause) {
      if (cause instanceof ApiError) {
        throw new OpenSourceError(cause.message, cause.status, cause.code);
      }
      throw new OpenSourceError(
        cause instanceof Error ? cause.message : "The repository assistant failed.",
        500,
        "error",
      );
    }
  },

  async scope(input: {
    id: string;
    selectedIds: string[];
    includeOptional: boolean;
    profile: ProjectProfile;
  }): Promise<SelectionScope> {
    const data = await requestJson<{ ok: boolean; scope: SelectionScope }>(
      "/api/opensource/scope",
      { method: "POST", body: JSON.stringify(input) },
    );
    return data.scope;
  },

  async prepareIntegration(input: {
    id: string;
    selectedIds: string[];
    includeOptional: boolean;
    profile: ProjectProfile;
    existingPaths: string[];
  }): Promise<IntegrationProposal> {
    const data = await requestJson<{ ok: boolean; proposal: IntegrationProposal }>(
      "/api/opensource/proposal",
      { method: "POST", body: JSON.stringify(input) },
    );
    return data.proposal;
  },

  async persistImport(
    userId: string,
    projectId: string,
    analysis: RepoAnalysis,
  ): Promise<{ id: string }> {
    const workspaceId = await resolveWorkspaceId(userId);
    return apiRequest<{ id: string }>(
      `/api/v1/workspaces/${workspaceId}/projects/${projectId}/opensource/imports`,
      {
        method: "POST",
        body: {
          owner: analysis.repository.owner,
          repo: analysis.repository.name,
          commit_sha: analysis.commitSha,
          license_spdx: analysis.license.spdx,
          analysis_payload: analysis as unknown as Record<string, unknown>,
        },
      },
    );
  },

  async persistProposal(
    userId: string,
    projectId: string,
    sourceRef: string,
    proposal: IntegrationProposal,
  ): Promise<{ id: string; status: string }> {
    const workspaceId = await resolveWorkspaceId(userId);
    return apiRequest<{ id: string; status: string }>(
      `/api/v1/workspaces/${workspaceId}/projects/${projectId}/opensource/proposals`,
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
      `/api/v1/workspaces/${workspaceId}/projects/${projectId}/opensource/proposals/${proposalId}/${decision}`,
      { method: "POST" },
    );
  },
};
