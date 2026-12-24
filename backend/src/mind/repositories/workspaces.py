"""Workspace persistence repository (SQLAlchemy only)."""

from __future__ import annotations

import uuid

from sqlalchemy import select
from sqlalchemy.orm import Session

from mind.repositories.models import Workspace


class WorkspaceRepository:
    """Data-access operations for Workspace rows."""

    def __init__(self, session: Session) -> None:
        self._session = session

    def create(self, name: str) -> Workspace:
        """Insert a new workspace and flush to obtain its generated UUID."""
        workspace = Workspace(name=name)
        self._session.add(workspace)
        self._session.flush()
        return workspace

    def get_by_id(self, workspace_id: uuid.UUID) -> Workspace | None:
        """Fetch a workspace by primary key."""
        return self._session.get(Workspace, workspace_id)

    def list_page(
        self,
        *,
        limit: int,
        cursor: uuid.UUID | None = None,
    ) -> tuple[list[Workspace], uuid.UUID | None]:
        """Return a keyset-paginated slice of workspaces ordered by id."""
        stmt = select(Workspace).order_by(Workspace.id).limit(limit + 1)
        if cursor is not None:
            stmt = stmt.where(Workspace.id > cursor)
        rows = list(self._session.scalars(stmt))
        has_more = len(rows) > limit
        items = rows[:limit]
        next_cursor = items[-1].id if has_more else None
        return items, next_cursor
