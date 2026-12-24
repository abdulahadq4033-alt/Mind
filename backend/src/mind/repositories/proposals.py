"""ChangeProposal persistence repository (SQLAlchemy only, project-scoped)."""

from __future__ import annotations

import uuid

from sqlalchemy import select
from sqlalchemy.orm import Session

from mind.repositories.models import ChangeProposal


class ProposalRepository:
    """Data-access operations for ChangeProposal rows scoped by project_id."""

    def __init__(self, session: Session) -> None:
        self._session = session

    def add(self, proposal: ChangeProposal) -> ChangeProposal:
        """Insert a change proposal and flush to obtain its generated UUID."""
        self._session.add(proposal)
        self._session.flush()
        return proposal

    def get_by_id(self, *, project_id: uuid.UUID, proposal_id: uuid.UUID) -> ChangeProposal | None:
        """Fetch a proposal only if it belongs to project_id."""
        stmt = select(ChangeProposal).where(
            ChangeProposal.id == proposal_id,
            ChangeProposal.project_id == project_id,
        )
        return self._session.scalar(stmt)

    def get_by_id_for_update(
        self, *, project_id: uuid.UUID, proposal_id: uuid.UUID
    ) -> ChangeProposal | None:
        """Fetch and lock a proposal row for update."""
        stmt = (
            select(ChangeProposal)
            .where(
                ChangeProposal.id == proposal_id,
                ChangeProposal.project_id == project_id,
            )
            .with_for_update()
        )
        return self._session.scalar(stmt)

    def get_by_idempotency_key(
        self, *, project_id: uuid.UUID, idempotency_key: str
    ) -> ChangeProposal | None:
        """Fetch an existing proposal by (project_id, idempotency_key)."""
        stmt = select(ChangeProposal).where(
            ChangeProposal.project_id == project_id,
            ChangeProposal.idempotency_key == idempotency_key,
        )
        return self._session.scalar(stmt)

    def list_page(
        self,
        *,
        project_id: uuid.UUID,
        limit: int,
        cursor: uuid.UUID | None = None,
        status: str | None = None,
    ) -> tuple[list[ChangeProposal], uuid.UUID | None]:
        """Return a keyset-paginated slice of proposals in a project."""
        stmt = (
            select(ChangeProposal)
            .where(ChangeProposal.project_id == project_id)
            .order_by(ChangeProposal.id)
            .limit(limit + 1)
        )
        if status is not None:
            stmt = stmt.where(ChangeProposal.status == status)
        if cursor is not None:
            stmt = stmt.where(ChangeProposal.id > cursor)
        rows = list(self._session.scalars(stmt))
        has_more = len(rows) > limit
        items = rows[:limit]
        next_cursor = items[-1].id if has_more else None
        return items, next_cursor
