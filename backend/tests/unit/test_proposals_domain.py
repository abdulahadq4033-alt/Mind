"""Unit tests for proposal operation validation against graph state."""

import pytest

from mind.domain.errors import ConflictError, ValidationFailedError
from mind.domain.graph import EdgeType, NodeType
from mind.domain.proposals import (
    ActorType,
    CreateEdgeOp,
    CreateNodeOp,
    DeleteEdgeOp,
    NodeState,
    RetireNodeOp,
    UpdateNodeOp,
    validate_operations_against_graph,
)


def test_valid_proposal_sequence() -> None:
    """Sequential operations can reference nodes created earlier in the same proposal."""
    ops = [
        CreateNodeOp(op="create_node", key="REQ-1", type=NodeType.REQUIREMENT, title="Login"),
        CreateNodeOp(op="create_node", key="COMP-1", type=NodeType.COMPONENT, title="Auth"),
        CreateEdgeOp(
            op="create_edge",
            source_key="COMP-1",
            target_key="REQ-1",
            type=EdgeType.SATISFIES,
        ),
        UpdateNodeOp(op="update_node", key="REQ-1", title="Member login"),
        DeleteEdgeOp(
            op="delete_edge",
            source_key="COMP-1",
            target_key="REQ-1",
            type=EdgeType.SATISFIES,
        ),
        RetireNodeOp(op="retire_node", key="REQ-1"),
    ]
    validate_operations_against_graph(
        ops,
        existing_nodes={},
        existing_edges=set(),
        actor=ActorType.HUMAN,
    )


def test_non_human_cannot_set_task_done() -> None:
    """Only human actors may transition a task node to done."""
    existing = {
        "T-1": NodeState(
            key="T-1",
            type=NodeType.TASK,
            title="Implement login",
            data={},
            status="review",
            provenance="human",
        )
    }
    ops = [UpdateNodeOp(op="update_node", key="T-1", status="done")]
    with pytest.raises(ValidationFailedError):
        validate_operations_against_graph(
            ops,
            existing_nodes=existing,
            existing_edges=set(),
            actor=ActorType.AGENT,
        )


def test_duplicate_key_and_self_edge_rejected() -> None:
    """Duplicate node keys raise ConflictError; self-edges raise ValidationFailedError."""
    existing = {
        "C-1": NodeState(
            key="C-1",
            type=NodeType.COMPONENT,
            title="Auth",
            data={},
            status="active",
            provenance="human",
        )
    }
    with pytest.raises(ConflictError):
        validate_operations_against_graph(
            [CreateNodeOp(op="create_node", key="C-1", type=NodeType.COMPONENT, title="Dup")],
            existing_nodes=existing,
            existing_edges=set(),
            actor=ActorType.HUMAN,
        )

    with pytest.raises(ValidationFailedError):
        validate_operations_against_graph(
            [
                CreateEdgeOp(
                    op="create_edge",
                    source_key="C-1",
                    target_key="C-1",
                    type=EdgeType.DEPENDS_ON,
                )
            ],
            existing_nodes=existing,
            existing_edges=set(),
            actor=ActorType.HUMAN,
        )
