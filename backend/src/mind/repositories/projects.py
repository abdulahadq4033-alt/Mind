"""Project persistence repository (SQLAlchemy only, always workspace-scoped)."""

from __future__ import annotations

import uuid

from sqlalchemy import select
from sqlalchemy.orm import Session

from mind.repositories.models import Project


class ProjectRepository:
    """Data-access operations for Project rows scoped by workspace_id."""

    def __init__(self, session: Session) -> None:
        self._session = session

    def create(self, *, workspace_id: uuid.UUID, name: str) -> Project:
        """Insert a new project inside a workspace."""
        project = Project(workspace_id=workspace_id, name=name, current_revision=0)
        self._session.add(project)
        self._session.flush()
        return project

    def get_by_id(self, *, workspace_id: uuid.UUID, project_id: uuid.UUID) -> Project | None:
        """Fetch a project only if it belongs to the given workspace."""
        stmt = select(Project).where(
            Project.id == project_id,
            Project.workspace_id == workspace_id,
        )
        return self._session.scalar(stmt)

    def get_by_id_unscoped(self, project_id: uuid.UUID) -> Project | None:
        """Fetch a project by primary key (for MCP allow-list resolution only)."""
        return self._session.get(Project, project_id)

    def get_by_id_for_update(
        self, *, workspace_id: uuid.UUID, project_id: uuid.UUID
    ) -> Project | None:
        """Fetch and lock a project row for update within a transaction."""
        stmt = (
            select(Project)
            .where(
                Project.id == project_id,
                Project.workspace_id == workspace_id,
            )
            .with_for_update()
        )
        return self._session.scalar(stmt)

    def list_page(
        self,
        *,
        workspace_id: uuid.UUID,
        limit: int,
        cursor: uuid.UUID | None = None,
    ) -> tuple[list[Project], uuid.UUID | None]:
        """Return a keyset-paginated slice of projects within a workspace."""
        stmt = (
            select(Project)
            .where(Project.workspace_id == workspace_id)
            .order_by(Project.id)
            .limit(limit + 1)
        )
        if cursor is not None:
            stmt = stmt.where(Project.id > cursor)
        rows = list(self._session.scalars(stmt))
        has_more = len(rows) > limit
        items = rows[:limit]
        next_cursor = items[-1].id if has_more else None
        return items, next_cursor
