"""Pure domain schemas and validation for graph change proposals."""

from __future__ import annotations

from dataclasses import dataclass
from enum import StrEnum
from typing import Annotated, Any, Literal

from pydantic import BaseModel, Field

from mind.domain.errors import ConflictError, ValidationFailedError
from mind.domain.graph import (
    EdgeType,
    NodeStatus,
    NodeType,
    Provenance,
    validate_node_data,
    validate_node_status,
)


class ProposalStatus(StrEnum):
    """Lifecycle status of a change proposal."""

    PENDING = "pending"
    APPROVED = "approved"
    REJECTED = "rejected"
    STALE = "stale"


class ActorType(StrEnum):
    """Originating actor of a proposal."""

    HUMAN = "human"
    AGENT = "agent"
    MODEL = "model"


class ApprovalDecision(StrEnum):
    """Human decision on a proposal."""

    APPROVED = "approved"
    REJECTED = "rejected"


class CreateNodeOp(BaseModel):
    """Create a new node in the project graph."""

    op: Literal["create_node"]
    key: str = Field(min_length=1, max_length=120)
    type: NodeType
    title: str = Field(min_length=1, max_length=300)
    data: dict[str, Any] = Field(default_factory=dict)
    status: str | None = None
    provenance: Provenance = Provenance.HUMAN


class UpdateNodeOp(BaseModel):
    """Update an existing node's title, data, status, or provenance."""

    op: Literal["update_node"]
    key: str = Field(min_length=1, max_length=120)
    title: str | None = Field(default=None, min_length=1, max_length=300)
    data: dict[str, Any] | None = None
    status: str | None = None
    provenance: Provenance | None = None


class RetireNodeOp(BaseModel):
    """Retire a non-task node (removed nodes are retired, not deleted)."""

    op: Literal["retire_node"]
    key: str = Field(min_length=1, max_length=120)


class CreateEdgeOp(BaseModel):
    """Create a directed edge between two nodes in the same project."""

    op: Literal["create_edge"]
    source_key: str = Field(min_length=1, max_length=120)
    target_key: str = Field(min_length=1, max_length=120)
    type: EdgeType
    provenance: Provenance = Provenance.HUMAN


class DeleteEdgeOp(BaseModel):
    """Delete an existing directed edge."""

    op: Literal["delete_edge"]
    source_key: str = Field(min_length=1, max_length=120)
    target_key: str = Field(min_length=1, max_length=120)
    type: EdgeType


ProposalOperation = Annotated[
    CreateNodeOp | UpdateNodeOp | RetireNodeOp | CreateEdgeOp | DeleteEdgeOp,
    Field(discriminator="op"),
]


@dataclass
class NodeState:
    """In-memory node state used to validate a sequence of proposal operations."""

    key: str
    type: NodeType
    title: str
    data: dict[str, Any]
    status: str
    provenance: str


def _default_status_for(node_type: NodeType) -> str:
    return "todo" if node_type == NodeType.TASK else NodeStatus.ACTIVE.value


def validate_operations_against_graph(
    operations: list[ProposalOperation],
    *,
    existing_nodes: dict[str, NodeState],
    existing_edges: set[tuple[str, str, str]],
    actor: ActorType,
) -> None:
    """Validate proposal operations sequentially against the current graph state."""
    if not operations:
        raise ValidationFailedError("Proposal must contain at least one operation.")

    nodes = {
        k: NodeState(
            key=v.key,
            type=v.type,
            title=v.title,
            data=dict(v.data),
            status=v.status,
            provenance=v.provenance,
        )
        for k, v in existing_nodes.items()
    }
    edges = set(existing_edges)

    for op in operations:
        if isinstance(op, CreateNodeOp):
            if op.key in nodes:
                raise ConflictError(
                    f"Node with key '{op.key}' already exists.",
                    details={"key": op.key},
                )
            status = op.status or _default_status_for(op.type)
            validate_node_status(op.type, status)
            if op.type == NodeType.TASK and status == "done" and actor != ActorType.HUMAN:
                raise ValidationFailedError("Only a human can set a task status to 'done'.")
            normalized_data = validate_node_data(op.type, op.data)
            nodes[op.key] = NodeState(
                key=op.key,
                type=op.type,
                title=op.title,
                data=normalized_data,
                status=status,
                provenance=op.provenance.value,
            )
        elif isinstance(op, UpdateNodeOp):
            node = nodes.get(op.key)
            if node is None:
                raise ValidationFailedError(
                    f"Target node '{op.key}' does not exist.",
                    details={"key": op.key},
                )
            if op.status is not None:
                validate_node_status(node.type, op.status)
                if node.type == NodeType.TASK and op.status == "done" and actor != ActorType.HUMAN:
                    raise ValidationFailedError("Only a human can set a task status to 'done'.")
                node.status = op.status
            if op.data is not None:
                node.data = validate_node_data(node.type, op.data)
            if op.title is not None:
                node.title = op.title
            if op.provenance is not None:
                node.provenance = op.provenance.value
        elif isinstance(op, RetireNodeOp):
            node = nodes.get(op.key)
            if node is None:
                raise ValidationFailedError(
                    f"Target node '{op.key}' does not exist.",
                    details={"key": op.key},
                )
            if node.type == NodeType.TASK:
                raise ValidationFailedError("Task nodes cannot be retired; update their status.")
            node.status = NodeStatus.RETIRED.value
        elif isinstance(op, CreateEdgeOp):
            if op.source_key == op.target_key:
                raise ValidationFailedError(
                    "Self-edges are not allowed.",
                    details={"key": op.source_key},
                )
            if op.source_key not in nodes or op.target_key not in nodes:
                raise ValidationFailedError(
                    "Edge endpoints must exist in the project graph.",
                    details={"source_key": op.source_key, "target_key": op.target_key},
                )
            edge_key = (op.source_key, op.target_key, op.type.value)
            if edge_key in edges:
                raise ConflictError(
                    "Edge already exists.",
                    details={
                        "source_key": op.source_key,
                        "target_key": op.target_key,
                        "type": op.type.value,
                    },
                )
            edges.add(edge_key)
        elif isinstance(op, DeleteEdgeOp):
            edge_key = (op.source_key, op.target_key, op.type.value)
            if edge_key not in edges:
                raise ValidationFailedError(
                    "Edge to delete does not exist.",
                    details={
                        "source_key": op.source_key,
                        "target_key": op.target_key,
                        "type": op.type.value,
                    },
                )
            edges.remove(edge_key)
