"""Revision persistence repository (SQLAlchemy only, project-scoped)."""

from __future__ import annotations

import uuid

from sqlalchemy import select
from sqlalchemy.orm import Session

from mind.repositories.models import Revision


class RevisionRepository:
    """Data-access operations for immutable Revision snapshots."""

    def __init__(self, session: Session) -> None:
        self._session = session

    def add(self, revision: Revision) -> Revision:
        """Insert a revision snapshot in the current transaction."""
        self._session.add(revision)
        self._session.flush()
        return revision

    def get_by_number(self, *, project_id: uuid.UUID, number: int) -> Revision | None:
        """Fetch a revision by project_id and revision number."""
        stmt = select(Revision).where(
            Revision.project_id == project_id,
            Revision.number == number,
        )
        return self._session.scalar(stmt)

    def list_page(
        self,
        *,
        project_id: uuid.UUID,
        limit: int,
        cursor: int | None = None,
    ) -> tuple[list[Revision], int | None]:
        """Return a keyset-paginated slice of revisions ordered by number."""
        stmt = (
            select(Revision)
            .where(Revision.project_id == project_id)
            .order_by(Revision.number)
            .limit(limit + 1)
        )
        if cursor is not None:
            stmt = stmt.where(Revision.number > cursor)
        rows = list(self._session.scalars(stmt))
        has_more = len(rows) > limit
        items = rows[:limit]
        next_cursor = items[-1].number if has_more else None
        return items, next_cursor
