import {
  ACTIVITY_MESSAGES,
  buildSeedActivity,
  buildSeedProjects,
  buildTemplate,
  getTemplate,
  makeId,
} from "@/lib/seed";
import { deriveSchema, normalizeSchema } from "@/lib/schema";
import type {
  Activity,
  ActivityKind,
  CanvasViewport,
  Project,
  TemplateId,
} from "@/lib/types";
import type {
  ProjectPlanning,
  WorkspaceDefinition,
} from "@/lib/workspaces";

type UserWorkspace = {
  projects: Project[];
  activity: Activity[];
};

type WorkspaceStore = Record<string, UserWorkspace>;

const STORE_KEY = "mind.preview.workspace.v1";

function clone<T>(value: T): T {
  return structuredClone(value);
}

function hasStorage(): boolean {
  return typeof window !== "undefined";
}

function readStore(): WorkspaceStore {
  if (!hasStorage()) return {};
  try {
    const raw = window.localStorage.getItem(STORE_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === "object" ? (parsed as WorkspaceStore) : {};
  } catch {
    return {};
  }
}

function writeStore(store: WorkspaceStore) {
  if (!hasStorage()) return;
  try {
    window.localStorage.setItem(STORE_KEY, JSON.stringify(store));
  } catch {
    throw new Error("This browser blocked local storage. Changes were not saved.");
  }
}

function ensureWorkspace(store: WorkspaceStore, userId: string): UserWorkspace {
  const existing = store[userId];
  if (
    existing &&
    Array.isArray(existing.projects) &&
    Array.isArray(existing.activity)
  ) {
    return existing;
  }
  const seeded: UserWorkspace = {
    projects: buildSeedProjects(),
    activity: buildSeedActivity(),
  };
  store[userId] = seeded;
  writeStore(store);
  return seeded;
}

function pushActivity(
  workspace: UserWorkspace,
  projectId: string,
  projectName: string,
  kind: ActivityKind,
  coalesce: boolean,
) {
  const now = Date.now();
  const latest = workspace.activity[0];
  if (
    coalesce &&
    latest &&
    latest.projectId === projectId &&
    latest.kind === kind &&
    now - new Date(latest.at).getTime() < 90_000
  ) {
    workspace.activity[0] = {
      ...latest,
      projectName,
      at: new Date(now).toISOString(),
    };
    return;
  }
  workspace.activity.unshift({
    id: makeId("activity"),
    projectId,
    projectName,
    kind,
    message: ACTIVITY_MESSAGES[kind],
    at: new Date(now).toISOString(),
  });
  workspace.activity = workspace.activity.slice(0, 48);
}

function slugify(value: string): string {
  const slug = value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 24);
  return slug || "project";
}

export const projectService = {
  async listProjects(userId: string): Promise<Project[]> {
    const store = readStore();
    const workspace = ensureWorkspace(store, userId);
    return clone(
      [...workspace.projects].sort(
        (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime(),
      ),
    );
  },

  async getProject(userId: string, projectId: string): Promise<Project | null> {
    const store = readStore();
    const workspace = ensureWorkspace(store, userId);
    const project = workspace.projects.find((item) => item.id === projectId);
    if (!project) return null;
    project.lastAccessedAt = new Date().toISOString();
    // Older projects store only table names and column names. Add the visual
    // schema once, so the database editor can open them without data loss.
    if (!project.schema) {
      project.schema = deriveSchema(project.plan);
    } else {
      project.schema = normalizeSchema(project.schema);
    }
    writeStore(store);
    return clone(project);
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
    const store = readStore();
    const workspace = ensureWorkspace(store, userId);
    const template = getTemplate(input.templateId);
    const content = buildTemplate(input.templateId);
    const now = new Date().toISOString();
    const category = input.category?.trim();
    const project: Project = {
      id: makeId(slugify(input.name)),
      name: input.name.trim(),
      description: input.description.trim() || template.description,
      templateId: input.templateId,
      status: input.templateId === "blank" ? "Planning" : "Active",
      createdAt: now,
      updatedAt: now,
      lastAccessedAt: now,
      items: content.items,
      edges: content.edges,
      plan: content.plan,
      schema: deriveSchema(content.plan),
      ...(category ? { category } : {}),
      ...(input.workspaces?.length ? { workspaces: input.workspaces } : {}),
      ...(input.planning ? { planning: input.planning } : {}),
    };
    workspace.projects.unshift(project);
    pushActivity(workspace, project.id, project.name, "planning", false);
    writeStore(store);
    return clone(project);
  },

  async saveProject(
    userId: string,
    project: Project,
    options: { touch?: boolean; activityKind?: ActivityKind | null } = {},
  ): Promise<Project> {
    const store = readStore();
    const workspace = ensureWorkspace(store, userId);
    const index = workspace.projects.findIndex((item) => item.id === project.id);
    if (index === -1) {
      throw new Error("This project no longer exists.");
    }
    const next = clone(project);
    if (options.touch !== false) {
      next.updatedAt = new Date().toISOString();
    }
    workspace.projects[index] = next;
    if (options.activityKind) {
      pushActivity(workspace, next.id, next.name, options.activityKind, true);
    }
    writeStore(store);
    return clone(next);
  },

  async saveViewport(
    userId: string,
    projectId: string,
    viewport: CanvasViewport,
  ): Promise<void> {
    const store = readStore();
    const workspace = ensureWorkspace(store, userId);
    const index = workspace.projects.findIndex((item) => item.id === projectId);
    if (index === -1) return;
    workspace.projects[index] = {
      ...workspace.projects[index],
      viewport,
    };
    writeStore(store);
  },

  async saveSchemaViewport(
    userId: string,
    projectId: string,
    viewport: CanvasViewport,
  ): Promise<void> {
    const store = readStore();
    const workspace = ensureWorkspace(store, userId);
    const index = workspace.projects.findIndex((item) => item.id === projectId);
    if (index === -1) return;
    workspace.projects[index] = {
      ...workspace.projects[index],
      schemaViewport: viewport,
    };
    writeStore(store);
  },

  async deleteProject(userId: string, projectId: string): Promise<void> {
    const store = readStore();
    const workspace = ensureWorkspace(store, userId);
    workspace.projects = workspace.projects.filter((item) => item.id !== projectId);
    workspace.activity = workspace.activity.filter(
      (item) => item.projectId !== projectId,
    );
    writeStore(store);
  },

  async listActivity(userId: string, limit = 8): Promise<Activity[]> {
    const store = readStore();
    const workspace = ensureWorkspace(store, userId);
    return clone(workspace.activity.slice(0, limit));
  },
};
