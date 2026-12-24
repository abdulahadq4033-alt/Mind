"""Node persistence repository (SQLAlchemy only, project-scoped)."""

from __future__ import annotations

import uuid

from sqlalchemy import select
from sqlalchemy.orm import Session

from mind.repositories.models import Node


class NodeRepository:
    """Data-access operations for Node rows scoped by project_id."""

    def __init__(self, session: Session) -> None:
        self._session = session

    def get_by_id(self, *, project_id: uuid.UUID, node_id: uuid.UUID) -> Node | None:
        """Fetch a node only if it belongs to project_id."""
        stmt = select(Node).where(Node.id == node_id, Node.project_id == project_id)
        return self._session.scalar(stmt)

    def get_by_key(self, *, project_id: uuid.UUID, key: str) -> Node | None:
        """Fetch a node by its project-unique key."""
        stmt = select(Node).where(Node.project_id == project_id, Node.key == key)
        return self._session.scalar(stmt)

    def list_all(self, *, project_id: uuid.UUID) -> list[Node]:
        """Return all nodes in a project ordered deterministically by key."""
        stmt = select(Node).where(Node.project_id == project_id).order_by(Node.key)
        return list(self._session.scalars(stmt))

    def add(self, node: Node) -> Node:
        """Stage a new node in the current transaction."""
        self._session.add(node)
        self._session.flush()
        return node

    def list_page(
        self,
        *,
        project_id: uuid.UUID,
        limit: int,
        cursor: uuid.UUID | None = None,
        node_type: str | None = None,
        status: str | None = None,
    ) -> tuple[list[Node], uuid.UUID | None]:
        """Return a keyset-paginated slice of nodes in a project."""
        stmt = select(Node).where(Node.project_id == project_id).order_by(Node.id).limit(limit + 1)
        if node_type is not None:
            stmt = stmt.where(Node.type == node_type)
        if status is not None:
            stmt = stmt.where(Node.status == status)
        if cursor is not None:
            stmt = stmt.where(Node.id > cursor)
        rows = list(self._session.scalars(stmt))
        has_more = len(rows) > limit
        items = rows[:limit]
        next_cursor = items[-1].id if has_more else None
        return items, next_cursor
