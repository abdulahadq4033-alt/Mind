"""Unit tests for retrieval evaluation metrics and aggregation."""

from __future__ import annotations

from evals.retrieval_eval import (
    RetrievalEvalCase,
    evaluate_rankings,
    evaluate_retrieval_run,
    mrr,
    ndcg_at_k,
    precision_at_k,
    recall_at_k,
)


def test_ranking_metrics_handle_perfect_partial_and_missing_results() -> None:
    relevant = {"a", "b"}
    assert recall_at_k(["a", "b"], relevant, k=2) == 1.0
    assert precision_at_k(["a", "b"], relevant, k=2) == 1.0
    assert mrr(["x", "a"], relevant) == 0.5
    assert ndcg_at_k(["a", "b"], relevant, k=2) == 1.0
    assert recall_at_k(["x", "y"], relevant, k=2) == 0.0
    assert precision_at_k(["x", "y"], relevant, k=2) == 0.0
    assert mrr([], relevant) == 0.0
    assert ndcg_at_k([], relevant, k=2) == 0.0


def test_evaluate_rankings_aggregates_metrics_and_latency() -> None:
    cases = [
        RetrievalEvalCase(query="q1", relevant_ids={"a"}),
        RetrievalEvalCase(query="q2", relevant_ids={"b"}),
    ]
    metrics = evaluate_rankings(
        cases,
        [["a", "x"], ["x", "b"]],
        k=2,
        latency_ms=12.5,
    )
    assert metrics["queries"] == 2.0
    assert metrics["recall_at_k"] == 1.0
    assert metrics["precision_at_k"] == 0.5
    assert metrics["mrr"] == 0.75
    assert 0.0 < metrics["ndcg_at_k"] < 1.0
    assert metrics["latency_ms"] == 12.5


def test_evaluate_retrieval_run_checks_attribution_and_context_relevance() -> None:
    cases = [RetrievalEvalCase(query="jwt token", relevant_ids={"node-1"})]

    def retrieve(query: str) -> dict[str, object]:
        assert query == "jwt token"
        return {
            "nodes": [{"id": "node-1"}],
            "citations": [{"id": "node-1"}],
            "context_text": "JWT authentication token verification guidance",
        }

    metrics = evaluate_retrieval_run(cases, retrieve, k=5)
    assert metrics["recall_at_k"] == 1.0
    assert metrics["source_attribution_rate"] == 1.0
    assert metrics["context_relevance"] == 1.0
    assert metrics["avg_latency_ms"] >= 0.0
