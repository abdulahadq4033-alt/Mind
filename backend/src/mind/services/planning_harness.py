"""Service layer for managing and resuming Planning Agent sessions."""

from __future__ import annotations

import uuid

from sqlalchemy.orm import Session

from mind.domain.errors import InvalidStateError, MindError, NotFoundError, ValidationFailedError
from mind.inference.routing import StaticRouter
from mind.ingestion.converter import IngestedDocument, convert_document_to_markdown
from mind.planning.capabilities import CapabilityName, select_capabilities
from mind.planning.orchestrator import PlanningOrchestrator
from mind.repositories.models import PlanningSession, Project
from mind.repositories.planning_sessions import PlanningSessionRepository
from mind.repositories.projects import ProjectRepository
from mind.services.context_retrieval import (
    ContextRetrievalService,
    summarize_retrieval_for_prompt,
)


class PlanningHarnessService:
    """Use cases for creating, running, inspecting, and resuming planning sessions."""

    def __init__(self, session: Session, *, router: StaticRouter) -> None:
        self._session = session
        self._projects = ProjectRepository(session)
        self._sessions = PlanningSessionRepository(session)
        self._orchestrator = PlanningOrchestrator(session, router=router)

    def _require_project(self, *, workspace_id: uuid.UUID, project_id: uuid.UUID) -> Project:
        project = self._projects.get_by_id(workspace_id=workspace_id, project_id=project_id)
        if project is None:
            raise NotFoundError(
                "Project not found.",
                details={"workspace_id": str(workspace_id), "project_id": str(project_id)},
            )
        return project

    def create_and_run_session(
        self,
        *,
        workspace_id: uuid.UUID,
        project_id: uuid.UUID,
        objective: str,
        requested_capabilities: list[CapabilityName] | None = None,
    ) -> PlanningSession:
        """Create a planning session and execute its deterministic capability pipeline."""
        project = self._require_project(workspace_id=workspace_id, project_id=project_id)
        cleaned_obj = objective.strip()
        selected = select_capabilities(
            objective=cleaned_obj,
            requested=requested_capabilities,
        )

        intel_log: list[dict[str, object]] = []
        try:
            retrieval = ContextRetrievalService(self._session).retrieve(
                workspace_id=workspace_id,
                project_id=project.id,
                query=cleaned_obj[:500],
                top_k=5,
                max_nodes=15,
                expand_depth=1,
                for_agent=True,
                expected_revision=project.current_revision,
            )
            has_results = bool(
                retrieval["nodes"]
                or retrieval["edges"]
                or retrieval["attachments"]
                or retrieval["documents"]
                or retrieval["code_chunks"]
            )
            if has_results:
                summary = summarize_retrieval_for_prompt(
                    retrieval, max_chars=2000, max_citations=16, max_relevance_items=8
                )
                intel_log.append(
                    {
                        "step": "project_intelligence_retrieval",
                        "query": retrieval["query"],
                        "graph_revision": retrieval["graph_revision"],
                        "node_ids": retrieval["node_ids"][:15],
                        "edge_ids": retrieval["edge_ids"][:20],
                        "citations": summary["citations"],
                        "relevance": summary["relevance"],
                        "uncertainty": summary["uncertainty"],
                        "truncated": summary["truncated"],
                    }
                )
        except MindError:
            # Retrieval is advisory context for planning; session creation remains available.
            pass

        planning_session = PlanningSession(
            project_id=project.id,
            objective=cleaned_obj,
            status="pending",
            base_revision=project.current_revision,
            selected_capabilities=[c.value for c in selected],
            completed_capabilities=[],
            draft_operations=[],
            execution_log=intel_log,
        )
        self._sessions.add(planning_session)
        self._session.commit()

        return self._orchestrator.execute_session(
            workspace_id=workspace_id,
            project=project,
            planning_session=planning_session,
        )

    def ingest_and_plan(
        self,
        *,
        workspace_id: uuid.UUID,
        project_id: uuid.UUID,
        filename: str,
        content_bytes: bytes,
        objective: str,
        requested_capabilities: list[CapabilityName] | None = None,
    ) -> tuple[PlanningSession, IngestedDocument]:
        """Convert a document to bounded Markdown and run a planning session."""
        doc = convert_document_to_markdown(
            filename=filename,
            content_bytes=content_bytes,
            max_chars=3000,
        )
        combined_objective = f"{objective.strip()}\n\n[Source: {doc.filename}]\n{doc.markdown}"
        session = self.create_and_run_session(
            workspace_id=workspace_id,
            project_id=project_id,
            objective=combined_objective,
            requested_capabilities=requested_capabilities,
        )
        return session, doc

    def resume_session(
        self,
        *,
        workspace_id: uuid.UUID,
        project_id: uuid.UUID,
        session_id: uuid.UUID,
    ) -> PlanningSession:
        """Resume an interrupted or failed planning session from its last checkpoint."""
        project = self._require_project(workspace_id=workspace_id, project_id=project_id)
        planning_session = self._sessions.get_by_id(project_id=project.id, session_id=session_id)
        if planning_session is None:
            raise NotFoundError(
                "Planning session not found.",
                details={"project_id": str(project_id), "session_id": str(session_id)},
            )
        if planning_session.status == "completed":
            raise InvalidStateError(
                "Planning session is already completed.",
                details={"session_id": str(session_id)},
            )
        return self._orchestrator.execute_session(
            workspace_id=workspace_id,
            project=project,
            planning_session=planning_session,
        )

    def get_session(
        self,
        *,
        workspace_id: uuid.UUID,
        project_id: uuid.UUID,
        session_id: uuid.UUID,
    ) -> PlanningSession:
        """Fetch a planning session scoped to workspace_id and project_id."""
        self._require_project(workspace_id=workspace_id, project_id=project_id)
        planning_session = self._sessions.get_by_id(project_id=project_id, session_id=session_id)
        if planning_session is None:
            raise NotFoundError(
                "Planning session not found.",
                details={"project_id": str(project_id), "session_id": str(session_id)},
            )
        return planning_session

    def list_sessions(
        self,
        *,
        workspace_id: uuid.UUID,
        project_id: uuid.UUID,
        limit: int = 50,
        cursor: uuid.UUID | None = None,
    ) -> tuple[list[PlanningSession], uuid.UUID | None]:
        """List planning sessions in a workspace-scoped project."""
        self._require_project(workspace_id=workspace_id, project_id=project_id)
        if limit < 1 or limit > 100:
            raise ValidationFailedError("limit must be between 1 and 100.")
        return self._sessions.list_page(project_id=project_id, limit=limit, cursor=cursor)
