"""Approval persistence repository (SQLAlchemy only)."""

from __future__ import annotations

import uuid

from sqlalchemy import select
from sqlalchemy.orm import Session

from mind.repositories.models import Approval


class ApprovalRepository:
    """Data-access operations for human Approval records."""

    def __init__(self, session: Session) -> None:
        self._session = session

    def add(self, approval: Approval) -> Approval:
        """Insert an approval record in the current transaction."""
        self._session.add(approval)
        self._session.flush()
        return approval

    def get_by_proposal_id(self, proposal_id: uuid.UUID) -> Approval | None:
        """Fetch the approval record for a proposal, if any."""
        stmt = select(Approval).where(Approval.proposal_id == proposal_id)
        return self._session.scalar(stmt)
