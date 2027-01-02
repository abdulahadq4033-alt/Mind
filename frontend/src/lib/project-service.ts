import { ApiError, apiRequest } from "@/lib/api-client";
import { ACTIVITY_MESSAGES, buildTemplate, getTemplate } from "@/lib/seed";
import { deriveSchema, normalizeSchema } from "@/lib/schema";
import type {
  Activity,
  ActivityKind,
  CanvasViewport,
  Project,
  ProjectPlan,
  ProjectStatus,
  TemplateId,
} from "@/lib/types";
import type { ProjectPlanning, WorkspaceDefinition } from "@/lib/workspaces";

type BackendWorkspace = {
  id: string;
  name: string;
};

type BackendWorkspaceList = {
  items: BackendWorkspace[];
  next_cursor: string | null;
};

type BackendProject = {
  id: string;
  workspace_id: string;
  name: string;
  description: string;
  template_id: string;
  status: string;
  category: string | null;
  workspace_state: Record<string, unknown>;
  current_revision: number;
  created_at: string | null;
  updated_at: string | null;
  last_accessed_at: string | null;
};

type BackendProjectList = {
  items: BackendProject[];
  next_cursor: string | null;
};

type BackendActivity = {
  id: string;
  workspace_id: string;
  project_id: string;
  project_name: string;
  kind: string;
  message: string;
  created_at: string;
};

type BackendActivityList = {
  items: BackendActivity[];
};

const EMPTY_PLAN: ProjectPlan = {
  endpoints: [],
  tables: [],
  security: [],
  infrastructure: [],
  docs: [],
};

const workspaceCache = new Map<string, string>();

export function clearWorkspaceCache(): void {
  workspaceCache.clear();
}

export async function resolveWorkspaceId(userId: string): Promise<string> {
  const cached = workspaceCache.get(userId);
  if (cached) return cached;

  const list = await apiRequest<BackendWorkspaceList>("/api/v1/workspaces?limit=50");
  if (list.items.length > 0) {
    workspaceCache.set(userId, list.items[0].id);
    return list.items[0].id;
  }

  const created = await apiRequest<BackendWorkspace>("/api/v1/workspaces", {
    method: "POST",
    body: { name: "Default Workspace" },
  });
  workspaceCache.set(userId, created.id);
  return created.id;
}

function normalizePlan(rawPlan: unknown): ProjectPlan {
  const record =
    rawPlan && typeof rawPlan === "object" && !Array.isArray(rawPlan)
      ? (rawPlan as Partial<ProjectPlan>)
      : {};
  return {
    endpoints: Array.isArray(record.endpoints) ? record.endpoints : [],
    tables: Array.isArray(record.tables) ? record.tables : [],
    security: Array.isArray(record.security) ? record.security : [],
    infrastructure: Array.isArray(record.infrastructure) ? record.infrastructure : [],
    docs: Array.isArray(record.docs) ? record.docs : [],
  };
}

function normalizeItems(rawItems: unknown): Project["items"] {
  if (!Array.isArray(rawItems)) return [];
  return rawItems.map((entry, idx) => {
    if (!entry || typeof entry !== "object") return entry;
    const item = entry as Record<string, unknown>;
    if (item.kind === "node") {
      return {
        ...item,
        id: typeof item.id === "string" && item.id ? item.id : `node-${idx + 1}`,
        name:
          (typeof item.name === "string" && item.name.trim()) ||
          (typeof item.title === "string" && item.title.trim()) ||
          `Component ${idx + 1}`,
        description:
          (typeof item.description === "string" ? item.description : "") ||
          (typeof item.summary === "string" ? item.summary : ""),
        properties: Array.isArray(item.properties) ? item.properties : [],
        config: Array.isArray(item.config) ? item.config : [],
      };
    }
    return item;
  }) as Project["items"];
}

function normalizeEdges(rawEdges: unknown): Project["edges"] {
  if (!Array.isArray(rawEdges)) return [];
  return rawEdges
    .filter((entry): entry is Record<string, unknown> => Boolean(entry) && typeof entry === "object")
    .map((edge, idx) => ({
      ...edge,
      id: typeof edge.id === "string" && edge.id ? edge.id : `edge-${idx + 1}`,
      from: String(edge.from ?? edge.source ?? ""),
      to: String(edge.to ?? edge.target ?? ""),
      label: typeof edge.label === "string" ? edge.label : "depends_on",
    }))
    .filter((edge) => edge.from && edge.to && edge.from !== edge.to) as Project["edges"];
}

function toFrontendProject(raw: BackendProject): Project {
  const state = (raw.workspace_state ?? {}) as Partial<Project>;
  const plan = normalizePlan(state.plan);
  const schema = state.schema ? normalizeSchema(state.schema) : deriveSchema(plan);
  const now = new Date().toISOString();

  return {
    id: raw.id,
    name: raw.name,
    description: raw.description ?? "",
    templateId: (raw.template_id as TemplateId) || "blank",
    status: (raw.status as ProjectStatus) || "Active",
    createdAt: raw.created_at ?? now,
    updatedAt: raw.updated_at ?? now,
    lastAccessedAt: raw.last_accessed_at ?? undefined,
    items: normalizeItems(state.items),
    edges: normalizeEdges(state.edges),
    plan,
    viewport: state.viewport,
    schema,
    schemaViewport: state.schemaViewport,
    category: raw.category ?? undefined,
    workspaces: Array.isArray(state.workspaces) ? state.workspaces : undefined,
    planning: state.planning,
    openSourceIntegrations: Array.isArray(state.openSourceIntegrations)
      ? state.openSourceIntegrations
      : undefined,
    designImports: Array.isArray(state.designImports) ? state.designImports : undefined,
    uiFlows: Array.isArray(state.uiFlows) ? state.uiFlows : undefined,
  };
}

function extractWorkspaceState(project: Project): Record<string, unknown> {
  return {
    items: project.items,
    edges: project.edges,
    plan: project.plan,
    ...(project.viewport ? { viewport: project.viewport } : {}),
    ...(project.schema ? { schema: project.schema } : {}),
    ...(project.schemaViewport ? { schemaViewport: project.schemaViewport } : {}),
    ...(project.workspaces ? { workspaces: project.workspaces } : {}),
    ...(project.planning ? { planning: project.planning } : {}),
    ...(project.openSourceIntegrations
      ? { openSourceIntegrations: project.openSourceIntegrations }
      : {}),
    ...(project.designImports ? { designImports: project.designImports } : {}),
    ...(project.uiFlows ? { uiFlows: project.uiFlows } : {}),
  };
}

export const projectService = {
  async listWorkspaces(): Promise<BackendWorkspace[]> {
    const list = await apiRequest<BackendWorkspaceList>("/api/v1/workspaces?limit=100");
    return list.items;
  },

  async createWorkspace(userId: string, name: string): Promise<BackendWorkspace> {
    const created = await apiRequest<BackendWorkspace>("/api/v1/workspaces", {
      method: "POST",
      body: { name },
    });
    workspaceCache.set(userId, created.id);
    return created;
  },

  setActiveWorkspace(userId: string, workspaceId: string): void {
    workspaceCache.set(userId, workspaceId);
  },

  async listProjects(userId: string): Promise<Project[]> {
    const workspaceId = await resolveWorkspaceId(userId);
    const list = await apiRequest<BackendProjectList>(
      `/api/v1/workspaces/${workspaceId}/projects?limit=100`,
    );
    if (!list || !Array.isArray(list.items)) {
      throw new ApiError("Unexpected project list response from Mind backend.", {
        status: 502,
        code: "invalid_response",
      });
    }
    return list.items
      .map(toFrontendProject)
      .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
  },

  async getProject(userId: string, projectId: string): Promise<Project | null> {
    const workspaceId = await resolveWorkspaceId(userId);
    try {
      const raw = await apiRequest<BackendProject>(
        `/api/v1/workspaces/${workspaceId}/projects/${projectId}`,
      );
      const updated = await apiRequest<BackendProject>(
        `/api/v1/workspaces/${workspaceId}/projects/${projectId}`,
        {
          method: "PATCH",
          body: { touch_accessed: true },
        },
      ).catch(() => raw);
      return toFrontendProject(updated);
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 404) {
        return null;
      }
      throw cause;
    }
  },

  async createProject(
    userId: string,
    input: {
      name: string;
      description: string;
      templateId: TemplateId;
      category?: string;
      workspaces?: WorkspaceDefinition[];
      planning?: ProjectPlanning;
    },
  ): Promise<Project> {
    const workspaceId = await resolveWorkspaceId(userId);
    const template = getTemplate(input.templateId);
    const content = buildTemplate(input.templateId);
    const schema = deriveSchema(content.plan);
    const status: ProjectStatus = input.templateId === "blank" ? "Planning" : "Active";

    const workspaceState: Record<string, unknown> = {
      items: content.items,
      edges: content.edges,
      plan: content.plan,
      schema,
      ...(input.workspaces?.length ? { workspaces: input.workspaces } : {}),
      ...(input.planning ? { planning: input.planning } : {}),
    };

    const created = await apiRequest<BackendProject>(
      `/api/v1/workspaces/${workspaceId}/projects`,
      {
        method: "POST",
        body: {
          name: input.name.trim(),
          description: input.description.trim() || template.description,
          template_id: input.templateId,
          status,
          category: input.category?.trim() || null,
          workspace_state: workspaceState,
        },
      },
    );
    return toFrontendProject(created);
  },

  async saveProject(
    userId: string,
    project: Project,
    options: { touch?: boolean; activityKind?: ActivityKind | null } = {},
  ): Promise<Project> {
    const workspaceId = await resolveWorkspaceId(userId);
    const updated = await apiRequest<BackendProject>(
      `/api/v1/workspaces/${workspaceId}/projects/${project.id}`,
      {
        method: "PATCH",
        body: {
          name: project.name,
          description: project.description,
          status: project.status,
          category: project.category ?? null,
          workspace_state: extractWorkspaceState(project),
          touch_accessed: options.touch !== false,
          ...(options.activityKind
            ? {
                activity_kind: options.activityKind,
                activity_message: ACTIVITY_MESSAGES[options.activityKind],
              }
            : {}),
        },
      },
    );
    return toFrontendProject(updated);
  },

  async saveViewport(
    userId: string,
    projectId: string,
    viewport: CanvasViewport,
  ): Promise<void> {
    const current = await this.getProject(userId, projectId);
    if (!current) return;
    await this.saveProject(userId, { ...current, viewport }, { touch: false });
  },

  async saveSchemaViewport(
    userId: string,
    projectId: string,
    viewport: CanvasViewport,
  ): Promise<void> {
    const current = await this.getProject(userId, projectId);
    if (!current) return;
    await this.saveProject(
      userId,
      { ...current, schemaViewport: viewport },
      { touch: false },
    );
  },

  async deleteProject(userId: string, projectId: string): Promise<void> {
    const workspaceId = await resolveWorkspaceId(userId);
    await apiRequest<void>(`/api/v1/workspaces/${workspaceId}/projects/${projectId}`, {
      method: "DELETE",
    });
  },

  async listActivity(userId: string, limit = 8): Promise<Activity[]> {
    const workspaceId = await resolveWorkspaceId(userId);
    const list = await apiRequest<BackendActivityList>(
      `/api/v1/workspaces/${workspaceId}/projects/activity?limit=${limit}`,
    );
    if (!list || !Array.isArray(list.items)) {
      throw new ApiError("Unexpected activity response from Mind backend.", {
        status: 502,
        code: "invalid_response",
      });
    }
    return list.items.map((item) => ({
      id: item.id,
      projectId: item.project_id,
      projectName: item.project_name,
      kind: (item.kind as ActivityKind) || "architecture",
      message: item.message,
      at: item.created_at,
    }));
  },
};
