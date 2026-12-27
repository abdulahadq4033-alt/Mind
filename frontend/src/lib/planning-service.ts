import { apiRequest } from "@/lib/api-client";
import { resolveWorkspaceId } from "@/lib/project-service";
import { validateProposal, type PlanningProposal } from "@/lib/workspaces";

/* ------------------------------------------------------------------ */
/* Client for /api/plan. Streams NDJSON stages and returns proposals.  */
/* ------------------------------------------------------------------ */

export type PlanStageId = "understanding" | "research" | "planning";

export const PLAN_STAGES: Array<{ id: PlanStageId; label: string }> = [
  { id: "understanding", label: "Understand your idea" },
  { id: "research", label: "Research real examples" },
  { id: "planning", label: "Build your proposal" },
];

export type PlanStage = {
  id: PlanStageId;
  label: string;
  detail: string;
  status: "pending" | "active" | "done";
};

export type PlanStageUpdate = {
  stage: PlanStageId;
  status: "start" | "done";
  label?: string;
  detail?: string;
};

export type PlanningStatus = {
  mode: "local" | "model";
  label: string;
  note: string;
  research: string;
  model?: string;
};

export class PlanningServiceError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PlanningServiceError";
  }
}

const DEFAULT_STATUS: PlanningStatus = {
  mode: "local",
  label: "Local rule-based planner",
  note: "Planner status is not available right now.",
  research: "Live GitHub Search API and verified official docs",
};

function asStatus(raw: unknown): PlanningStatus {
  if (!raw || typeof raw !== "object") return DEFAULT_STATUS;
  const data = raw as Record<string, unknown>;
  return {
    mode: data.mode === "model" ? "model" : "local",
    label: typeof data.label === "string" ? data.label : DEFAULT_STATUS.label,
    note: typeof data.note === "string" ? data.note : DEFAULT_STATUS.note,
    research:
      typeof data.research === "string" ? data.research : DEFAULT_STATUS.research,
    ...(typeof data.model === "string" ? { model: data.model } : {}),
  };
}

async function readPlanStream(
  response: Response,
  onStage?: (update: PlanStageUpdate) => void,
): Promise<{ proposal: PlanningProposal; note?: string }> {
  if (!response.ok) {
    let message = `The planning service returned HTTP ${response.status}.`;
    try {
      const data: unknown = await response.json();
      if (
        data &&
        typeof data === "object" &&
        typeof (data as { message?: unknown }).message === "string"
      ) {
        message = (data as { message: string }).message;
      }
    } catch {
      /* Keep the HTTP message. */
    }
    throw new PlanningServiceError(message);
  }
  if (!response.body) {
    throw new PlanningServiceError("The planning service returned no data.");
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  const outcome: { value: { proposal: PlanningProposal; note?: string } | null } = {
    value: null,
  };

  const handleLine = (line: string) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    let event: unknown;
    try {
      event = JSON.parse(trimmed);
    } catch {
      return;
    }
    if (!event || typeof event !== "object") return;
    const data = event as Record<string, unknown>;
    if (data.type === "stage") {
      const stage = data.stage;
      const status = data.status;
      if (
        (stage === "understanding" || stage === "research" || stage === "planning") &&
        (status === "start" || status === "done")
      ) {
        onStage?.({
          stage,
          status,
          label: typeof data.label === "string" ? data.label : undefined,
          detail: typeof data.detail === "string" ? data.detail : undefined,
        });
      }
      return;
    }
    if (data.type === "error") {
      throw new PlanningServiceError(
        typeof data.message === "string" ? data.message : "Planning failed. Try again.",
      );
    }
    if (data.type === "result") {
      const checked = validateProposal(data.proposal);
      if (!checked.ok) {
        throw new PlanningServiceError(
          checked.errors[0] ?? "The proposal did not pass validation.",
        );
      }
      outcome.value = {
        proposal: checked.value,
        note: typeof data.note === "string" ? data.note : undefined,
      };
    }
  };

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let index = buffer.indexOf("\n");
      while (index >= 0) {
        handleLine(buffer.slice(0, index));
        buffer = buffer.slice(index + 1);
        index = buffer.indexOf("\n");
      }
    }
    buffer += decoder.decode();
    if (buffer.trim()) handleLine(buffer);
  } finally {
    try {
      reader.releaseLock();
    } catch {
      /* Stream already closed. */
    }
  }

  if (!outcome.value) {
    throw new PlanningServiceError(
      "The planning stream ended before a proposal arrived. Try again.",
    );
  }
  return outcome.value;
}

function friendlyError(cause: unknown, signal?: AbortSignal): unknown {
  if (signal?.aborted) return cause;
  if (cause instanceof PlanningServiceError) return cause;
  if (typeof DOMException !== "undefined" && cause instanceof DOMException && cause.name === "AbortError") {
    return cause;
  }
  return new PlanningServiceError(
    "Could not reach the planning service. Check your connection and try again.",
  );
}

export const planningService = {
  async status(signal?: AbortSignal): Promise<PlanningStatus> {
    try {
      const response = await fetch("/api/plan", { cache: "no-store", signal });
      if (!response.ok) return DEFAULT_STATUS;
      return asStatus(await response.json());
    } catch {
      return DEFAULT_STATUS;
    }
  },

  async createPlan(
    input: { prompt: string; name?: string },
    onStage?: (update: PlanStageUpdate) => void,
    signal?: AbortSignal,
  ): Promise<PlanningProposal> {
    try {
      const response = await fetch("/api/plan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "create",
          prompt: input.prompt,
          ...(input.name?.trim() ? { name: input.name.trim() } : {}),
        }),
        signal,
      });
      const { proposal } = await readPlanStream(response, onStage);
      return proposal;
    } catch (cause) {
      throw friendlyError(cause, signal);
    }
  },

  async refinePlan(
    proposal: PlanningProposal,
    prompt: string,
    onStage?: (update: PlanStageUpdate) => void,
    signal?: AbortSignal,
  ): Promise<{ proposal: PlanningProposal; note: string }> {
    try {
      const response = await fetch("/api/plan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "refine", prompt, proposal }),
        signal,
      });
      const result = await readPlanStream(response, onStage);
      return {
        proposal: result.proposal,
        note:
          result.note ??
          result.proposal.lastChange ??
          "The proposal was updated.",
      };
    } catch (cause) {
      throw friendlyError(cause, signal);
    }
  },

  async getBackendInferenceStatus(signal?: AbortSignal): Promise<PlanningStatus> {
    try {
      const data = await apiRequest<PlanningStatus>("/api/v1/inference/status", {
        method: "GET",
        signal,
        skipAuthRedirect: true,
      });
      return asStatus(data);
    } catch {
      return DEFAULT_STATUS;
    }
  },

  async createBackendSession(
    userId: string,
    projectId: string,
    objective: string,
  ): Promise<{ id: string; status: string; proposal_id: string | null }> {
    const workspaceId = await resolveWorkspaceId(userId);
    return apiRequest<{ id: string; status: string; proposal_id: string | null }>(
      `/api/v1/workspaces/${workspaceId}/projects/${projectId}/planning/sessions`,
      {
        method: "POST",
        body: { objective },
      },
    );
  },

  async listBackendSessions(
    userId: string,
    projectId: string,
  ): Promise<{ items: Array<{ id: string; objective: string; status: string }> }> {
    const workspaceId = await resolveWorkspaceId(userId);
    return apiRequest<{ items: Array<{ id: string; objective: string; status: string }> }>(
      `/api/v1/workspaces/${workspaceId}/projects/${projectId}/planning/sessions`,
    );
  },
};
