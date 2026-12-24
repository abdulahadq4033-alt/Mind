"""Harness-level evaluation runner for capability selection and orchestration."""

from __future__ import annotations

import json
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from mind.planning.capabilities import select_capabilities


@dataclass(frozen=True)
class HarnessEvalResult:
    """Result of evaluating a harness orchestration case."""

    case_id: str
    passed: bool
    selected: list[str]
    expected: list[str]


def run_harness_evals(cases_path: Path) -> list[HarnessEvalResult]:
    """Verify deterministic capability selection and dependency ordering."""
    raw_cases: list[dict[str, Any]] = json.loads(cases_path.read_text(encoding="utf-8"))
    results: list[HarnessEvalResult] = []
    for case in raw_cases:
        selected = [c.value for c in select_capabilities(objective=str(case["objective"]))]
        expected = [str(x) for x in case["expected_order"]]
        results.append(
            HarnessEvalResult(
                case_id=str(case["id"]),
                passed=selected == expected,
                selected=selected,
                expected=expected,
            )
        )
    return results
