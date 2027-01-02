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


def _json_len(value: dict[str, Any]) -> int:
    return len(json.dumps(value, separators=(",", ":"), default=str))


def _bound_retrieval_summary(
    summary: dict[str, Any], *, max_chars: int
) -> tuple[dict[str, Any], int, bool]:
    """Fit a shared retrieval summary inside the remaining context character budget."""
    if max_chars <= 0:
        return {}, 0, True
    candidate = dict(summary)
    original_citations = list(summary.get("citations") or [])
    original_relevance = list(summary.get("relevance") or [])
    was_truncated = bool(candidate.get("truncated"))
    candidate["truncated"] = was_truncated
    while _json_len(candidate) > max_chars and candidate.get("context_text"):
        excess = _json_len(candidate) - max_chars
        text = str(candidate["context_text"])
        keep = max(0, len(text) - max(excess, 48))
        candidate["context_text"] = text[:keep].rstrip()
        candidate["truncated"] = True
        if keep > 0 and (not candidate["context_text"].endswith("[context truncated]")):
            candidate["context_text"] = (
                candidate["context_text"][: max(0, keep - 20)].rstrip() + "\n[context truncated]"
                if keep > 20
                else ""
            )
    if _json_len(candidate) > max_chars:
        for cit_cap, rel_cap in ((8, 5), (4, 3), (2, 1), (0, 0)):
            trimmed = dict(candidate)
            trimmed["citations"] = original_citations[:cit_cap]
            trimmed["relevance"] = original_relevance[:rel_cap]
            trimmed["truncated"] = True
            if _json_len(trimmed) <= max_chars:
                candidate = trimmed
                break
            candidate = trimmed
    if _json_len(candidate) > max_chars:
        candidate = {
            "query": summary.get("query"),
            "graph_revision": summary.get("graph_revision"),
            "citations": [],
            "uncertainty": {
                "sources_unavailable": [],
                "missing_information": [],
                "notes": ["Retrieved context omitted to respect context budget."],
            },
            "relevance": [],
            "context_text": "",
            "truncated": True,
            "explanation": "Retrieval detail omitted due to context budget.",
        }
    return candidate, _json_len(candidate), bool(candidate.get("truncated")) or was_truncated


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
    retrieval_summary: dict[str, Any] | None = None,
    max_nodes: int = 30,
    max_chars: int = 6000,
    max_retrieval_chars: int = 2000,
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

    payload: dict[str, Any] = {
        "instruction": objective,
        "capability": capability.name.value,
        "project_name": project_name,
        "base_revision": base_revision,
        "nodes": selected_nodes,
        "edges": selected_edges,
        "pending_proposals": pending_proposal_rationales[:5],
        "prior_session_operations": prior_operations[-15:],
    }

    if retrieval_summary is not None:
        available = max(0, min(max_retrieval_chars, max_chars - used_chars))
        bounded, retrieval_chars, retrieval_truncated = _bound_retrieval_summary(
            retrieval_summary, max_chars=available
        )
        if bounded:
            payload["retrieval"] = bounded
            used_chars += retrieval_chars
            truncated = truncated or retrieval_truncated
            for citation in (bounded.get("citations") or [])[:12]:
                if not isinstance(citation, dict):
                    continue
                kind = str(citation.get("kind") or "citation")
                source = str(citation.get("source") or "")
                if kind == "node" and source.startswith("graph:"):
                    key = source.split(":", 1)[1]
                else:
                    key = source or str(citation.get("id") or "")
                references.append(
                    ContextReference(
                        node_id=str(citation["id"])
                        if kind == "node" and citation.get("id")
                        else None,
                        key=key,
                        node_type=f"retrieved_{kind}",
                        source=f"retrieved_{kind}",
                    )
                )
        else:
            payload["retrieval"] = None

    return AssembledContext(
        payload=payload,
        references=references,
        total_chars=used_chars,
        truncated=truncated,
    )
