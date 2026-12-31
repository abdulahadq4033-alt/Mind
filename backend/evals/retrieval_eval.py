"""Retrieval quality evaluation harness comparing keyword vs hybrid vs reranked retrieval."""

from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True)
class EvalQuery:
    query: str
    relevant_files: set[str]


EVAL_DATASET: list[EvalQuery] = [
    EvalQuery(
        query="JWT authentication token verification",
        relevant_files={"backend/src/mind/api/deps.py", "backend/src/mind/services/auth_provider.py"},
    ),
    EvalQuery(
        query="Typed context registry attachments and versioning",
        relevant_files={"backend/src/mind/services/context_registry.py"},
    ),
    EvalQuery(
        query="NetworkX circular dependency detection",
        relevant_files={"backend/src/mind/domain/graph_analysis.py"},
    ),
]


def recall_at_k(retrieved: list[str], relevant: set[str], k: int = 5) -> float:
    """Compute Recall@K for a single query."""
    if not relevant:
        return 0.0
    hits = sum(1 for path in retrieved[:k] if path in relevant)
    return hits / len(relevant)


def mrr(retrieved: list[str], relevant: set[str]) -> float:
    """Compute Mean Reciprocal Rank for a single query."""
    for idx, path in enumerate(retrieved, start=1):
        if path in relevant:
            return 1.0 / idx
    return 0.0
