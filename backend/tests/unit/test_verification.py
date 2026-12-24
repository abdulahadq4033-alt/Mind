"""Unit tests for Phase 5 traceability, drift detection, and budgeted context packs."""

from mind.domain.graph import EdgeType, NodeType
from mind.domain.proposals import NodeState
from mind.domain.verification import (
    build_context_pack,
    detect_openapi_drift,
    detect_schema_drift,
    trace_requirement_to_tasks,
)


def test_trace_requirement_to_tasks() -> None:
    """Traceability traverses from requirement through component to task."""
    nodes = {
        "REQ-1": NodeState("REQ-1", NodeType.REQUIREMENT, "Login", {}, "active", "human"),
        "COMP-1": NodeState("COMP-1", NodeType.COMPONENT, "Auth", {}, "active", "human"),
        "TASK-1": NodeState("TASK-1", NodeType.TASK, "Build auth", {}, "todo", "human"),
    }
    edges = {
        ("COMP-1", "REQ-1", EdgeType.SATISFIES.value),
        ("TASK-1", "COMP-1", EdgeType.IMPLEMENTS.value),
    }
    items = trace_requirement_to_tasks(requirement_key="REQ-1", nodes_by_key=nodes, edges=edges)
    assert len(items) == 1
    assert items[0].task_key == "TASK-1"
    assert items[0].distance == 2
    assert items[0].path == ["REQ-1", "COMP-1", "TASK-1"]


def test_openapi_and_schema_drift_detection() -> None:
    """Seeded API and schema deviations are detected deterministically."""
    nodes = {
        "API-1": NodeState(
            "API-1",
            NodeType.API_CONTRACT,
            "POST /login",
            {"method": "POST", "path": "/login"},
            "active",
            "human",
        ),
        "ENT-1": NodeState(
            "ENT-1",
            NodeType.DATA_ENTITY,
            "members",
            {"table": "members", "fields": ["id: uuid", "missing_col: text"]},
            "active",
            "human",
        ),
        "ENT-2": NodeState(
            "ENT-2",
            NodeType.DATA_ENTITY,
            "ghost_table",
            {"table": "ghost_table", "fields": []},
            "active",
            "human",
        ),
    }

    api_drift = detect_openapi_drift(
        nodes_by_key=nodes,
        openapi_paths={"/extra": {"get": {}}},
    )
    assert {(d.kind, d.target) for d in api_drift} == {
        ("missing_api", "POST /login"),
        ("undocumented_api", "GET /extra"),
    }

    schema_drift = detect_schema_drift(
        nodes_by_key=nodes,
        db_tables={"members": {"id"}},
    )
    assert {(d.kind, d.target) for d in schema_drift} == {
        ("missing_column", "members.missing_col"),
        ("missing_table", "ghost_table"),
    }


def test_context_pack_respects_budgets() -> None:
    """Context pack stops at max_nodes or max_chars and reports truncated=True."""
    nodes = {
        f"N-{i}": NodeState(f"N-{i}", NodeType.COMPONENT, f"Comp {i}", {}, "active", "human")
        for i in range(5)
    }
    edges = {(f"N-{i}", "N-0", EdgeType.DEPENDS_ON.value) for i in range(1, 5)}

    pack_nodes = build_context_pack(
        seed_keys=["N-0"], nodes_by_key=nodes, edges=edges, max_nodes=2, max_chars=5000
    )
    assert len(pack_nodes.nodes) == 2
    assert pack_nodes.truncated is True

    pack_chars = build_context_pack(
        seed_keys=["N-0"], nodes_by_key=nodes, edges=edges, max_nodes=10, max_chars=120
    )
    assert pack_chars.total_chars <= 120 or len(pack_chars.nodes) == 1
    assert pack_chars.truncated is True
