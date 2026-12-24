"""Pure domain types, schemas, and invariants for the Project Context Graph."""

from __future__ import annotations

from enum import StrEnum
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, ValidationError

from mind.domain.errors import ValidationFailedError


class NodeType(StrEnum):
    """Supported node types in the Project Context Graph."""

    REQUIREMENT = "requirement"
    COMPONENT = "component"
    DATA_ENTITY = "data_entity"
    API_CONTRACT = "api_contract"
    AUTH_RULE = "auth_rule"
    SECURITY_CONTROL = "security_control"
    UI_VIEW = "ui_view"
    INFRASTRUCTURE = "infrastructure"
    TASK = "task"
    DECISION = "decision"


class EdgeType(StrEnum):
    """Supported directed edge types."""

    DEPENDS_ON = "depends_on"
    IMPLEMENTS = "implements"
    SATISFIES = "satisfies"
    CONSTRAINS = "constrains"
    SECURES = "secures"


class Provenance(StrEnum):
    """Origin of a graph node or edge."""

    HUMAN = "human"
    MODEL = "model"
    IMPORTED = "imported"


class NodeStatus(StrEnum):
    """Lifecycle status for non-task graph nodes."""

    ACTIVE = "active"
    RETIRED = "retired"


class TaskStatus(StrEnum):
    """Lifecycle status for task nodes (only a human sets done)."""

    TODO = "todo"
    IN_PROGRESS = "in_progress"
    REVIEW = "review"
    DONE = "done"
    BLOCKED = "blocked"


class BaseNodeData(BaseModel):
    """Base schema for node JSONB payloads."""

    model_config = ConfigDict(extra="allow")

    description: str | None = None


class RequirementData(BaseNodeData):
    """Payload for requirement nodes."""

    priority: str | None = None


class ComponentData(BaseNodeData):
    """Payload for component nodes."""

    responsibility: str | None = None


class DataEntityData(BaseNodeData):
    """Payload for data_entity nodes."""

    fields: list[str] = Field(default_factory=list)


class ApiContractData(BaseNodeData):
    """Payload for api_contract nodes."""

    method: str | None = None
    path: str | None = None


class AuthRuleData(BaseNodeData):
    """Payload for auth_rule nodes."""

    actor: str | None = None


class SecurityControlData(BaseNodeData):
    """Payload for security_control nodes."""

    mechanism: str | None = None


class UiViewData(BaseNodeData):
    """Payload for ui_view nodes."""

    route: str | None = None


class InfrastructureData(BaseNodeData):
    """Payload for infrastructure nodes."""

    provider: str | None = None


class TaskData(BaseNodeData):
    """Payload for task nodes."""

    phase: str | None = None


class DecisionData(BaseModel):
    """Payload for decision (ADR) nodes."""

    model_config = ConfigDict(extra="allow")

    context: str = Field(min_length=1)
    choice: str = Field(min_length=1)
    consequences: str = Field(min_length=1)
    decision_status: Literal["proposed", "accepted", "rejected", "superseded"] = "proposed"


NODE_DATA_SCHEMAS: dict[NodeType, type[BaseModel]] = {
    NodeType.REQUIREMENT: RequirementData,
    NodeType.COMPONENT: ComponentData,
    NodeType.DATA_ENTITY: DataEntityData,
    NodeType.API_CONTRACT: ApiContractData,
    NodeType.AUTH_RULE: AuthRuleData,
    NodeType.SECURITY_CONTROL: SecurityControlData,
    NodeType.UI_VIEW: UiViewData,
    NodeType.INFRASTRUCTURE: InfrastructureData,
    NodeType.TASK: TaskData,
    NodeType.DECISION: DecisionData,
}

# Maps each edge type to (changed_end, affected_end) per PROJECT_CONTEXT_GRAPH.md.
EDGE_IMPACT_DIRECTION: dict[
    EdgeType, tuple[Literal["source", "target"], Literal["source", "target"]]
] = {
    EdgeType.DEPENDS_ON: ("target", "source"),
    EdgeType.IMPLEMENTS: ("target", "source"),
    EdgeType.SATISFIES: ("target", "source"),
    EdgeType.CONSTRAINS: ("source", "target"),
    EdgeType.SECURES: ("target", "source"),
}


def validate_node_data(node_type: NodeType, data: dict[str, Any]) -> dict[str, Any]:
    """Validate and normalize node JSONB data against its typed schema."""
    schema = NODE_DATA_SCHEMAS[node_type]
    try:
        validated = schema.model_validate(data)
    except ValidationError as exc:
        raise ValidationFailedError(
            f"Invalid data payload for node type '{node_type.value}'.",
            details={"errors": exc.errors()},
        ) from exc
    return validated.model_dump(exclude_none=True)


def validate_node_status(node_type: NodeType, status: str) -> str:
    """Validate node status against task or general node lifecycle states."""
    allowed = (
        {s.value for s in TaskStatus}
        if node_type == NodeType.TASK
        else {s.value for s in NodeStatus}
    )
    if status not in allowed:
        raise ValidationFailedError(
            f"Invalid status '{status}' for node type '{node_type.value}'.",
            details={"allowed": sorted(allowed)},
        )
    return status
