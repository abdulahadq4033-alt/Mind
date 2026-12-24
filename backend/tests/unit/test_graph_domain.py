"""Unit tests for pure domain graph types, schemas, and invariants."""

import pytest

from mind.domain.errors import ValidationFailedError
from mind.domain.graph import (
    EDGE_IMPACT_DIRECTION,
    EdgeType,
    NodeType,
    validate_node_data,
    validate_node_status,
)


def test_all_node_and_edge_types_supported() -> None:
    """All 10 node types validate and all 5 edge types have an impact direction."""
    assert len(NodeType) == 10
    assert len(EdgeType) == 5
    assert set(EDGE_IMPACT_DIRECTION.keys()) == set(EdgeType)
    assert EDGE_IMPACT_DIRECTION[EdgeType.CONSTRAINS] == ("source", "target")
    assert EDGE_IMPACT_DIRECTION[EdgeType.DEPENDS_ON] == ("target", "source")


def test_decision_data_requires_adr_fields() -> None:
    """Decision nodes require context, choice, and consequences."""
    valid = validate_node_data(
        NodeType.DECISION,
        {
            "context": "Need relational + JSONB store",
            "choice": "PostgreSQL 17",
            "consequences": "Single transactional store",
        },
    )
    assert valid["choice"] == "PostgreSQL 17"
    assert valid["decision_status"] == "proposed"

    with pytest.raises(ValidationFailedError):
        validate_node_data(NodeType.DECISION, {"context": "Missing choice"})


def test_node_status_validation() -> None:
    """Task nodes use task statuses; other nodes use active/retired."""
    assert validate_node_status(NodeType.TASK, "in_progress") == "in_progress"
    assert validate_node_status(NodeType.REQUIREMENT, "retired") == "retired"

    with pytest.raises(ValidationFailedError):
        validate_node_status(NodeType.TASK, "retired")

    with pytest.raises(ValidationFailedError):
        validate_node_status(NodeType.COMPONENT, "done")
