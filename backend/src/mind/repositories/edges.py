"""Edge persistence repository (SQLAlchemy only, project-scoped)."""

from __future__ import annotations

import uuid

from sqlalchemy import select
from sqlalchemy.orm import Session

from mind.repositories.models import Edge


class EdgeRepository:
    """Data-access operations for Edge rows scoped by project_id."""

    def __init__(self, session: Session) -> None:
        self._session = session

    def list_page(
        self,
        *,
        project_id: uuid.UUID,
        limit: int,
        cursor: uuid.UUID | None = None,
        edge_type: str | None = None,
    ) -> tuple[list[Edge], uuid.UUID | None]:
        """Return a keyset-paginated slice of edges in a project."""
        stmt = select(Edge).where(Edge.project_id == project_id).order_by(Edge.id).limit(limit + 1)
        if edge_type is not None:
            stmt = stmt.where(Edge.type == edge_type)
        if cursor is not None:
            stmt = stmt.where(Edge.id > cursor)
        rows = list(self._session.scalars(stmt))
        has_more = len(rows) > limit
        items = rows[:limit]
        next_cursor = items[-1].id if has_more else None
        return items, next_cursor
