# Connecting Mind MCP Server to Google Antigravity

## Verified Entry Point & Environment
- **Python Environment**: `C:\Users\Abdul Ahad Q\Desktop\Mind\backend\.venv\Scripts\python.exe`
- **Backend Directory (`cwd`)**: `C:\Users\Abdul Ahad Q\Desktop\Mind\backend`
- **MCP Module**: `mind.mcp.server` (`backend/src/mind/mcp/server.py`)
- **Transport**: `stdio` (default) or `streamable-http` (`--transport streamable-http` / `MIND_MCP_TRANSPORT=streamable-http`)

## Workspace Configuration (Already Created)
Saved at `.agents/mcp_config.json` in the workspace root:

```json
{
  "mcpServers": {
    "mind": {
      "command": "C:\\Users\\Abdul Ahad Q\\Desktop\\Mind\\backend\\.venv\\Scripts\\python.exe",
      "args": ["-m", "mind.mcp.server"],
      "cwd": "C:\\Users\\Abdul Ahad Q\\Desktop\\Mind\\backend",
      "env": {
        "PYTHONPATH": "C:\\Users\\Abdul Ahad Q\\Desktop\\Mind\\backend\\src",
        "DATABASE_URL": "postgresql+psycopg://mind:mind_dev_password@127.0.0.1:5433/mind"
      }
    }
  }
}
```

## Global Antigravity Configuration (Optional)
To register Mind globally without overwriting existing servers, merge the `"mind"` object above into `mcpServers` in `~/.gemini/config/mcp_config.json` (or `~/.gemini/antigravity/mcp_config.json` depending on your Antigravity version).
Optionally set `"MCP_ALLOWED_PROJECT_IDS": "<uuid1>,<uuid2>"` in `"env"` to restrict access to specific projects.

## Available MCP Tools (12)
1. `get_project_context`
2. `get_implementation_task`
3. `get_node_context`
4. `search_project_context`
5. `get_context_attachment`
6. `list_node_tools`
7. `check_tool_requirements`
8. `propose_architecture_change`
9. `check_architecture_impact`
10. `report_implementation_result`
11. `request_context_update`
12. `propose_workspace_action`

## Available MCP Resources (6)
- `mind://projects/{project_id}/overview`
- `mind://projects/{project_id}/architecture`
- `mind://projects/{project_id}/nodes/{node_id}`
- `mind://projects/{project_id}/tasks/{task_id}`
- `mind://projects/{project_id}/decisions`
- `mind://projects/{project_id}/conventions`
