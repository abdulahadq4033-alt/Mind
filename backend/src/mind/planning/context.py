"""Bounded, provenance-preserving context assembly for planning capabilities."""

from __future__ import annotations

import json
from dataclasses import dataclass
from typing import Any

from mind.domain.graph import NodeType
from mind.domain.proposals import NodeState
from mind.planning.capabilities import CapabilitySpec


@dataclass(frozen=True)
class ContextReference:
    """Provenance record for an item included in capability context."""

    node_id: str | None
    key: str
    node_type: str
    source: str


@dataclass(frozen=True)
class AssembledContext:
    """Bounded context payload and its provenance references."""

    payload: dict[str, Any]
    references: list[ContextReference]
    total_chars: int
    truncated: bool


def assemble_bounded_context(
    *,
    objective: str,
    project_name: str,
    base_revision: int,
    capability: CapabilitySpec,
    nodes_by_key: dict[str, NodeState],
    node_ids_by_key: dict[str, str],
    edges: set[tuple[str, str, str]],
    pending_proposal_rationales: list[str],
    prior_operations: list[dict[str, Any]],
    max_nodes: int = 30,
    max_chars: int = 6000,
) -> AssembledContext:
    """Assemble relevant, size-bounded project context with provenance."""
    relevant_types = set(capability.required_node_types) | {
        NodeType.DECISION,
        NodeType.REQUIREMENT,
    }
    candidates = [
        node
        for node in sorted(nodes_by_key.values(), key=lambda n: n.key)
        if node.type in relevant_types and node.status != "retired"
    ]

    selected_nodes: list[dict[str, Any]] = []
    references: list[ContextReference] = []
    used_chars = 0
    truncated = False

    for node in candidates:
        if len(selected_nodes) >= max_nodes:
            truncated = True
            break
        item = {
            "key": node.key,
            "type": node.type.value,
            "title": node.title,
            "status": node.status,
            "data": node.data,
        }
        cost = len(json.dumps(item, separators=(",", ":")))
        if selected_nodes and used_chars + cost > max_chars:
            truncated = True
            break
        selected_nodes.append(item)
        used_chars += cost
        node_id = node_ids_by_key.get(node.key)
        source = "approved_graph" if node_id is not None else "prior_capability"
        references.append(
            ContextReference(
                node_id=node_id,
                key=node.key,
                node_type=node.type.value,
                source=source,
            )
        )

    included_keys = {str(n["key"]) for n in selected_nodes}
    selected_edges = [
        {"source_key": src, "target_key": tgt, "type": etype}
        for src, tgt, etype in sorted(edges)
        if src in included_keys and tgt in included_keys
    ][:50]

    payload = {
        "instruction": objective,
        "capability": capability.name.value,
        "project_name": project_name,
        "base_revision": base_revision,
        "nodes": selected_nodes,
        "edges": selected_edges,
        "pending_proposals": pending_proposal_rationales[:5],
        "prior_session_operations": prior_operations[-15:],
    }
    return AssembledContext(
        payload=payload,
        references=references,
        total_chars=used_chars,
        truncated=truncated,
    )
