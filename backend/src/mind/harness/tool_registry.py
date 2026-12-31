"""Centralized Engineering Tool Registry with permission tiers and schema validation."""

from __future__ import annotations

from dataclasses import asdict, dataclass
from enum import StrEnum
from typing import Any


class PermissionTier(StrEnum):
    """Risk classification governing whether human approval is required."""

    READ_ONLY = "read_only"
    REVERSIBLE = "reversible"
    SENSITIVE = "sensitive"
    DESTRUCTIVE = "destructive"


@dataclass(frozen=True)
class EngineeringToolSpec:
    """Metadata and permission contract for an engineering tool."""

    name: str
    domain: str
    description: str
    permission_tier: PermissionTier
    input_schema: dict[str, str]

    @property
    def requires_approval(self) -> bool:
        return self.permission_tier in {PermissionTier.SENSITIVE, PermissionTier.DESTRUCTIVE}

    def to_dict(self) -> dict[str, Any]:
        data = asdict(self)
        data["permission_tier"] = self.permission_tier.value
        data["requires_approval"] = self.requires_approval
        return data


REGISTERED_TOOLS: tuple[EngineeringToolSpec, ...] = (
    EngineeringToolSpec(
        name="get_project_context",
        domain="project",
        description="Retrieve bounded approved project context nodes and edges.",
        permission_tier=PermissionTier.READ_ONLY,
        input_schema={"project_id": "uuid"},
    ),
    EngineeringToolSpec(
        name="analyze_architecture_graph",
        domain="architecture",
        description="Run NetworkX structural summary, cycle detection, and centrality analysis.",
        permission_tier=PermissionTier.READ_ONLY,
        input_schema={"project_id": "uuid"},
    ),
    EngineeringToolSpec(
        name="semantic_code_search",
        domain="intelligence",
        description="Search indexed project code chunks using hybrid semantic + keyword retrieval.",
        permission_tier=PermissionTier.READ_ONLY,
        input_schema={"project_id": "uuid", "query": "str"},
    ),
    EngineeringToolSpec(
        name="get_infrastructure_blueprint",
        domain="infrastructure",
        description="Retrieve persisted 3D infrastructure blueprint and SPOF analysis.",
        permission_tier=PermissionTier.READ_ONLY,
        input_schema={"project_id": "uuid"},
    ),
    EngineeringToolSpec(
        name="generate_infrastructure_config",
        domain="infrastructure",
        description="Generate validated IaC configuration (docker-compose, nginx, env) with placeholders.",
        permission_tier=PermissionTier.REVERSIBLE,
        input_schema={"project_id": "uuid", "target": "str"},
    ),
    EngineeringToolSpec(
        name="modify_infrastructure_blueprint",
        domain="infrastructure",
        description="Modify persisted infrastructure topology (e.g., add Redis cache or load balancer).",
        permission_tier=PermissionTier.SENSITIVE,
        input_schema={"project_id": "uuid", "instruction": "str"},
    ),
    EngineeringToolSpec(
        name="propose_architecture_change",
        domain="architecture",
        description="Submit a graph change proposal for human approval.",
        permission_tier=PermissionTier.SENSITIVE,
        input_schema={"project_id": "uuid", "rationale": "str"},
    ),
    EngineeringToolSpec(
        name="inspect_repository_files",
        domain="repository",
        description="List or read non-secret files within an authorized project root.",
        permission_tier=PermissionTier.READ_ONLY,
        input_schema={"relative_path": "str"},
    ),
    EngineeringToolSpec(
        name="run_allowed_verification",
        domain="development",
        description="Run allow-listed verification checks (pytest, tsc, npm test).",
        permission_tier=PermissionTier.REVERSIBLE,
        input_schema={"check": "str"},
    ),
)


class EngineeringToolRegistry:
    """Lookup and permission-check registry for Mind's engineering tools."""

    def __init__(self) -> None:
        self._by_name = {t.name: t for t in REGISTERED_TOOLS}

    def list_tools(self, *, domain: str | None = None) -> list[dict[str, Any]]:
        """List registered engineering tools, optionally filtered by domain."""
        items = [t for t in REGISTERED_TOOLS if domain is None or t.domain == domain]
        return [t.to_dict() for t in items]

    def get_tool(self, name: str) -> EngineeringToolSpec | None:
        """Look up a tool by unique name."""
        return self._by_name.get(name)
