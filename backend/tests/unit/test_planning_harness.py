"""Unit tests for Planning Agent capabilities, context assembly, and validation."""

from __future__ import annotations

from pathlib import Path

import pytest
from evals.harness_runner import run_harness_evals

from mind.domain.errors import ValidationFailedError
from mind.domain.graph import EdgeType, NodeType
from mind.domain.proposals import CreateNodeOp, NodeState, RetireNodeOp
from mind.planning.capabilities import (
    CAPABILITY_REGISTRY,
    CapabilityName,
    CapabilityOutput,
    select_capabilities,
)
from mind.planning.context import assemble_bounded_context
from mind.planning.orchestrator import validate_capability_output


def test_capability_selection_is_deterministic_and_resolves_deps() -> None:
    """Requesting api_design expands its transitive dependencies in canonical order."""
    selected = select_capabilities(
        objective="Design APIs",
        requested=[CapabilityName.API_DESIGN],
    )
    assert selected == [
        CapabilityName.REQUIREMENTS_ANALYSIS,
        CapabilityName.FEATURE_DECOMPOSITION,
        CapabilityName.ARCHITECTURE_DESIGN,
        CapabilityName.DATABASE_DESIGN,
        CapabilityName.API_DESIGN,
    ]
    assert (
        select_capabilities(objective="Design APIs", requested=[CapabilityName.API_DESIGN])
        == selected
    )


def test_harness_eval_cases_pass() -> None:
    """Harness-level capability selection eval cases pass."""
    cases_path = Path(__file__).resolve().parents[2] / "evals" / "harness_cases.json"
    results = run_harness_evals(cases_path)
    assert len(results) == 2
    assert all(r.passed for r in results)


def test_context_assembly_is_bounded_and_preserves_provenance() -> None:
    """Context assembly enforces max_nodes/max_chars and records provenance."""
    nodes = {
        f"REQ-{i}": NodeState(
            key=f"REQ-{i}",
            type=NodeType.REQUIREMENT,
            title=f"Requirement {i}",
            data={},
            status="active",
            provenance="human",
        )
        for i in range(6)
    }
    ids = {"REQ-0": "uuid-0", "REQ-1": "uuid-1"}
    ctx = assemble_bounded_context(
        objective="Plan auth",
        project_name="Mind",
        base_revision=1,
        capability=CAPABILITY_REGISTRY[CapabilityName.REQUIREMENTS_ANALYSIS],
        nodes_by_key=nodes,
        node_ids_by_key=ids,
        edges=set(),
        pending_proposal_rationales=["Pending ADR"],
        prior_operations=[],
        max_nodes=3,
        max_chars=5000,
    )
    assert len(ctx.payload["nodes"]) == 3
    assert ctx.truncated is True
    assert ctx.references[0].source == "approved_graph"
    assert ctx.references[0].node_id == "uuid-0"
    assert ctx.references[2].source == "prior_capability"


def test_validate_capability_output_detects_decision_contradiction_and_bad_type() -> None:
    """Contradicting a constraining decision or emitting disallowed types is rejected."""
    nodes = {
        "ADR-PG": NodeState(
            key="ADR-PG",
            type=NodeType.DECISION,
            title="Use PostgreSQL",
            data={"context": "c", "choice": "pg", "consequences": "q"},
            status="active",
            provenance="human",
        ),
        "COMP-DB": NodeState(
            key="COMP-DB",
            type=NodeType.COMPONENT,
            title="Postgres DB",
            data={},
            status="active",
            provenance="human",
        ),
    }
    edges = {("ADR-PG", "COMP-DB", EdgeType.CONSTRAINS.value)}

    # Retiring a decision-constrained node without addressing the decision fails.
    with pytest.raises(ValidationFailedError):
        validate_capability_output(
            spec=CAPABILITY_REGISTRY[CapabilityName.ARCHITECTURE_DESIGN],
            output=CapabilityOutput(
                summary="Retire DB",
                operations=[RetireNodeOp(op="retire_node", key="COMP-DB")],
            ),
            nodes_by_key=nodes,
            edges=edges,
        )

    # Emitting a node type outside capability.allowed_output_types fails.
    with pytest.raises(ValidationFailedError):
        validate_capability_output(
            spec=CAPABILITY_REGISTRY[CapabilityName.DATABASE_DESIGN],
            output=CapabilityOutput(
                summary="Wrong type",
                operations=[
                    CreateNodeOp(
                        op="create_node",
                        key="TASK-X",
                        type=NodeType.TASK,
                        title="Should not be in database_design",
                    )
                ],
            ),
            nodes_by_key=nodes,
            edges=edges,
        )
