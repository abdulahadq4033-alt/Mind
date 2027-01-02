"""Retrieval quality evaluation harness comparing keyword vs hybrid retrieval."""

from __future__ import annotations

import math
import re
import time
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path
from typing import Any


@dataclass(frozen=True)
class EvalQuery:
    query: str
    relevant_files: set[str]


@dataclass(frozen=True)
class RetrievalEvalCase:
    """One retrieval evaluation query with its relevant node or chunk IDs."""

    query: str
    relevant_ids: set[str]


EVAL_DATASET: list[EvalQuery] = [
    EvalQuery(
        query="JWT authentication token verification",
        relevant_files={"api/deps.py", "services/auth_provider.py"},
    ),
    EvalQuery(
        query="Typed context registry attachments and versioning",
        relevant_files={"services/context_registry.py"},
    ),
    EvalQuery(
        query="NetworkX circular dependency detection",
        relevant_files={"domain/graph_analysis.py", "intelligence/architecture_analysis.py"},
    ),
    EvalQuery(
        query="Incremental repository indexing SHA-256 hash",
        relevant_files={"intelligence/indexing.py"},
    ),
]


def recall_at_k(retrieved: list[str], relevant: set[str], k: int = 5) -> float:
    """Compute Recall@K for a single query."""
    if not relevant:
        return 0.0
    hits = sum(1 for path in retrieved[:k] if path in relevant)
    return hits / len(relevant)


def precision_at_k(retrieved: list[str], relevant: set[str], k: int = 5) -> float:
    """Compute Precision@K for a single query."""
    if k <= 0 or not relevant:
        return 0.0
    hits = sum(1 for path in retrieved[:k] if path in relevant)
    return hits / k


def mrr(retrieved: list[str], relevant: set[str]) -> float:
    """Compute Reciprocal Rank for a single query."""
    for idx, path in enumerate(retrieved, start=1):
        if path in relevant:
            return 1.0 / idx
    return 0.0


def ndcg_at_k(retrieved: list[str], relevant: set[str], k: int = 5) -> float:
    """Compute binary NDCG@K for a single query."""
    if k <= 0 or not relevant:
        return 0.0
    dcg = 0.0
    for idx, path in enumerate(retrieved[:k], start=1):
        if path in relevant:
            dcg += 1.0 / math.log2(idx + 1)
    ideal_hits = min(k, len(relevant))
    idcg = sum(1.0 / math.log2(idx + 1) for idx in range(1, ideal_hits + 1))
    return dcg / idcg if idcg > 0 else 0.0


def evaluate_rankings(
    cases: list[RetrievalEvalCase],
    rankings: list[list[str]],
    *,
    k: int = 5,
    latency_ms: float = 0.0,
) -> dict[str, float]:
    """Aggregate Recall@K, Precision@K, MRR, NDCG@K, and latency over cases."""
    if not cases:
        return {
            "queries": 0.0,
            "recall_at_k": 0.0,
            "precision_at_k": 0.0,
            "mrr": 0.0,
            "ndcg_at_k": 0.0,
            "latency_ms": round(latency_ms, 2),
        }
    recalls: list[float] = []
    precisions: list[float] = []
    mrrs: list[float] = []
    ndcgs: list[float] = []
    for case, ranking in zip(cases, rankings, strict=True):
        recalls.append(recall_at_k(ranking, case.relevant_ids, k=k))
        precisions.append(precision_at_k(ranking, case.relevant_ids, k=k))
        mrrs.append(mrr(ranking, case.relevant_ids))
        ndcgs.append(ndcg_at_k(ranking, case.relevant_ids, k=k))
    return {
        "queries": float(len(cases)),
        "recall_at_k": round(sum(recalls) / len(recalls), 4),
        "precision_at_k": round(sum(precisions) / len(precisions), 4),
        "mrr": round(sum(mrrs) / len(mrrs), 4),
        "ndcg_at_k": round(sum(ndcgs) / len(ndcgs), 4),
        "latency_ms": round(latency_ms, 2),
    }


def evaluate_retrieval_run(
    cases: list[RetrievalEvalCase],
    retrieve_fn: Callable[[str], dict[str, Any]],
    *,
    k: int = 5,
) -> dict[str, float]:
    """Evaluate a retrieval callable over cases and measure attribution/relevance."""
    rankings: list[list[str]] = []
    attribution_hits = 0
    relevance_scores: list[float] = []
    total_latency_ms = 0.0

    for case in cases:
        started = time.perf_counter()
        result = retrieve_fn(case.query)
        total_latency_ms += (time.perf_counter() - started) * 1000.0

        ranking = [str(node["id"]) for node in (result.get("nodes") or [])]
        rankings.append(ranking)

        citations = result.get("citations") or []
        if citations:
            attribution_hits += 1

        terms = [t.lower() for t in re.split(r"\W+", case.query) if len(t) >= 2]
        context_text = str(result.get("context_text") or "").lower()
        if terms:
            matched = sum(1 for term in terms if term in context_text)
            relevance_scores.append(matched / len(terms))
        else:
            relevance_scores.append(0.0)

    metrics = evaluate_rankings(
        cases,
        rankings,
        k=k,
        latency_ms=total_latency_ms,
    )
    query_count = max(1, len(cases))
    metrics.update(
        {
            "avg_latency_ms": round(total_latency_ms / query_count, 2),
            "source_attribution_rate": round(attribution_hits / query_count, 4),
            "context_relevance": round(
                sum(relevance_scores) / query_count if relevance_scores else 0.0,
                4,
            ),
        }
    )
    return metrics


def evaluate_keyword_baseline(mind_src_dir: Path) -> dict[str, float]:
    """Evaluate keyword retrieval baseline over backend/src/mind."""
    docs: list[tuple[str, str]] = []
    for py_file in mind_src_dir.rglob("*.py"):
        rel = py_file.relative_to(mind_src_dir).as_posix()
        docs.append((rel, py_file.read_text(encoding="utf-8", errors="ignore").lower()))

    started = time.perf_counter()
    recalls: list[float] = []
    mrrs: list[float] = []
    for item in EVAL_DATASET:
        terms = [t.lower() for t in re.split(r"\W+", item.query) if len(t) >= 2]
        scored = []
        for rel, text in docs:
            score = sum(text.count(t) for t in terms)
            if score > 0:
                scored.append((score, rel))
        scored.sort(reverse=True)
        ranked = [rel for _, rel in scored]
        recalls.append(recall_at_k(ranked, item.relevant_files, k=5))
        mrrs.append(mrr(ranked, item.relevant_files))

    elapsed_ms = (time.perf_counter() - started) * 1000.0
    return {
        "queries": float(len(EVAL_DATASET)),
        "recall_at_5": round(sum(recalls) / len(recalls), 4),
        "mrr": round(sum(mrrs) / len(mrrs), 4),
        "latency_ms": round(elapsed_ms, 2),
    }


if __name__ == "__main__":
    src_root = Path(__file__).resolve().parents[1] / "src" / "mind"
    print("Keyword baseline:", evaluate_keyword_baseline(src_root))
