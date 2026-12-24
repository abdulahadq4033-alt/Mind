"""Offline unit tests for the Phase 4 evaluation harness and module prompts."""

from __future__ import annotations

import json
from pathlib import Path

from evals.runner import run_eval_cases

from mind.config import Settings
from mind.inference.port import ProviderResponse, ProviderTarget, TaskType
from mind.inference.prompts import get_module_prompt
from mind.inference.routing import StaticRouter


class _EvalFakeProvider:
    def complete(self, *, system_prompt: str, user_prompt: str, model: str) -> ProviderResponse:
        # Return valid DraftProposalOutput tailored to each eval case prompt.
        data = json.loads(user_prompt)
        instr = str(data["instruction"]).lower()
        if "24-hour" in instr:
            op = {
                "op": "create_node",
                "key": "REQ-4",
                "type": "requirement",
                "title": "24-hour cancellation limit",
            }
        elif "rate-limiter" in instr:
            op = {
                "op": "create_node",
                "key": "COMP-RATE",
                "type": "component",
                "title": "rate-limiter",
            }
        elif "fine" in instr:
            op = {
                "op": "create_node",
                "key": "ENT-FINE",
                "type": "data_entity",
                "title": "fine",
                "data": {"fields": ["id: int", "amount: int"]},
            }
        elif "get /bookings" in instr and "api" in instr:
            op = {
                "op": "create_node",
                "key": "API-GET-BOOKING",
                "type": "api_contract",
                "title": "GET /bookings/{id}",
            }
        elif "auth_rule" in instr:
            op = {
                "op": "create_node",
                "key": "AUTH-LIBRARIAN",
                "type": "auth_rule",
                "title": "Require librarian role",
            }
        elif "ui view" in instr:
            op = {
                "op": "create_node",
                "key": "UI-BOOKINGS",
                "type": "ui_view",
                "title": "Bookings list",
                "data": {"route": "/bookings"},
            }
        elif "postgresql" in instr:
            op = {
                "op": "create_node",
                "key": "INFRA-PG",
                "type": "infrastructure",
                "title": "PostgreSQL 17",
            }
        elif "implementation task" in instr:
            op = {
                "op": "create_node",
                "key": "TASK-GET-BOOKING",
                "type": "task",
                "title": "Implement GET /bookings/{id}",
            }
        else:
            op = {
                "op": "create_node",
                "key": "DEC-UUID",
                "type": "decision",
                "title": "Use UUID member IDs",
                "data": {
                    "context": "Avoid sequential ID guessing",
                    "choice": "UUIDv4",
                    "consequences": "Larger index keys",
                },
            }

        payload = {"rationale": "Eval draft", "operations": [op]}
        return ProviderResponse(
            content=json.dumps(payload),
            model=model,
            input_tokens=20,
            output_tokens=15,
        )


def test_all_planning_modules_have_prompts() -> None:
    """Every Phase 4 planning TaskType has a non-empty versioned prompt."""
    planning_types = [
        TaskType.REQUIREMENTS,
        TaskType.SYSTEM_ARCHITECTURE,
        TaskType.DATABASE,
        TaskType.API,
        TaskType.SECURITY,
        TaskType.FRONTEND_UX,
        TaskType.INFRASTRUCTURE,
        TaskType.TASK_PLANNING,
        TaskType.VALIDATION,
    ]
    for tt in planning_types:
        prompt = get_module_prompt(tt)
        assert tt.value in prompt
        assert "Proposals only" in prompt


def test_eval_runner_passes_all_9_cases_offline() -> None:
    """All 9 fixed eval cases pass schema and semantic checks with fake provider."""
    cases_path = Path(__file__).resolve().parents[2] / "evals" / "cases.json"
    router = StaticRouter(
        settings=Settings(),
        providers={ProviderTarget.GROQ: _EvalFakeProvider()},
    )
    results = run_eval_cases(cases_path=cases_path, router=router)
    assert len(results) == 9
    assert all(r.passed for r in results)
