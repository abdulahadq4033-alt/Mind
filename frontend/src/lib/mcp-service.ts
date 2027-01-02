import { apiRequest } from "@/lib/api-client";

export type McpToolPermission = "read" | "propose" | "report";

export type McpTool = {
  name: string;
  description: string;
  permission: McpToolPermission;
  input_schema: Record<string, unknown>;
  availability: string;
};

export type McpToolsResponse = {
  tools: McpTool[];
  count: number;
  transports: string[];
};

export const mcpService = {
  async listTools(): Promise<McpToolsResponse> {
    return apiRequest<McpToolsResponse>("/api/v1/mcp/tools");
  },
};
