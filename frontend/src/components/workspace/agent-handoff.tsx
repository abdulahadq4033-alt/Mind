"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "@/components/icon";
import { cx } from "@/components/ui";
import { mcpService, type McpTool, type McpToolsResponse } from "@/lib/mcp-service";
import type { Project } from "@/lib/types";

type AgentId = "antigravity" | "claude_code" | "opencode" | "cursor";
type TransportId = "stdio" | "streamable-http";

const AGENTS: Array<{ id: AgentId; label: string; short: string; configPath: string }> = [
  { id: "antigravity", label: "Antigravity", short: "AG", configPath: ".agents/mcp_config.json" },
  { id: "claude_code", label: "Claude Code", short: "CC", configPath: "Claude Code CLI" },
  { id: "opencode", label: "OpenCode", short: "OC", configPath: "opencode.json" },
  { id: "cursor", label: "Cursor", short: "CU", configPath: ".cursor/mcp.json" },
];

const PERMISSION_LABEL: Record<McpTool["permission"], string> = {
  read: "Read",
  propose: "Propose",
  report: "Report",
};

const ENV_PLACEHOLDERS = [
  { name: "DATABASE_URL", where: "backend/.env", note: "PostgreSQL connection string. Replace the host, user, password, and database with your own values." },
  { name: "MCP_ALLOWED_PROJECT_IDS", where: "MCP server process", note: "Comma-separated project IDs the server may serve. Set to this project ID to keep access scoped." },
  { name: "PYTHONPATH", where: "MCP server process", note: "Set to backend/src when running without installing the backend package." },
  { name: "MIND_MCP_URL", where: "HTTP transport only", note: "Your streamable-http endpoint. Mind does not assume a fixed host or port." },
];

function buildConfig(agent: AgentId, transport: TransportId, projectId: string): { content: string; language: "json" | "shell"; filename: string } {
  return buildAgentConfig(agent, transport, projectId);
}

function stdioEnv(projectId: string) {
  return {
    PYTHONPATH: "backend/src",
    DATABASE_URL: "postgresql+psycopg://<DB_USER>:<DB_PASSWORD>@<DB_HOST>:<DB_PORT>/<DB_NAME>",
    MCP_ALLOWED_PROJECT_IDS: projectId,
  };
}

function buildAgentConfig(agent: AgentId, transport: TransportId, projectId: string): { content: string; language: "json" | "shell"; filename: string } {
  if (agent === "claude_code") {
    const content =
      transport === "stdio"
        ? [
            "claude mcp add mind \\",
            "  --env PYTHONPATH=backend/src \\",
            "  --env DATABASE_URL='postgresql+psycopg://<DB_USER>:<DB_PASSWORD>@<DB_HOST>:<DB_PORT>/<DB_NAME>' \\",
            `  --env MCP_ALLOWED_PROJECT_IDS=${projectId} \\`,
            "  -- python -m mind.mcp.server",
          ].join("\n")
        : [
            `claude mcp add --transport http mind \${MIND_MCP_URL}`,
            "",
            "# Start the server separately:",
            "cd backend && DATABASE_URL='<your DATABASE_URL>' python -m mind.mcp.server --transport streamable-http",
          ].join("\n");
    return { content, language: "shell", filename: "claude-mcp-setup.sh" };
  }

  const env = stdioEnv(projectId);
  let data: unknown;
  if (transport === "stdio") {
    if (agent === "opencode") {
      data = {
        mcp: {
          mind: {
            type: "local",
            command: ["python", "-m", "mind.mcp.server"],
            environment: env,
          },
        },
      };
    } else {
      data = {
        mcpServers: {
          mind: {
            command: "python",
            args: ["-m", "mind.mcp.server"],
            env,
          },
        },
      };
    }
  } else if (agent === "opencode") {
    data = {
      mcp: {
        mind: {
          type: "remote",
          url: "${MIND_MCP_URL}",
        },
      },
    };
  } else {
    data = {
      mcpServers: {
        mind: {
          url: "${MIND_MCP_URL}",
        },
      },
    };
  }
  return {
    content: JSON.stringify(data, null, 2),
    language: "json",
    filename: agent === "cursor" ? "mcp.json" : agent === "opencode" ? "opencode.json" : "mcp_config.json",
  };
}

function setupSteps(agent: AgentId, transport: TransportId, projectId: string): string[] {
  const where = AGENTS.find((entry) => entry.id === agent)?.configPath ?? "config";
  const steps = [
    "Install the backend dependencies with `cd backend && uv sync` (or use an existing Python environment with the backend package installed).",
    agent === "claude_code"
      ? `Run the command above in your project directory to register the ${transport} server with Claude Code.`
      : `Save the configuration as ${where}, or merge the "mind" entry into an existing configuration. Run the agent from the repository root so relative paths resolve.`,
    "Set DATABASE_URL in backend/.env (or your shell) to your own PostgreSQL connection string. No password is stored in this configuration.",
    `MCP_ALLOWED_PROJECT_IDS is set to this project (${projectId}). Add more IDs only when you intend to expose them.`,
  ];
  if (transport === "streamable-http") {
    steps.push("Start the MCP server with `MIND_MCP_TRANSPORT=streamable-http` (or `--transport streamable-http`) and set MIND_MCP_URL to the endpoint you start it on.");
    steps.push("HTTP transport support exists in the server process, but Mind does not manage that process and does not report it as connected.");
  } else {
    steps.push("The agent starts the MCP server over STDIO. Mind shows the setup file only; it does not confirm that the agent started or connected.");
  }
  return steps;
}

function highlightJson(source: string) {
  return source.split("\n").map((line, index) => {
    const parts: Array<{ text: string; cls: string }> = [];
    const regex = /("(?:\\.|[^"\\])*")(\s*:)?|\b(true|false|null)\b|(-?\d+(?:\.\d+)?)/g;
    let last = 0;
    let match: RegExpExecArray | null;
    while ((match = regex.exec(line)) !== null) {
      if (match.index > last) parts.push({ text: line.slice(last, match.index), cls: "" });
      if (match[1]) {
        parts.push({ text: match[1], cls: match[2] ? "mcp-tok-key" : "mcp-tok-str" });
        if (match[2]) parts.push({ text: match[2], cls: "" });
      } else if (match[3]) {
        parts.push({ text: match[3], cls: "mcp-tok-bool" });
      } else if (match[4]) {
        parts.push({ text: match[4], cls: "mcp-tok-num" });
      }
      last = regex.lastIndex;
    }
    if (last < line.length) parts.push({ text: line.slice(last), cls: "" });
    return (
      <span key={index} className="mcp-code-line">
        {parts.length > 0 ? parts.map((part, i) => <span key={i} className={part.cls}>{part.text}</span>) : " "}
        {"\n"}
      </span>
    );
  });
}

export function AgentHandoffView({
  project,
  onToast,
}: {
  project: Project;
  onToast: (msg: string) => void;
}) {
  const [agent, setAgent] = useState<AgentId>("antigravity");
  const [transport, setTransport] = useState<TransportId>("stdio");
  const [toolsState, setToolsState] = useState<"loading" | "ready" | "error">("loading");
  const [toolData, setToolData] = useState<McpToolsResponse | null>(null);
  const [toolsError, setToolsError] = useState("");
  const [toolQuery, setToolQuery] = useState("");
  const [permissionFilter, setPermissionFilter] = useState<"all" | McpTool["permission"]>("all");
  const [expandedTool, setExpandedTool] = useState<string | null>(null);
  const [configOpen, setConfigOpen] = useState(true);
  const [setupOpen, setSetupOpen] = useState(true);
  const [envOpen, setEnvOpen] = useState(false);
  const aliveRef = useRef(true);

  const loadTools = useCallback(async () => {
    setToolsState("loading");
    setToolsError("");
    try {
      const res = await mcpService.listTools();
      if (!aliveRef.current) return;
      setToolData(res);
      setToolsState("ready");
    } catch (cause) {
      if (!aliveRef.current) return;
      setToolsError(cause instanceof Error ? cause.message : "Could not read the MCP tool registry.");
      setToolsState("error");
    }
  }, []);

  useEffect(() => {
    aliveRef.current = true;
    void loadTools();
    return () => {
      aliveRef.current = false;
    };
  }, [loadTools]);

  const selectedAgent = AGENTS.find((entry) => entry.id === agent) ?? AGENTS[0];
  const config = useMemo(() => buildConfig(agent, transport, project.id), [agent, transport, project.id]);
  const steps = useMemo(() => setupSteps(agent, transport, project.id), [agent, transport, project.id]);

  const filteredTools = useMemo(() => {
    const tools = toolData?.tools ?? [];
    const q = toolQuery.trim().toLowerCase();
    return tools.filter((tool) => {
      if (permissionFilter !== "all" && tool.permission !== permissionFilter) return false;
      if (!q) return true;
      return tool.name.toLowerCase().includes(q) || tool.description.toLowerCase().includes(q);
    });
  }, [permissionFilter, toolData, toolQuery]);

  const copy = async (text: string, message: string) => {
    try {
      await navigator.clipboard.writeText(text);
      onToast(message);
    } catch {
      onToast("Could not copy to clipboard.");
    }
  };

  const download = () => {
    try {
      const blob = new Blob([config.content], { type: "text/plain;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = config.filename;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
      onToast(`Downloaded ${config.filename} (setup file only, not a connection).`);
    } catch {
      onToast("Could not download the configuration.");
    }
  };

  const countByPermission = useMemo(() => {
    const counts: Record<McpTool["permission"], number> = { read: 0, propose: 0, report: 0 };
    for (const tool of toolData?.tools ?? []) counts[tool.permission] += 1;
    return counts;
  }, [toolData]);

  const activePreview = config.language === "json" ? highlightJson(config.content) : config.content;

  return (
    <div className="mind-ws want-root" data-want="handoff">
      <header className="mind-ws-head">
        <div className="mind-ws-head-main">
          <span className="mind-kicker">MCP INTEGRATION CENTRE</span>
          <h1>Agent Handoff</h1>
          <p>
            Connect an external coding agent to Mind&apos;s approved project context through the Mind MCP server.
            Agents read approved context and submit proposals or reports. They cannot directly change the approved graph.
          </p>
        </div>
        <div className="mind-ws-head-side">
          <div className="mind-meta-row">
            <span className="mind-kicker">PROJECT</span>
            <strong>{project.name}</strong>
            <code>{project.id}</code>
          </div>
          <div className="mind-status-row">
            <span className="mind-pill is-muted">
              <span className="mind-dot" aria-hidden="true" />
              Configuration only
            </span>
            <span className="mind-status-note">Connection is not verified from this screen.</span>
          </div>
        </div>
      </header>

      <div className="want-body">
        <div className="want-main">
          <section className="mind-panel">
            <div className="mind-panel-head">
              <div>
                <span className="mind-kicker">01 · AGENT &amp; TRANSPORT</span>
                <h2>Choose how the agent starts Mind</h2>
              </div>
            </div>
            <div className="want-agent-grid" role="radiogroup" aria-label="Select coding agent">
              {AGENTS.map((entry) => (
                <button
                  key={entry.id}
                  type="button"
                  role="radio"
                  aria-checked={agent === entry.id}
                  className={cx("want-agent", agent === entry.id && "is-selected")}
                  onClick={() => setAgent(entry.id)}
                >
                  <span className="want-agent-mark" aria-hidden="true">{entry.short}</span>
                  <span>
                    <strong>{entry.label}</strong>
                    <small>{entry.configPath}</small>
                  </span>
                  {agent === entry.id && <Icon name="check" size={13} />}
                </button>
              ))}
            </div>
            <div className="want-transport-row">
              <div className="want-segment" role="radiogroup" aria-label="Select MCP transport">
                {(["stdio", "streamable-http"] as TransportId[]).map((entry) => {
                  const supported = toolData?.transports.includes(entry) ?? entry === "stdio";
                  return (
                    <button
                      key={entry}
                      type="button"
                      role="radio"
                      aria-checked={transport === entry}
                      disabled={!supported}
                      className={cx(transport === entry && "is-selected")}
                      onClick={() => setTransport(entry)}
                    >
                      {entry === "stdio" ? "STDIO" : "HTTP"}
                    </button>
                  );
                })}
              </div>
              <p className="want-inline-note">
                {transport === "stdio"
                  ? "STDIO starts the MCP server as a local child process of the agent."
                  : "HTTP uses the streamable-http mode of the same server. You run the server and provide MIND_MCP_URL."}
              </p>
            </div>
          </section>

          <section className="mind-panel">
            <div className="mind-panel-head">
              <div>
                <span className="mind-kicker">02 · CONFIGURATION</span>
                <h2>{selectedAgent.label} · {transport === "stdio" ? "STDIO" : "HTTP"} setup</h2>
              </div>
              <div className="mind-actions">
                <button type="button" className="mind-btn" onClick={() => setConfigOpen((value) => !value)} aria-expanded={configOpen}>
                  <Icon name={configOpen ? "minus" : "plus"} size={13} />
                  {configOpen ? "Collapse" : "Expand"}
                </button>
                <button type="button" className="mind-btn" onClick={() => void copy(config.content, "MCP configuration copied (contains placeholders only).")}>
                  <Icon name="copy" size={13} />
                  Copy
                </button>
                <button type="button" className="mind-btn" onClick={download}>
                  <Icon name="download" size={13} />
                  Download
                </button>
              </div>
            </div>
            {configOpen && (
              <div className="want-config">
                <div className="want-config-bar">
                  <span className="mind-kicker">{config.filename}</span>
                  <span className="want-config-lang">{config.language === "json" ? "JSON" : "SHELL"}</span>
                </div>
                <pre className="want-code" tabIndex={0} aria-label="MCP configuration preview">
                  <code>{activePreview}</code>
                </pre>
              </div>
            )}
            <div className="want-subsection">
              <button type="button" className="want-disclosure" onClick={() => setEnvOpen((value) => !value)} aria-expanded={envOpen}>
                <Icon name={envOpen ? "minus" : "plus"} size={13} />
                <span>Values you must configure</span>
                <small>{ENV_PLACEHOLDERS.length} placeholders · no real secrets are shown</small>
              </button>
              {envOpen && (
                <dl className="want-env-grid">
                  {ENV_PLACEHOLDERS.map((entry) => (
                    <div key={entry.name}>
                      <dt><code>{entry.name}</code><span>{entry.where}</span></dt>
                      <dd>{entry.note}</dd>
                    </div>
                  ))}
                </dl>
              )}
            </div>
          </section>

          <section className="mind-panel">
            <div className="mind-panel-head">
              <div>
                <span className="mind-kicker">03 · EXPOSED MCP TOOLS</span>
                <h2>
                  {toolsState === "ready" ? `${toolData?.count ?? 0} registered tools` : toolsState === "loading" ? "Loading tool registry…" : "Tool registry unavailable"}
                </h2>
              </div>
              <div className="mind-actions">
                <button type="button" className="mind-btn" onClick={() => void loadTools()} aria-label="Reload tool registry">
                  <Icon name="rotate-ccw" size={13} />
                  Reload
                </button>
              </div>
            </div>
            {toolsState === "loading" && (
              <div className="mind-state" role="status">
                <span className="spinner" aria-hidden="true" />
                Reading tools from the Mind MCP server registry.
              </div>
            )}
            {toolsState === "error" && (
              <div className="mind-state is-error" role="alert">
                <Icon name="alert" size={14} />
                <span>{toolsError || "The tool registry could not be loaded."}</span>
                <button type="button" className="mind-btn" onClick={() => void loadTools()}>Retry</button>
              </div>
            )}
            {toolsState === "ready" && toolData && (
              <>
                <div className="want-tool-stats">
                  <span><strong>{toolData.count}</strong> all</span>
                  <span><strong>{countByPermission.read}</strong> read</span>
                  <span><strong>{countByPermission.propose}</strong> propose</span>
                  <span><strong>{countByPermission.report}</strong> report</span>
                  {toolData.transports.map((entry) => (
                    <span key={entry} className="mind-pill is-muted">{entry}</span>
                  ))}
                </div>
                <div className="want-tool-toolbar">
                  <div className="mind-input-wrap">
                    <Icon name="search" size={14} />
                    <input
                      type="search"
                      className="mind-input"
                      placeholder="Search tools by name or description"
                      value={toolQuery}
                      onChange={(event) => setToolQuery(event.target.value)}
                      aria-label="Search MCP tools"
                    />
                  </div>
                  <div className="want-segment" role="radiogroup" aria-label="Filter tools by permission">
                    {(["all", "read", "propose", "report"] as const).map((entry) => (
                      <button
                        key={entry}
                        type="button"
                        role="radio"
                        aria-checked={permissionFilter === entry}
                        className={cx(permissionFilter === entry && "is-selected")}
                        onClick={() => setPermissionFilter(entry)}
                      >
                        {entry === "all" ? "All" : PERMISSION_LABEL[entry]}
                      </button>
                    ))}
                  </div>
                </div>
                {filteredTools.length === 0 ? (
                  <div className="mind-empty">
                    <Icon name="search" size={18} />
                    <strong>No tools match this filter.</strong>
                    <span>Clear the search or choose another permission category.</span>
                  </div>
                ) : (
                  <ul className="want-tools">
                    {filteredTools.map((tool) => {
                      const open = expandedTool === tool.name;
                      const schema = tool.input_schema as { properties?: Record<string, unknown>; required?: string[] };
                      const fields = Object.keys(schema.properties ?? {});
                      return (
                        <li key={tool.name} className={cx("want-tool", open && "is-open")}>
                          <div className="want-tool-row">
                            <button
                              type="button"
                              className="want-tool-main"
                              onClick={() => setExpandedTool(open ? null : tool.name)}
                              aria-expanded={open}
                            >
                              <Icon name={open ? "minus" : "plus"} size={12} />
                              <code>{tool.name}</code>
                              <span>{tool.description}</span>
                            </button>
                            <span className={cx("mind-pill", tool.permission === "propose" && "is-propose", tool.permission === "report" && "is-report")}>
                              {PERMISSION_LABEL[tool.permission]}
                            </span>
                            <span className="mind-pill is-muted">{tool.availability}</span>
                          </div>
                          {open && (
                            <div className="want-tool-detail">
                              <div className="mind-kicker">INPUT SCHEMA · {fields.length} FIELD{fields.length === 1 ? "" : "S"}</div>
                              <pre className="want-schema" tabIndex={0}><code>{JSON.stringify(tool.input_schema, null, 2)}</code></pre>
                            </div>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </>
            )}
          </section>
        </div>

        <aside className="want-side">
          <section className="mind-panel">
            <div className="mind-panel-head">
              <div>
                <span className="mind-kicker">SELECTED AGENT</span>
                <h2>{selectedAgent.label}</h2>
              </div>
              <button type="button" className="mind-btn" onClick={() => setSetupOpen((value) => !value)} aria-expanded={setupOpen}>
                <Icon name={setupOpen ? "minus" : "plus"} size={13} />
                {setupOpen ? "Hide" : "Show"}
              </button>
            </div>
            {setupOpen && (
              <ol className="want-steps">
                {steps.map((step, index) => (
                  <li key={index}>{step}</li>
                ))}
              </ol>
            )}
          </section>

          <section className="mind-panel">
            <div className="mind-panel-head">
              <div>
                <span className="mind-kicker">ACCESS &amp; SECURITY</span>
                <h2>Project-scoped by default</h2>
              </div>
            </div>
            <ul className="want-security">
              <li><strong>Allow-list:</strong> MCP_ALLOWED_PROJECT_IDS limits the server to the configured project IDs.</li>
              <li><strong>No auto-approval:</strong> architecture changes arrive as proposals and wait for human review.</li>
              <li><strong>No secrets in config:</strong> the preview uses placeholders; real values stay in backend/.env.</li>
              <li><strong>No false connection state:</strong> this screen cannot prove an agent connected. Check the agent&apos;s own MCP status.</li>
            </ul>
          </section>
        </aside>
      </div>
    </div>
  );
}
