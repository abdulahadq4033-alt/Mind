"""Unit tests for Grimp codebase analyzer and component drift detection."""

from mind.codebase.python_analyzer import (
    CodebaseDependencyGraph,
    analyze_python_package,
    detect_codebase_drift,
)
from mind.domain.graph import EdgeType, NodeType
from mind.domain.proposals import NodeState


def test_analyze_python_package_on_mind() -> None:
    """Grimp extracts Mind's own modules and internal import dependencies."""
    graph = analyze_python_package("mind")
    assert "mind.domain.graph" in graph.modules
    assert "mind.services.proposals" in graph.modules
    assert ("mind.services.proposals", "mind.domain.errors") in graph.dependencies


def test_detect_codebase_drift_finds_missing_and_undocumented() -> None:
    """Detects missing modules and undocumented imports between mapped components."""
    codebase = CodebaseDependencyGraph(
        package_name="sample",
        modules={"sample.api", "sample.services"},
        dependencies={("sample.api", "sample.services")},
    )
    nodes = {
        "COMP-API": NodeState(
            "COMP-API",
            NodeType.COMPONENT,
            "API",
            {"module": "sample.api"},
            "active",
            "human",
        ),
        "COMP-SVC": NodeState(
            "COMP-SVC",
            NodeType.COMPONENT,
            "Services",
            {"module": "sample.services"},
            "active",
            "human",
        ),
        "COMP-GHOST": NodeState(
            "COMP-GHOST",
            NodeType.COMPONENT,
            "Ghost",
            {"module": "sample.ghost"},
            "active",
            "human",
        ),
    }
    drift = detect_codebase_drift(nodes_by_key=nodes, edges=set(), codebase=codebase)
    assert {(d.kind, d.target) for d in drift} == {
        ("missing_module", "sample.ghost"),
        ("undocumented_dependency", "sample.api -> sample.services"),
    }

    # Adding the declared depends_on edge resolves the undocumented_dependency.
    drift_after = detect_codebase_drift(
        nodes_by_key=nodes,
        edges={("COMP-API", "COMP-SVC", EdgeType.DEPENDS_ON.value)},
        codebase=codebase,
    )
    assert {(d.kind, d.target) for d in drift_after} == {("missing_module", "sample.ghost")}
