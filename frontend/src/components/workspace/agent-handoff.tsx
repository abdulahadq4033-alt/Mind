"use client";

import { useState } from "react";
import { Icon } from "@/components/icon";
import type { Project } from "@/lib/types";

type AgentId = "antigravity" | "claude_code" | "opencode" | "cursor";

const MCP_TOOLS = [
  "get_project_context",
  "get_implementation_task",
  "get_node_context",
  "search_project_context",
  "get_context_attachment",
  "list_node_tools",
  "check_tool_requirements",
  "propose_architecture_change",
  "check_architecture_impact",
  "report_implementation_result",
  "request_context_update",
  "propose_workspace_action",
  "get_intelligence_summary",
  "get_infrastructure_blueprint",
  "list_infrastructure_components",
  "get_infrastructure_dependencies",
  "generate_infrastructure_config",
];

export function AgentHandoffView({
  project,
  onToast,
}: {
  project: Project;
  onToast: (msg: string) => void;
}) {
  const [agent, setAgent] = useState<AgentId>("antigravity");

  const antigravityConfig = JSON.stringify(
    {
      mcpServers: {
        mind: {
          command: "C:\\Users\\Abdul Ahad Q\\Desktop\\Mind\\backend\\.venv\\Scripts\\python.exe",
          args: ["-m", "mind.mcp.server"],
          cwd: "C:\\Users\\Abdul Ahad Q\\Desktop\\Mind\\backend",
          env: {
            PYTHONPATH: "C:\\Users\\Abdul Ahad Q\\Desktop\\Mind\\backend\\src",
            DATABASE_URL: "postgresql+psycopg://mind:mind_dev_password@127.0.0.1:5433/mind",
            MCP_ALLOWED_PROJECT_IDS: project.id,
          },
        },
      },
    },
    null,
    2,
  );

  const claudeCommand = `claude mcp add mind --env MCP_ALLOWED_PROJECT_IDS=${project.id} -- python -m mind.mcp.server`;

  const opencodeConfig = JSON.stringify(
    {
      mcp: {
        mind: {
          type: "local",
          command: ["python", "-m", "mind.mcp.server"],
          environment: { MCP_ALLOWED_PROJECT_IDS: project.id },
        },
      },
    },
    null,
    2,
  );

  const activeSnippet =
    agent === "antigravity"
      ? antigravityConfig
      : agent === "claude_code"
        ? claudeCommand
        : agent === "opencode"
          ? opencodeConfig
          : antigravityConfig;

  const copySnippet = async () => {
    try {
      await navigator.clipboard.writeText(activeSnippet);
      onToast("MCP configuration copied to clipboard.");
    } catch {
      onToast("Could not copy to clipboard.");
    }
  };

  return (
    <div style={{ padding: 28, maxWidth: 980, margin: "0 auto", color: "#e2e8f0", overflowY: "auto", height: "100%" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 20 }}>
        <div>
          <span className="mono-label">MCP INTEGRATION CENTRE</span>
          <h2 style={{ margin: "6px 0 4px", fontSize: 22 }}>Agent Handoff</h2>
          <p style={{ margin: 0, fontSize: 13, opacity: 0.78 }}>
            Project ID: <code>{project.id}</code> · Scoped read/propose/report access via Mind MCP Server.
          </p>
        </div>
        <span
          className="mono-label"
          style={{
            padding: "5px 10px",
            borderRadius: 999,
            border: "1px solid rgba(125,211,252,0.35)",
            fontSize: 11,
          }}
        >
          CONFIG READY · STDIO / HTTP
        </span>
      </div>

      <div style={{ display: "flex", gap: 8, marginBottom: 16, flexWrap: "wrap" }}>
        {[
          { id: "antigravity" as const, label: "Antigravity (Primary)" },
          { id: "claude_code" as const, label: "Claude Code" },
          { id: "opencode" as const, label: "OpenCode" },
          { id: "cursor" as const, label: "Cursor" },
        ].map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setAgent(item.id)}
            style={{
              padding: "7px 14px",
              borderRadius: 8,
              border: "1px solid rgba(255,255,255,0.16)",
              background: agent === item.id ? "rgba(255,255,255,0.12)" : "rgba(255,255,255,0.03)",
              color: "#f8fafc",
              cursor: "pointer",
              fontSize: 12.5,
            }}
          >
            {item.label}
          </button>
        ))}
      </div>

      <div style={{ background: "#0b0d12", border: "1px solid rgba(255,255,255,0.1)", borderRadius: 10, padding: 16, marginBottom: 20 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
          <span className="mono-label">
            {agent === "antigravity"
              ? ".agents/mcp_config.json (Workspace Configured)"
              : agent === "claude_code"
                ? "Claude Code CLI Registration"
                : agent === "opencode"
                  ? "opencode.json MCP Configuration"
                  : ".cursor/mcp.json Configuration"}
          </span>
          <button type="button" className="mws-insp-add" onClick={() => void copySnippet()}>
            <Icon name="copy" size={12} /> Copy Config
          </button>
        </div>
        <pre style={{ margin: 0, fontSize: 12, overflowX: "auto", color: "#cbd5e1" }}>
          <code>{activeSnippet}</code>
        </pre>
      </div>

      <div>
        <span className="mono-label">EXPOSED MCP TOOLS ({MCP_TOOLS.length})</span>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(230px, 1fr))", gap: 8, marginTop: 10 }}>
          {MCP_TOOLS.map((tool) => (
            <div
              key={tool}
              style={{
                padding: "8px 10px",
                borderRadius: 8,
                border: "1px solid rgba(255,255,255,0.08)",
                background: "rgba(255,255,255,0.02)",
                fontSize: 12,
                fontFamily: "var(--font-mono)",
              }}
            >
              {tool}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
