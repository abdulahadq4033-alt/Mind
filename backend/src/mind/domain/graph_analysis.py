"""NetworkX-backed graph intelligence over Mind's Node and Edge domain model."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any

import networkx as nx

from mind.domain.errors import ValidationFailedError
from mind.domain.graph import EDGE_IMPACT_DIRECTION, EdgeType, NodeType
from mind.domain.proposals import NodeState


@dataclass(frozen=True)
class CriticalNode:
    """A node ranked by structural centrality and degree."""

    key: str
    node_type: str
    title: str
    in_degree: int
    out_degree: int
    centrality: float


@dataclass(frozen=True)
class GraphSummary:
    """Project-wide NetworkX structural analysis summary."""

    node_count: int
    edge_count: int
    cycles: list[list[str]]
    task_dag_valid: bool
    task_cycles: list[list[str]]
    disconnected_components: list[list[str]]
    critical_nodes: list[CriticalNode]


@dataclass(frozen=True)
class NodeImpactAnalysis:
    """Upstream/downstream and direct vs. transitive impact analysis for a node."""

    seed_key: str
    direct_affected: list[str]
    transitive_affected: list[str]
    upstream_dependencies: list[str]
    downstream_dependents: list[str]
    shortest_paths: dict[str, list[str]]


def build_impact_digraph(
    *,
    nodes_by_key: dict[str, NodeState],
    edges: set[tuple[str, str, str]],
) -> nx.DiGraph:
    """Build a directed graph where edges point from changed_node -> affected_node."""
    graph = nx.DiGraph()
    for key, node in sorted(nodes_by_key.items()):
        if node.status == "retired":
            continue
        graph.add_node(
            key,
            node_type=node.type.value,
            title=node.title,
            status=node.status,
        )
    for src, tgt, raw_type in sorted(edges):
        if src not in graph or tgt not in graph:
            continue
        edge_type = EdgeType(raw_type)
        changed_end, _ = EDGE_IMPACT_DIRECTION[edge_type]
        if changed_end == "target":
            graph.add_edge(tgt, src, edge_type=raw_type)
        else:
            graph.add_edge(src, tgt, edge_type=raw_type)
    return graph


def analyze_graph_summary(
    *,
    nodes_by_key: dict[str, NodeState],
    edges: set[tuple[str, str, str]],
    top_k: int = 5,
) -> GraphSummary:
    """Compute cycles, task DAG validity, disconnected components, and critical nodes."""
    graph = build_impact_digraph(nodes_by_key=nodes_by_key, edges=edges)

    cycles = [sorted(c) for c in nx.simple_cycles(graph)]
    cycles.sort()

    # Task-to-task depends_on edges must form a DAG per PROJECT_CONTEXT_GRAPH.md.
    task_graph = nx.DiGraph()
    for key, node in sorted(nodes_by_key.items()):
        if node.type == NodeType.TASK and node.status != "retired":
            task_graph.add_node(key)
    for src, tgt, raw_type in sorted(edges):
        if raw_type == EdgeType.DEPENDS_ON.value and src in task_graph and tgt in task_graph:
            task_graph.add_edge(src, tgt)
    task_cycles = [sorted(c) for c in nx.simple_cycles(task_graph)]
    task_cycles.sort()

    components = [sorted(comp) for comp in nx.weakly_connected_components(graph)]
    components.sort(key=lambda c: (-len(c), c))

    centrality_map: dict[str, float] = (
        nx.betweenness_centrality(graph) if graph.number_of_nodes() > 0 else {}
    )
    ranked: list[CriticalNode] = []
    for key in graph.nodes:
        attrs: dict[str, Any] = graph.nodes[key]
        ranked.append(
            CriticalNode(
                key=str(key),
                node_type=str(attrs.get("node_type", "")),
                title=str(attrs.get("title", "")),
                in_degree=int(graph.in_degree(key)),
                out_degree=int(graph.out_degree(key)),
                centrality=round(float(centrality_map.get(key, 0.0)), 4),
            )
        )
    ranked.sort(key=lambda c: (-c.centrality, -(c.in_degree + c.out_degree), c.key))

    return GraphSummary(
        node_count=graph.number_of_nodes(),
        edge_count=graph.number_of_edges(),
        cycles=cycles[:20],
        task_dag_valid=len(task_cycles) == 0,
        task_cycles=task_cycles[:20],
        disconnected_components=components,
        critical_nodes=ranked[:top_k],
    )


def analyze_node_impact(
    *,
    seed_key: str,
    nodes_by_key: dict[str, NodeState],
    edges: set[tuple[str, str, str]],
    max_depth: int = 5,
) -> NodeImpactAnalysis:
    """Distinguish direct vs. transitive impact, upstream/downstream, and shortest paths."""
    graph = build_impact_digraph(nodes_by_key=nodes_by_key, edges=edges)
    if seed_key not in graph:
        raise ValidationFailedError(
            f"Node '{seed_key}' does not exist in active graph.",
            details={"key": seed_key},
        )

    lengths: dict[str, int] = dict(
        nx.single_source_shortest_path_length(graph, seed_key, cutoff=max_depth)
    )
    paths: dict[str, list[str]] = {
        target: list(nx.shortest_path(graph, seed_key, target))
        for target in sorted(lengths.keys())
        if target != seed_key
    }
    direct = sorted(k for k, d in lengths.items() if d == 1)
    transitive = sorted(k for k, d in lengths.items() if d >= 2)

    downstream = sorted(str(x) for x in nx.descendants(graph, seed_key))
    upstream = sorted(str(x) for x in nx.ancestors(graph, seed_key))

    return NodeImpactAnalysis(
        seed_key=seed_key,
        direct_affected=direct,
        transitive_affected=transitive,
        upstream_dependencies=upstream,
        downstream_dependents=downstream,
        shortest_paths=paths,
    )
