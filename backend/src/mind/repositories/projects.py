"""Project persistence repository (SQLAlchemy only, always workspace-scoped)."""

from __future__ import annotations

import uuid
from datetime import UTC, datetime
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from mind.repositories.models import ActivityEvent, Project


class ProjectRepository:
    """Data-access operations for Project rows scoped by workspace_id."""

    def __init__(self, session: Session) -> None:
        self._session = session

    def create(
        self,
        *,
        workspace_id: uuid.UUID,
        name: str,
        description: str = "",
        template_id: str = "blank",
        status: str = "Active",
        category: str | None = None,
        workspace_state: dict[str, Any] | None = None,
    ) -> Project:
        """Insert a new project inside a workspace."""
        project = Project(
            workspace_id=workspace_id,
            name=name,
            description=description,
            template_id=template_id,
            status=status,
            category=category,
            workspace_state=workspace_state or {},
            current_revision=0,
        )
        self._session.add(project)
        self._session.flush()
        self._session.refresh(project)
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
        search: str | None = None,
        status: str | None = None,
    ) -> tuple[list[Project], uuid.UUID | None]:
        """Return a keyset-paginated slice of projects within a workspace."""
        stmt = (
            select(Project)
            .where(Project.workspace_id == workspace_id)
            .order_by(Project.id)
            .limit(limit + 1)
        )
        if status:
            stmt = stmt.where(Project.status == status)
        if search:
            pattern = f"%{search.strip()}%"
            stmt = stmt.where(Project.name.ilike(pattern) | Project.description.ilike(pattern))
        if cursor is not None:
            stmt = stmt.where(Project.id > cursor)
        rows = list(self._session.scalars(stmt))
        has_more = len(rows) > limit
        items = rows[:limit]
        next_cursor = items[-1].id if has_more else None
        return items, next_cursor

    def update(
        self,
        project: Project,
        *,
        name: str | None = None,
        description: str | None = None,
        status: str | None = None,
        category: str | None = None,
        workspace_state: dict[str, Any] | None = None,
        touch_accessed: bool = False,
    ) -> Project:
        """Update mutable fields on a Project row."""
        if name is not None:
            project.name = name
        if description is not None:
            project.description = description
        if status is not None:
            project.status = status
        if category is not None:
            project.category = category
        if workspace_state is not None:
            project.workspace_state = workspace_state
        now = datetime.now(UTC)
        project.updated_at = now
        if touch_accessed:
            project.last_accessed_at = now
        self._session.flush()
        self._session.refresh(project)
        return project

    def delete(self, project: Project) -> None:
        """Delete a Project row."""
        self._session.delete(project)
        self._session.flush()

    def create_activity(
        self,
        *,
        workspace_id: uuid.UUID,
        project_id: uuid.UUID,
        project_name: str,
        kind: str,
        message: str,
    ) -> ActivityEvent:
        """Insert an activity log entry."""
        event = ActivityEvent(
            workspace_id=workspace_id,
            project_id=project_id,
            project_name=project_name,
            kind=kind,
            message=message,
        )
        self._session.add(event)
        self._session.flush()
        self._session.refresh(event)
        return event

    def list_activity(self, *, workspace_id: uuid.UUID, limit: int = 20) -> list[ActivityEvent]:
        """Return recent activity events for a workspace ordered newest first."""
        stmt = (
            select(ActivityEvent)
            .where(ActivityEvent.workspace_id == workspace_id)
            .order_by(ActivityEvent.created_at.desc())
            .limit(limit)
        )
        return list(self._session.scalars(stmt))
