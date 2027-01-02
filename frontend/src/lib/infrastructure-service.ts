import { apiRequest } from "@/lib/api-client";
import { resolveWorkspaceId } from "@/lib/project-service";

export type InfraResource = {
  id: string;
  name: string;
  resource_type: string;
  layer: string;
  status: string;
  provider: string;
  description: string;
  config: Record<string, unknown>;
  env_vars: string[];
  security_notes: string;
  position_3d: { x: number; y: number; z: number };
  position_2d?: { x: number; y: number };
  group?: string;
};

export type InfraConnection = {
  id: string;
  source: string;
  target: string;
  protocol: string;
  port: number;
  kind: string;
};

export type InfraBlueprint = {
  resources: InfraResource[];
  connections: InfraConnection[];
  source: string;
  analysis: {
    resource_count: number;
    connection_count: number;
    cycles: string[][];
    single_points_of_failure: Array<{ id: string; name: string; in_degree: number }>;
  };
};

export const infrastructureService = {
  async getBlueprint(userId: string, projectId: string): Promise<InfraBlueprint> {
    const workspaceId = await resolveWorkspaceId(userId);
    return apiRequest<InfraBlueprint>(
      `/api/v1/workspaces/${workspaceId}/projects/${projectId}/infrastructure`,
    );
  },

  async saveBlueprint(
    userId: string,
    projectId: string,
    resources: InfraResource[],
    connections: InfraConnection[],
  ): Promise<InfraBlueprint> {
    const workspaceId = await resolveWorkspaceId(userId);
    return apiRequest<InfraBlueprint>(
      `/api/v1/workspaces/${workspaceId}/projects/${projectId}/infrastructure`,
      { method: "PUT", body: { resources, connections } },
    );
  },

  async parseCompose(
    userId: string,
    projectId: string,
    content: string,
  ): Promise<InfraBlueprint> {
    const workspaceId = await resolveWorkspaceId(userId);
    return apiRequest<InfraBlueprint>(
      `/api/v1/workspaces/${workspaceId}/projects/${projectId}/infrastructure/parse-compose`,
      { method: "POST", body: { content } },
    );
  },

  async generateIac(
    userId: string,
    projectId: string,
    target: "docker-compose" | "nginx" | "env",
  ): Promise<{ target: string; content: string; valid: boolean }> {
    const workspaceId = await resolveWorkspaceId(userId);
    return apiRequest(
      `/api/v1/workspaces/${workspaceId}/projects/${projectId}/infrastructure/generate-iac`,
      { method: "POST", body: { target } },
    );
  },

  async modifyInfrastructure(
    userId: string,
    projectId: string,
    instruction: string,
  ): Promise<{ modified: boolean; summary: string; blueprint: InfraBlueprint }> {
    const workspaceId = await resolveWorkspaceId(userId);
    return apiRequest(
      `/api/v1/workspaces/${workspaceId}/projects/${projectId}/infrastructure/modify`,
      { method: "POST", body: { instruction } },
    );
  },
};
