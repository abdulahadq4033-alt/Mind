"""Planning intelligence service: turns model output into pending proposals."""

from __future__ import annotations

import uuid

from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from mind.domain.proposals import ActorType, ProposalOperation
from mind.inference.pipeline import InferencePipeline
from mind.inference.port import InferenceMetrics, TaskType
from mind.inference.routing import StaticRouter
from mind.repositories.models import ChangeProposal
from mind.services.context_retrieval import (
    ContextRetrievalService,
    summarize_retrieval_for_prompt,
)
from mind.services.graph import GraphReadService
from mind.services.proposals import ProposalService


class DraftProposalOutput(BaseModel):
    """Structured output schema expected from planning models."""

    rationale: str = Field(min_length=1, max_length=2000)
    operations: list[ProposalOperation] = Field(min_length=1, max_length=50)


class PlanningService:
    """Use case that drafts a pending ChangeProposal via InferencePipeline."""

    def __init__(self, session: Session, *, router: StaticRouter) -> None:
        self._session = session
        self._graph = GraphReadService(session)
        self._proposals = ProposalService(session)
        self._pipeline = InferencePipeline(router)

    def draft_proposal(
        self,
        *,
        workspace_id: uuid.UUID,
        project_id: uuid.UUID,
        task_type: TaskType,
        prompt: str,
        idempotency_key: str,
    ) -> tuple[ChangeProposal, InferenceMetrics]:
        """Generate, validate, and store a pending proposal (never writes approved state)."""
        context = self._graph.get_project_context(
            workspace_id=workspace_id,
            project_id=project_id,
            depth=1,
            max_nodes=50,
        )
        base_revision = int(context["revision"])
        retrieval = ContextRetrievalService(self._session).retrieve(
            workspace_id=workspace_id,
            project_id=project_id,
            query=prompt[:500],
            top_k=8,
            max_nodes=20,
            expand_depth=1,
            for_agent=True,
            expected_revision=base_revision,
        )
        retrieval_summary = summarize_retrieval_for_prompt(retrieval)

        draft, metrics = self._pipeline.generate(
            task_type=task_type,
            output_schema=DraftProposalOutput,
            input_data={
                "instruction": prompt,
                "project_context": context,
                "retrieval": retrieval_summary,
            },
        )

        proposal, _created = self._proposals.create_proposal(
            workspace_id=workspace_id,
            project_id=project_id,
            base_revision=base_revision,
            operations=draft.operations,
            rationale=draft.rationale,
            actor=ActorType.MODEL,
            idempotency_key=idempotency_key,
        )
        return proposal, metrics
