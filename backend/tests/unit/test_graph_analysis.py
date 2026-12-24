"""Unit tests for NetworkX-backed graph analysis."""

from mind.domain.graph import EdgeType, NodeType
from mind.domain.graph_analysis import analyze_graph_summary, analyze_node_impact
from mind.domain.proposals import NodeState


def test_direct_vs_transitive_impact_and_paths() -> None:
    """Changing auth rule identifies direct API and transitive UI/task impacts."""
    nodes = {
        "AUTH-1": NodeState("AUTH-1", NodeType.AUTH_RULE, "JWT auth", {}, "active", "human"),
        "API-1": NodeState("API-1", NodeType.API_CONTRACT, "POST /login", {}, "active", "human"),
        "UI-1": NodeState("UI-1", NodeType.UI_VIEW, "Login view", {}, "active", "human"),
        "TASK-1": NodeState("TASK-1", NodeType.TASK, "Build login UI", {}, "todo", "human"),
    }
    edges = {
        ("API-1", "AUTH-1", EdgeType.DEPENDS_ON.value),
        ("UI-1", "API-1", EdgeType.DEPENDS_ON.value),
        ("TASK-1", "UI-1", EdgeType.IMPLEMENTS.value),
    }

    impact = analyze_node_impact(seed_key="AUTH-1", nodes_by_key=nodes, edges=edges)
    assert impact.direct_affected == ["API-1"]
    assert impact.transitive_affected == ["TASK-1", "UI-1"]
    assert impact.shortest_paths["TASK-1"] == ["AUTH-1", "API-1", "UI-1", "TASK-1"]

    ui_impact = analyze_node_impact(seed_key="UI-1", nodes_by_key=nodes, edges=edges)
    assert ui_impact.upstream_dependencies == ["API-1", "AUTH-1"]
    assert ui_impact.downstream_dependents == ["TASK-1"]


def test_cycle_detection_task_dag_and_components() -> None:
    """Summary detects cycles, task DAG violations, disconnected islands, and centrality."""
    nodes = {
        "COMP-A": NodeState("COMP-A", NodeType.COMPONENT, "Comp A", {}, "active", "human"),
        "COMP-B": NodeState("COMP-B", NodeType.COMPONENT, "Comp B", {}, "active", "human"),
        "ORPHAN": NodeState("ORPHAN", NodeType.REQUIREMENT, "Orphan", {}, "active", "human"),
        "T-1": NodeState("T-1", NodeType.TASK, "Task 1", {}, "todo", "human"),
        "T-2": NodeState("T-2", NodeType.TASK, "Task 2", {}, "todo", "human"),
    }
    edges = {
        ("COMP-A", "COMP-B", EdgeType.DEPENDS_ON.value),
        ("COMP-B", "COMP-A", EdgeType.DEPENDS_ON.value),
        ("T-1", "T-2", EdgeType.DEPENDS_ON.value),
        ("T-2", "T-1", EdgeType.DEPENDS_ON.value),
    }

    summary = analyze_graph_summary(nodes_by_key=nodes, edges=edges)
    assert summary.node_count == 5
    assert summary.task_dag_valid is False
    assert ["T-1", "T-2"] in summary.task_cycles
    assert ["COMP-A", "COMP-B"] in summary.cycles
    assert ["ORPHAN"] in summary.disconnected_components
    assert len(summary.critical_nodes) > 0
