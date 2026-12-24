"""ImplementationReport persistence repository (SQLAlchemy only)."""

from __future__ import annotations

import uuid

from sqlalchemy import select
from sqlalchemy.orm import Session

from mind.repositories.models import ImplementationReport


class ImplementationReportRepository:
    """Data-access operations for ImplementationReport rows."""

    def __init__(self, session: Session) -> None:
        self._session = session

    def add(self, report: ImplementationReport) -> ImplementationReport:
        """Insert a new implementation report and flush."""
        self._session.add(report)
        self._session.flush()
        return report

    def get_by_idempotency_key(
        self, *, task_node_id: uuid.UUID, idempotency_key: str
    ) -> ImplementationReport | None:
        """Fetch an existing report by (task_node_id, idempotency_key)."""
        stmt = select(ImplementationReport).where(
            ImplementationReport.task_node_id == task_node_id,
            ImplementationReport.idempotency_key == idempotency_key,
        )
        return self._session.scalar(stmt)

    def list_for_task(self, *, task_node_id: uuid.UUID) -> list[ImplementationReport]:
        """Return all reports attached to a task node."""
        stmt = select(ImplementationReport).where(ImplementationReport.task_node_id == task_node_id)
        return list(self._session.scalars(stmt))
