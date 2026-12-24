"""Unit tests for deterministic BFS impact traversal."""

import pytest

from mind.domain.errors import ValidationFailedError
from mind.domain.graph import EdgeType, NodeType
from mind.domain.impact import compute_impact, seed_keys_from_operations
from mind.domain.proposals import CreateEdgeOp, CreateNodeOp


def test_impact_traversal_follows_direction_and_depth() -> None:
    """Impact traversal follows EDGE_IMPACT_DIRECTION deterministically."""
    nodes = {"ENT-MEMBER", "API-LOGIN", "UI-LOGIN", "DEC-1", "COMP-AUTH"}
    edges = {
        ("API-LOGIN", "ENT-MEMBER", EdgeType.DEPENDS_ON.value),
        ("UI-LOGIN", "API-LOGIN", EdgeType.DEPENDS_ON.value),
        ("DEC-1", "COMP-AUTH", EdgeType.CONSTRAINS.value),
    }

    res = compute_impact(seed_keys=["ENT-MEMBER"], valid_node_keys=nodes, edges=edges)
    assert res.truncated is False
    assert [(i.node_key, i.distance, i.path) for i in res.items] == [
        ("API-LOGIN", 1, ["ENT-MEMBER", "API-LOGIN"]),
        ("UI-LOGIN", 2, ["ENT-MEMBER", "API-LOGIN", "UI-LOGIN"]),
    ]

    # constrains: source change affects target
    dec_res = compute_impact(seed_keys=["DEC-1"], valid_node_keys=nodes, edges=edges)
    assert [(i.node_key, i.distance) for i in dec_res.items] == [("COMP-AUTH", 1)]


def test_impact_handles_cycles_and_truncation() -> None:
    """Cycles terminate cleanly and max_items sets truncated=True."""
    nodes = {"A", "B", "C"}
    edges = {
        ("B", "A", EdgeType.DEPENDS_ON.value),
        ("A", "B", EdgeType.DEPENDS_ON.value),
        ("C", "B", EdgeType.DEPENDS_ON.value),
    }
    res = compute_impact(seed_keys=["A"], valid_node_keys=nodes, edges=edges, max_items=1)
    assert res.truncated is True
    assert len(res.items) == 1
    assert res.items[0].node_key == "B"


def test_impact_validation_and_seed_extraction() -> None:
    """Invalid seeds/depths raise ValidationFailedError; operation seeds extract cleanly."""
    with pytest.raises(ValidationFailedError):
        compute_impact(seed_keys=["MISSING"], valid_node_keys={"A"}, edges=set())

    seeds = seed_keys_from_operations(
        [
            CreateNodeOp(op="create_node", key="N-1", type=NodeType.COMPONENT, title="Comp"),
            CreateEdgeOp(
                op="create_edge",
                source_key="N-1",
                target_key="N-2",
                type=EdgeType.DEPENDS_ON,
            ),
        ]
    )
    assert seeds == ["N-1", "N-2"]
