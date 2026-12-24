"""Pure domain logic for traceability, OpenAPI/schema drift, and budgeted context packs."""

from __future__ import annotations

import json
from collections import deque
from dataclasses import dataclass
from typing import Any

from mind.domain.errors import ValidationFailedError
from mind.domain.graph import EDGE_IMPACT_DIRECTION, EdgeType, NodeType
from mind.domain.proposals import NodeState


@dataclass(frozen=True)
class TraceabilityItem:
    """A task linked to a requirement, with the traversal path of node keys."""

    task_key: str
    task_title: str
    task_status: str
    distance: int
    path: list[str]


@dataclass(frozen=True)
class DriftItem:
    """A detected discrepancy between approved graph nodes and live API/DB artifacts."""

    kind: str  # "missing_api", "undocumented_api", "missing_table", "missing_column"
    node_key: str | None
    target: str
    detail: str


@dataclass(frozen=True)
class ContextPack:
    """Deterministic subgraph packaged within node and character budgets."""

    nodes: list[dict[str, Any]]
    edges: list[dict[str, str]]
    total_chars: int
    truncated: bool


def trace_requirement_to_tasks(
    *,
    requirement_key: str,
    nodes_by_key: dict[str, NodeState],
    edges: set[tuple[str, str, str]],
    max_depth: int = 6,
) -> list[TraceabilityItem]:
    """Traverse from a requirement node along impact edges to find linked task nodes."""
    req = nodes_by_key.get(requirement_key)
    if req is None:
        raise ValidationFailedError(
            f"Requirement '{requirement_key}' does not exist.",
            details={"key": requirement_key},
        )
    if req.type != NodeType.REQUIREMENT:
        raise ValidationFailedError(
            f"Node '{requirement_key}' is not a requirement.",
            details={"key": requirement_key, "type": req.type.value},
        )

    adj: dict[str, set[str]] = {}
    for source_key, target_key, raw_type in edges:
        edge_type = EdgeType(raw_type)
        changed_end, _ = EDGE_IMPACT_DIRECTION[edge_type]
        if changed_end == "target":
            adj.setdefault(target_key, set()).add(source_key)
        else:
            adj.setdefault(source_key, set()).add(target_key)

    visited: set[str] = {requirement_key}
    queue: deque[tuple[str, int, list[str]]] = deque([(requirement_key, 0, [requirement_key])])
    tasks: list[TraceabilityItem] = []

    while queue:
        curr, dist, path = queue.popleft()
        if dist >= max_depth:
            continue
        for nb in sorted(adj.get(curr, set())):
            if nb in visited:
                continue
            visited.add(nb)
            next_path = [*path, nb]
            node = nodes_by_key.get(nb)
            if node is not None and node.type == NodeType.TASK:
                tasks.append(
                    TraceabilityItem(
                        task_key=node.key,
                        task_title=node.title,
                        task_status=node.status,
                        distance=dist + 1,
                        path=next_path,
                    )
                )
            queue.append((nb, dist + 1, next_path))

    return tasks


def detect_openapi_drift(
    *,
    nodes_by_key: dict[str, NodeState],
    openapi_paths: dict[str, dict[str, Any]],
) -> list[DriftItem]:
    """Compare active api_contract nodes against live OpenAPI paths."""
    live_endpoints: set[tuple[str, str]] = set()
    for path, methods in openapi_paths.items():
        for method in methods:
            upper = method.upper()
            if upper in {"GET", "POST", "PUT", "PATCH", "DELETE"}:
                live_endpoints.add((upper, path))

    graph_endpoints: dict[tuple[str, str], str] = {}
    drift: list[DriftItem] = []

    for node in sorted(nodes_by_key.values(), key=lambda n: n.key):
        if node.type != NodeType.API_CONTRACT or node.status == "retired":
            continue
        method = str(node.data.get("method", "")).upper().strip()
        path = str(node.data.get("path", "")).strip()
        if not method or not path:
            continue
        endpoint = (method, path)
        graph_endpoints[endpoint] = node.key
        if endpoint not in live_endpoints:
            drift.append(
                DriftItem(
                    kind="missing_api",
                    node_key=node.key,
                    target=f"{method} {path}",
                    detail="Approved api_contract node is absent from OpenAPI spec.",
                )
            )

    for method, path in sorted(live_endpoints):
        if (method, path) not in graph_endpoints:
            drift.append(
                DriftItem(
                    kind="undocumented_api",
                    node_key=None,
                    target=f"{method} {path}",
                    detail="Live OpenAPI endpoint has no matching api_contract node.",
                )
            )

    return drift


def detect_schema_drift(
    *,
    nodes_by_key: dict[str, NodeState],
    db_tables: dict[str, set[str]],
) -> list[DriftItem]:
    """Compare active data_entity nodes against live PostgreSQL tables and columns."""
    drift: list[DriftItem] = []

    for node in sorted(nodes_by_key.values(), key=lambda n: n.key):
        if node.type != NodeType.DATA_ENTITY or node.status == "retired":
            continue
        table_name = str(node.data.get("table") or node.title).strip().lower()
        if not table_name:
            continue
        if table_name not in db_tables:
            drift.append(
                DriftItem(
                    kind="missing_table",
                    node_key=node.key,
                    target=table_name,
                    detail="Approved data_entity table does not exist in PostgreSQL.",
                )
            )
            continue

        live_cols = db_tables[table_name]
        raw_fields = node.data.get("fields", [])
        if isinstance(raw_fields, list):
            for entry in raw_fields:
                col_name = str(entry).split(":", 1)[0].strip().lower()
                if col_name and col_name not in live_cols:
                    drift.append(
                        DriftItem(
                            kind="missing_column",
                            node_key=node.key,
                            target=f"{table_name}.{col_name}",
                            detail="Declared entity field is missing from PostgreSQL table.",
                        )
                    )

    return drift


def build_context_pack(
    *,
    seed_keys: list[str],
    nodes_by_key: dict[str, NodeState],
    edges: set[tuple[str, str, str]],
    max_nodes: int = 20,
    max_chars: int = 4000,
) -> ContextPack:
    """Package a deterministic subgraph around seed_keys respecting node & char budgets."""
    if not seed_keys:
        raise ValidationFailedError("seed_keys must not be empty.")
    if max_nodes < 1 or max_nodes > 200:
        raise ValidationFailedError("max_nodes must be between 1 and 200.")
    if max_chars < 100 or max_chars > 50000:
        raise ValidationFailedError("max_chars must be between 100 and 50000.")
    for key in seed_keys:
        if key not in nodes_by_key:
            raise ValidationFailedError(
                f"Seed node '{key}' does not exist.",
                details={"key": key},
            )

    adj: dict[str, set[str]] = {}
    for src, tgt, _ in edges:
        adj.setdefault(src, set()).add(tgt)
        adj.setdefault(tgt, set()).add(src)

    visited: set[str] = set()
    queue: deque[str] = deque(sorted(set(seed_keys)))
    for key in queue:
        visited.add(key)

    packed_nodes: list[dict[str, Any]] = []
    used_chars = 0
    truncated = False

    while queue:
        key = queue.popleft()
        if len(packed_nodes) >= max_nodes:
            truncated = True
            break
        node = nodes_by_key[key]
        serialized = {
            "key": node.key,
            "type": node.type.value,
            "title": node.title,
            "status": node.status,
            "data": node.data,
        }
        cost = len(json.dumps(serialized, separators=(",", ":")))
        if packed_nodes and used_chars + cost > max_chars:
            truncated = True
            break
        packed_nodes.append(serialized)
        used_chars += cost
        for nb in sorted(adj.get(key, set())):
            if nb not in visited:
                visited.add(nb)
                queue.append(nb)

    included_keys = {str(n["key"]) for n in packed_nodes}
    packed_edges = [
        {"source_key": src, "target_key": tgt, "type": etype}
        for src, tgt, etype in sorted(edges)
        if src in included_keys and tgt in included_keys
    ]
    return ContextPack(
        nodes=packed_nodes,
        edges=packed_edges,
        total_chars=used_chars,
        truncated=truncated,
    )
