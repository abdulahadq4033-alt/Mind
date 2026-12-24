"""Deterministic breadth-first impact traversal over the Project Context Graph."""

from __future__ import annotations

from collections import deque
from dataclasses import dataclass

from mind.domain.errors import ValidationFailedError
from mind.domain.graph import EDGE_IMPACT_DIRECTION, EdgeType
from mind.domain.proposals import (
    CreateEdgeOp,
    CreateNodeOp,
    DeleteEdgeOp,
    ProposalOperation,
    RetireNodeOp,
    UpdateNodeOp,
)


@dataclass(frozen=True)
class ImpactItem:
    """A node affected by a change, with distance and traversal path."""

    node_key: str
    distance: int
    path: list[str]


@dataclass(frozen=True)
class ImpactResult:
    """Bounded deterministic impact analysis output."""

    items: list[ImpactItem]
    truncated: bool


def compute_impact(
    *,
    seed_keys: list[str],
    valid_node_keys: set[str],
    edges: set[tuple[str, str, str]],
    max_depth: int = 5,
    max_items: int = 200,
) -> ImpactResult:
    """Run deterministic BFS following EDGE_IMPACT_DIRECTION from seed_keys."""
    if not seed_keys:
        raise ValidationFailedError("At least one seed node is required for impact analysis.")
    if max_depth < 1 or max_depth > 5:
        raise ValidationFailedError("max_depth must be between 1 and 5.")
    if max_items < 1 or max_items > 200:
        raise ValidationFailedError("max_items must be between 1 and 200.")

    for key in seed_keys:
        if key not in valid_node_keys:
            raise ValidationFailedError(
                f"Seed node '{key}' does not exist in project.",
                details={"key": key},
            )

    # Build adjacency map: changed_key -> sorted list of affected_keys.
    adj: dict[str, set[str]] = {}
    for source_key, target_key, raw_type in edges:
        edge_type = EdgeType(raw_type)
        changed_end, _affected_end = EDGE_IMPACT_DIRECTION[edge_type]
        if changed_end == "target":
            adj.setdefault(target_key, set()).add(source_key)
        else:
            adj.setdefault(source_key, set()).add(target_key)

    sorted_seeds = sorted(set(seed_keys))
    visited: set[str] = set(sorted_seeds)
    queue: deque[tuple[str, int, list[str]]] = deque((key, 0, [key]) for key in sorted_seeds)
    items: list[ImpactItem] = []
    truncated = False

    while queue:
        current_key, dist, path = queue.popleft()
        if dist >= max_depth:
            continue
        neighbors = sorted(adj.get(current_key, set()))
        for neighbor in neighbors:
            if neighbor in visited:
                continue
            visited.add(neighbor)
            next_path = [*path, neighbor]
            if len(items) >= max_items:
                truncated = True
                return ImpactResult(items=items, truncated=truncated)
            items.append(ImpactItem(node_key=neighbor, distance=dist + 1, path=next_path))
            queue.append((neighbor, dist + 1, next_path))

    return ImpactResult(items=items, truncated=truncated)


def seed_keys_from_operations(operations: list[ProposalOperation]) -> list[str]:
    """Extract unique node keys touched by a list of proposal operations."""
    keys: set[str] = set()
    for op in operations:
        if isinstance(op, CreateNodeOp | UpdateNodeOp | RetireNodeOp):
            keys.add(op.key)
        elif isinstance(op, CreateEdgeOp | DeleteEdgeOp):
            keys.add(op.source_key)
            keys.add(op.target_key)
    return sorted(keys)
