"""Service layer for recording agent implementation reports."""

from __future__ import annotations

import uuid
from typing import Any

from sqlalchemy.orm import Session

from mind.domain.errors import (
    ConflictError,
    InvalidStateError,
    NotFoundError,
    ValidationFailedError,
)
from mind.domain.graph import NodeType, TaskStatus
from mind.repositories.models import ImplementationReport
from mind.repositories.nodes import NodeRepository
from mind.repositories.projects import ProjectRepository
from mind.repositories.reports import ImplementationReportRepository

VALID_OUTCOMES = {"completed", "partial", "blocked"}


class ReportService:
    """Transactional use cases for agent implementation reports."""

    def __init__(self, session: Session) -> None:
        self._session = session
        self._projects = ProjectRepository(session)
        self._nodes = NodeRepository(session)
        self._reports = ImplementationReportRepository(session)

    def submit_report(
        self,
        *,
        workspace_id: uuid.UUID,
        project_id: uuid.UUID,
        task_id: uuid.UUID,
        idempotency_key: str,
        outcome: str,
        commit_sha: str | None,
        files_changed: list[str],
        tests: list[dict[str, Any]],
        deviations: str | None = None,
        notes: str | None = None,
    ) -> tuple[ImplementationReport, str, bool]:
        """Persist an implementation report and update task status (never to done)."""
        if self._projects.get_by_id(workspace_id=workspace_id, project_id=project_id) is None:
            raise NotFoundError(
                "Project not found.",
                details={"workspace_id": str(workspace_id), "project_id": str(project_id)},
            )

        task = self._nodes.get_by_id(project_id=project_id, node_id=task_id)
        if task is None:
            raise NotFoundError(
                "Task node not found.",
                details={"project_id": str(project_id), "task_id": str(task_id)},
            )
        if task.type != NodeType.TASK.value:
            raise ValidationFailedError(
                "Target node is not a task.",
                details={"node_id": str(task_id), "type": task.type},
            )
        if outcome not in VALID_OUTCOMES:
            raise ValidationFailedError(
                f"Invalid report outcome '{outcome}'.",
                details={"allowed": sorted(VALID_OUTCOMES)},
            )

        cleaned_key = idempotency_key.strip()
        if not cleaned_key:
            raise ValidationFailedError("idempotency_key must not be blank.")

        tests_payload: dict[str, Any] = {"items": tests}
        if notes is not None:
            tests_payload["notes"] = notes
        files_payload: dict[str, Any] = {"changed": files_changed}
        resolved_sha = (commit_sha or "").strip() or "uncommitted"

        existing = self._reports.get_by_idempotency_key(
            task_node_id=task.id,
            idempotency_key=cleaned_key,
        )
        if existing is not None:
            if (
                existing.status == outcome
                and existing.commit_sha == resolved_sha
                and existing.tests == tests_payload
                and existing.files == files_payload
                and existing.deviations == deviations
            ):
                return existing, task.status, False
            raise ConflictError(
                "Idempotency key already used with a different report payload.",
                details={"idempotency_key": cleaned_key},
            )

        if outcome == "completed" and len(tests) == 0:
            raise ValidationFailedError(
                "Completed implementation report requires at least one test entry."
            )

        if task.status == TaskStatus.DONE.value:
            raise InvalidStateError("Cannot submit an implementation report for a done task.")

        if outcome == "completed":
            task.status = TaskStatus.REVIEW.value
        elif outcome == "blocked":
            task.status = TaskStatus.BLOCKED.value
        elif outcome == "partial" and task.status == TaskStatus.TODO.value:
            task.status = TaskStatus.IN_PROGRESS.value

        report = ImplementationReport(
            task_node_id=task.id,
            commit_sha=resolved_sha,
            status=outcome,
            tests=tests_payload,
            files=files_payload,
            deviations=deviations,
            idempotency_key=cleaned_key,
        )
        self._reports.add(report)
        self._session.commit()
        return report, task.status, True
