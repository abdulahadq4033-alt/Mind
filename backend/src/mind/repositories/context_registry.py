"""Repository for typed Context Registry attachments, version history, and research cache."""

from __future__ import annotations

import uuid
from datetime import UTC, datetime

from sqlalchemy import select
from sqlalchemy.orm import Session

from mind.repositories.models import ContextAttachment, ContextVersion, ResearchCache


class ContextRegistryRepository:
    """Data-access layer for ContextAttachment, ContextVersion, and ResearchCache."""

    def __init__(self, session: Session) -> None:
        self._session = session

    def get_attachment(
        self, *, project_id: uuid.UUID, attachment_id: uuid.UUID
    ) -> ContextAttachment | None:
        """Fetch an attachment scoped to project_id."""
        stmt = select(ContextAttachment).where(
            ContextAttachment.id == attachment_id,
            ContextAttachment.project_id == project_id,
        )
        return self._session.scalar(stmt)

    def list_by_node(
        self,
        *,
        project_id: uuid.UUID,
        node_id: uuid.UUID,
        attachment_types: list[str] | None = None,
    ) -> list[ContextAttachment]:
        """List attachments for a specific node in a project."""
        stmt = (
            select(ContextAttachment)
            .where(
                ContextAttachment.project_id == project_id,
                ContextAttachment.node_id == node_id,
            )
            .order_by(ContextAttachment.created_at.asc(), ContextAttachment.id.asc())
        )
        if attachment_types:
            stmt = stmt.where(ContextAttachment.attachment_type.in_(attachment_types))
        return list(self._session.scalars(stmt))

    def list_by_project(
        self,
        *,
        project_id: uuid.UUID,
        node_ids: list[uuid.UUID] | None = None,
        attachment_types: list[str] | None = None,
    ) -> list[ContextAttachment]:
        """List attachments in a project with optional node and type filters."""
        stmt = (
            select(ContextAttachment)
            .where(ContextAttachment.project_id == project_id)
            .order_by(ContextAttachment.updated_at.desc(), ContextAttachment.id.asc())
        )
        if node_ids:
            stmt = stmt.where(ContextAttachment.node_id.in_(node_ids))
        if attachment_types:
            stmt = stmt.where(ContextAttachment.attachment_type.in_(attachment_types))
        return list(self._session.scalars(stmt))

    def add_attachment(self, attachment: ContextAttachment) -> ContextAttachment:
        """Persist a new attachment."""
        self._session.add(attachment)
        self._session.flush()
        return attachment

    def delete_attachment(self, attachment: ContextAttachment) -> None:
        """Remove an attachment."""
        self._session.delete(attachment)
        self._session.flush()

    def add_version(self, version_entry: ContextVersion) -> ContextVersion:
        """Persist an immutable context version record."""
        self._session.add(version_entry)
        self._session.flush()
        return version_entry

    def list_versions(
        self, *, project_id: uuid.UUID, attachment_id: uuid.UUID
    ) -> list[ContextVersion]:
        """List version history for an attachment newest-first."""
        stmt = (
            select(ContextVersion)
            .where(
                ContextVersion.project_id == project_id,
                ContextVersion.attachment_id == attachment_id,
            )
            .order_by(ContextVersion.version.desc())
        )
        return list(self._session.scalars(stmt))

    def get_research_cache(self, *, cache_key: str) -> ResearchCache | None:
        """Fetch an unexpired research cache entry."""
        now = datetime.now(UTC)
        stmt = select(ResearchCache).where(
            ResearchCache.cache_key == cache_key,
            ResearchCache.expires_at > now,
        )
        return self._session.scalar(stmt)

    def upsert_research_cache(
        self,
        *,
        cache_key: str,
        category: str,
        payload: dict[str, object],
        expires_at: datetime,
    ) -> ResearchCache:
        """Insert or update a research cache entry."""
        stmt = select(ResearchCache).where(ResearchCache.cache_key == cache_key)
        existing = self._session.scalar(stmt)
        if existing is not None:
            existing.category = category
            existing.payload = dict(payload)
            existing.expires_at = expires_at
            self._session.flush()
            return existing
        entry = ResearchCache(
            cache_key=cache_key,
            category=category,
            payload=dict(payload),
            expires_at=expires_at,
        )
        self._session.add(entry)
        self._session.flush()
        return entry
