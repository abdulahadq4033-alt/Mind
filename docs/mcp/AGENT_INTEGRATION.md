# Agent integration

## Instruction files
| Agent | Reads | Verify |
|---|---|---|
| Antigravity | `AGENTS.md`, `GEMINI.md` (and `.agents/rules/`) | Customizations > Rules panel |
| OpenCode | `AGENTS.md` | Ask it to state the project rules |

This comes from third-party documentation and has not been tested here. Verify on your installed versions before relying on it. OpenCode is not expected to load `GEMINI.md`, so shared rules live only in `AGENTS.md`.

## Connecting Mind's MCP server (Phase 2)
Each agent has its own MCP configuration format and location. Check the current docs for your version then. Agents must not edit MCP configuration without approval.

OpenCode shape (illustrative):
```json
{ "mcp": { "mind": { "type": "local", "command": ["uv", "--directory", "C:/path/to/Mind/backend", "run", "python", "-m", "mind.mcp"], "enabled": true } } }
```

## Consistency check (Phase 2 exit)
Both agents fetch the same task and get the same revision; one finishes what the other started using only the repository and Mind.
