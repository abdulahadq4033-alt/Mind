"""MCP integration metadata endpoints.

Returns the registered MCP tool list from the real FastMCP server instance so
the frontend never hardcodes tool names or counts. No secrets or connection
state are reported here.
"""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter

from mind.mcp.server import create_mcp_server

router = APIRouter(prefix="/api/v1/mcp", tags=["mcp"])

_server = None


def _permission_for(name: str) -> str:
    """Classify a tool into the read/propose/report permission categories."""
    if name.startswith(("propose_", "request_")):
        return "propose"
    if name.startswith("report_"):
        return "report"
    return "read"


def _get_server():  # type: ignore[no-untyped-def]
    global _server
    if _server is None:
        _server = create_mcp_server()
    return _server


@router.get("/tools")
async def list_mcp_tools() -> dict[str, Any]:
    """List MCP tools registered in the Mind MCP server."""
    server = _get_server()
    listed = await server.list_tools()
    tools: list[dict[str, Any]] = []
    for tool in listed:
        name = str(tool.name)
        tools.append(
            {
                "name": name,
                "description": tool.description or "",
                "permission": _permission_for(name),
                "input_schema": tool.inputSchema or {"type": "object", "properties": {}},
                "availability": "available",
            }
        )
    tools.sort(key=lambda item: item["name"])
    return {
        "tools": tools,
        "count": len(tools),
        "transports": ["stdio", "streamable-http"],
    }
