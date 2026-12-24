"""DeepEval rubric metric for Mind Planning Agent outputs (offline-capable)."""

from __future__ import annotations

import json
import os
from typing import Any

os.environ.setdefault("DEEPEVAL_TELEMETRY_OPT_OUT", "YES")

from deepeval.metrics import BaseMetric  # noqa: E402
from deepeval.test_case import LLMTestCase  # noqa: E402
from pydantic import ValidationError

from mind.domain.errors import MindError
from mind.domain.proposals import ActorType, NodeState, validate_operations_against_graph
from mind.services.planning import DraftProposalOutput


class MindProposalMetric(BaseMetric):
    """DeepEval metric scoring schema validity and semantic graph safety."""

    def __init__(
        self,
        *,
        existing_nodes: dict[str, NodeState] | None = None,
        existing_edges: set[tuple[str, str, str]] | None = None,
        threshold: float = 1.0,
    ) -> None:
        self.threshold = threshold
        self._existing_nodes = existing_nodes or {}
        self._existing_edges = existing_edges or set()
        self.score = 0.0
        self.reason = ""
        self.success = False

    @property
    def __name__(self) -> str:
        return "Mind Proposal Validity"

    def measure(self, test_case: LLMTestCase, *args: Any, **kwargs: Any) -> float:
        """Score 1.0 if actual_output passes schema + semantic checks, else 0.0."""
        raw = test_case.actual_output or ""
        try:
            draft = DraftProposalOutput.model_validate(json.loads(raw))
            validate_operations_against_graph(
                draft.operations,
                existing_nodes=self._existing_nodes,
                existing_edges=self._existing_edges,
                actor=ActorType.MODEL,
            )
            self.score = 1.0
            self.reason = "Output passed DraftProposalOutput schema and semantic graph checks."
        except (ValueError, ValidationError, MindError) as exc:
            self.score = 0.0
            self.reason = f"Validation failed: {exc}"
        self.success = self.score >= self.threshold
        return self.score

    async def a_measure(self, test_case: LLMTestCase, *args: Any, **kwargs: Any) -> float:
        """Async wrapper delegating to deterministic measure()."""
        return self.measure(test_case, *args, **kwargs)

    def is_successful(self) -> bool:
        """Return whether score meets threshold."""
        return self.success
