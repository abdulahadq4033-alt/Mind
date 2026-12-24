"""PlanningSession persistence repository (SQLAlchemy only, project-scoped)."""

from __future__ import annotations

import uuid

from sqlalchemy import select
from sqlalchemy.orm import Session

from mind.repositories.models import PlanningSession


class PlanningSessionRepository:
    """Data-access operations for PlanningSession rows scoped by project_id."""

    def __init__(self, session: Session) -> None:
        self._session = session

    def add(self, planning_session: PlanningSession) -> PlanningSession:
        """Insert a new planning session and flush."""
        self._session.add(planning_session)
        self._session.flush()
        return planning_session

    def get_by_id(self, *, project_id: uuid.UUID, session_id: uuid.UUID) -> PlanningSession | None:
        """Fetch a planning session only if it belongs to project_id."""
        stmt = select(PlanningSession).where(
            PlanningSession.id == session_id,
            PlanningSession.project_id == project_id,
        )
        return self._session.scalar(stmt)

    def list_page(
        self,
        *,
        project_id: uuid.UUID,
        limit: int,
        cursor: uuid.UUID | None = None,
    ) -> tuple[list[PlanningSession], uuid.UUID | None]:
        """Return a keyset-paginated slice of planning sessions in a project."""
        stmt = (
            select(PlanningSession)
            .where(PlanningSession.project_id == project_id)
            .order_by(PlanningSession.id)
            .limit(limit + 1)
        )
        if cursor is not None:
            stmt = stmt.where(PlanningSession.id > cursor)
        rows = list(self._session.scalars(stmt))
        has_more = len(rows) > limit
        items = rows[:limit]
        next_cursor = items[-1].id if has_more else None
        return items, next_cursor
