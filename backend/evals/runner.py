"""Evaluation runner for Phase 4 planning modules (kept separate from unit tests)."""

from __future__ import annotations

import json
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from mind.config import Settings, get_settings
from mind.domain.errors import MindError
from mind.domain.graph import NodeType
from mind.domain.proposals import (
    ActorType,
    CreateNodeOp,
    NodeState,
    UpdateNodeOp,
    validate_operations_against_graph,
)
from mind.inference.adapters import build_configured_providers
from mind.inference.pipeline import InferencePipeline
from mind.inference.port import TaskType
from mind.inference.routing import StaticRouter
from mind.services.planning import DraftProposalOutput


@dataclass(frozen=True)
class EvalCaseResult:
    """Result of running a single Phase 4 evaluation case."""

    case_id: str
    task_type: str
    passed: bool
    error: str | None = None
    tokens: int = 0
    latency_ms: int = 0


def run_eval_cases(
    *,
    cases_path: Path,
    router: StaticRouter,
) -> list[EvalCaseResult]:
    """Execute fixed evaluation cases through InferencePipeline + semantic checks."""
    raw_cases: list[dict[str, Any]] = json.loads(cases_path.read_text(encoding="utf-8"))
    pipeline = InferencePipeline(router)
    results: list[EvalCaseResult] = []

    for case in raw_cases:
        case_id = str(case["id"])
        task_type = TaskType(case["task_type"])
        expected_type = NodeType(case["expected_node_type"])
        existing_nodes = {
            str(n["key"]): NodeState(
                key=str(n["key"]),
                type=NodeType(n["type"]),
                title=str(n["title"]),
                data=dict(n.get("data", {})),
                status=str(n.get("status", "active")),
                provenance=str(n.get("provenance", "human")),
            )
            for n in case.get("existing_nodes", [])
        }
        existing_edges: set[tuple[str, str, str]] = {
            (str(e[0]), str(e[1]), str(e[2])) for e in case.get("existing_edges", [])
        }

        try:
            draft, metrics = pipeline.generate(
                task_type=task_type,
                output_schema=DraftProposalOutput,
                input_data={
                    "instruction": case["prompt"],
                    "existing_nodes": case.get("existing_nodes", []),
                },
            )
            validate_operations_against_graph(
                draft.operations,
                existing_nodes=existing_nodes,
                existing_edges=existing_edges,
                actor=ActorType.MODEL,
            )
            has_expected = any(
                (isinstance(op, CreateNodeOp) and op.type == expected_type)
                or (
                    isinstance(op, UpdateNodeOp)
                    and op.key in existing_nodes
                    and existing_nodes[op.key].type == expected_type
                )
                for op in draft.operations
            )
            if not has_expected:
                results.append(
                    EvalCaseResult(
                        case_id=case_id,
                        task_type=task_type.value,
                        passed=False,
                        error=f"Missing expected node type '{expected_type.value}'",
                        tokens=metrics.input_tokens + metrics.output_tokens,
                        latency_ms=metrics.latency_ms,
                    )
                )
            else:
                results.append(
                    EvalCaseResult(
                        case_id=case_id,
                        task_type=task_type.value,
                        passed=True,
                        tokens=metrics.input_tokens + metrics.output_tokens,
                        latency_ms=metrics.latency_ms,
                    )
                )
        except MindError as exc:
            results.append(
                EvalCaseResult(
                    case_id=case_id,
                    task_type=task_type.value,
                    passed=False,
                    error=f"{exc.code}: {exc.message}",
                )
            )
    return results


def main() -> None:
    """CLI entrypoint to run the Phase 4 evaluation suite against configured providers."""
    settings: Settings = get_settings()
    router = StaticRouter(settings=settings, providers=build_configured_providers(settings))
    cases_path = Path(__file__).resolve().parent / "cases.json"
    results = run_eval_cases(cases_path=cases_path, router=router)
    print(json.dumps([r.__dict__ for r in results], indent=2))


if __name__ == "__main__":
    main()
