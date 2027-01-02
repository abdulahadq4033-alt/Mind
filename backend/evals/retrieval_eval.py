"""Retrieval quality evaluation harness comparing keyword vs hybrid retrieval."""

from __future__ import annotations

import re
import time
from dataclasses import dataclass
from pathlib import Path


@dataclass(frozen=True)
class EvalQuery:
    query: str
    relevant_files: set[str]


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


def mrr(retrieved: list[str], relevant: set[str]) -> float:
    """Compute Mean Reciprocal Rank for a single query."""
    for idx, path in enumerate(retrieved, start=1):
        if path in relevant:
            return 1.0 / idx
    return 0.0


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
