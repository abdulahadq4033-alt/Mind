"""Design Importer persistence and proposal service."""

from __future__ import annotations

import uuid
from typing import Any

from sqlalchemy.orm import Session

from mind.domain.errors import InvalidStateError, NotFoundError, ValidationFailedError
from mind.repositories.integrations import IntegrationRepository
from mind.repositories.models import DesignRecordModel, IntegrationProposalRecord
from mind.repositories.projects import ProjectRepository


class DesignService:
    """Backend domain service for Design Importer records and proposals."""

    def __init__(self, session: Session) -> None:
        self._session = session
        self._repo = IntegrationRepository(session)
        self._projects = ProjectRepository(session)

    def create_design(
        self,
        *,
        workspace_id: uuid.UUID,
        project_id: uuid.UUID,
        owner_id: uuid.UUID,
        name: str,
        kind: str,
        spec_payload: dict[str, Any],
    ) -> DesignRecordModel:
        """Persist an imported design record and DesignSpec in PostgreSQL."""
        project = self._projects.get_by_id(workspace_id=workspace_id, project_id=project_id)
        if project is None:
            raise NotFoundError("Project not found.", details={"project_id": str(project_id)})
        cleaned_name = name.strip()
        if not cleaned_name:
            raise ValidationFailedError("Design name must not be blank.")

        record = self._repo.create_design(
            project_id=project_id,
            owner_id=owner_id,
            name=cleaned_name,
            kind=kind.strip() or "idea",
            spec_payload=spec_payload,
        )
        self._projects.create_activity(
            workspace_id=workspace_id,
            project_id=project_id,
            project_name=project.name,
            kind="architecture",
            message=f'Imported design "{cleaned_name}" ({record.kind}).',
        )
        self._session.commit()
        return record

    def list_designs(
        self, *, workspace_id: uuid.UUID, project_id: uuid.UUID, owner_id: uuid.UUID
    ) -> list[DesignRecordModel]:
        """List design records scoped to project and owner."""
        if self._projects.get_by_id(workspace_id=workspace_id, project_id=project_id) is None:
            raise NotFoundError("Project not found.", details={"project_id": str(project_id)})
        return self._repo.list_designs(project_id=project_id, owner_id=owner_id)

    def get_design(
        self,
        *,
        workspace_id: uuid.UUID,
        project_id: uuid.UUID,
        owner_id: uuid.UUID,
        design_id: uuid.UUID,
    ) -> DesignRecordModel:
        """Fetch a design record scoped to project and owner."""
        if self._projects.get_by_id(workspace_id=workspace_id, project_id=project_id) is None:
            raise NotFoundError("Project not found.", details={"project_id": str(project_id)})
        record = self._repo.get_design(
            project_id=project_id, owner_id=owner_id, design_id=design_id
        )
        if record is None:
            raise NotFoundError("Design record not found.", details={"design_id": str(design_id)})
        return record

    def update_design(
        self,
        *,
        workspace_id: uuid.UUID,
        project_id: uuid.UUID,
        owner_id: uuid.UUID,
        design_id: uuid.UUID,
        name: str | None = None,
        archived: bool | None = None,
        spec_payload: dict[str, Any] | None = None,
    ) -> DesignRecordModel:
        """Rename, archive/restore, or update a design record."""
        record = self.get_design(
            workspace_id=workspace_id,
            project_id=project_id,
            owner_id=owner_id,
            design_id=design_id,
        )
        cleaned_name: str | None = None
        if name is not None:
            cleaned_name = name.strip()
            if not cleaned_name:
                raise ValidationFailedError("Design name must not be blank.")
        updated = self._repo.update_design(
            record,
            name=cleaned_name,
            archived=archived,
            spec_payload=spec_payload,
        )
        self._session.commit()
        return updated

    def delete_design(
        self,
        *,
        workspace_id: uuid.UUID,
        project_id: uuid.UUID,
        owner_id: uuid.UUID,
        design_id: uuid.UUID,
    ) -> None:
        """Delete a design record."""
        record = self.get_design(
            workspace_id=workspace_id,
            project_id=project_id,
            owner_id=owner_id,
            design_id=design_id,
        )
        self._repo.delete_design(record)
        self._session.commit()

    def create_proposal(
        self,
        *,
        workspace_id: uuid.UUID,
        project_id: uuid.UUID,
        source_ref: str,
        proposal_payload: dict[str, Any],
    ) -> IntegrationProposalRecord:
        """Persist a pending design integration proposal."""
        if self._projects.get_by_id(workspace_id=workspace_id, project_id=project_id) is None:
            raise NotFoundError("Project not found.", details={"project_id": str(project_id)})
        record = self._repo.create_integration_proposal(
            project_id=project_id,
            kind="design",
            source_ref=source_ref,
            proposal_payload=proposal_payload,
        )
        self._session.commit()
        return record

    def decide_proposal(
        self,
        *,
        workspace_id: uuid.UUID,
        project_id: uuid.UUID,
        proposal_id: uuid.UUID,
        decision: str,
    ) -> IntegrationProposalRecord:
        """Approve, reject, or roll back a persisted design integration proposal."""
        project = self._projects.get_by_id(workspace_id=workspace_id, project_id=project_id)
        if project is None:
            raise NotFoundError("Project not found.", details={"project_id": str(project_id)})
        record = self._repo.get_integration_proposal(
            project_id=project_id, proposal_id=proposal_id
        )
        if record is None or record.kind != "design":
            raise NotFoundError("Design integration proposal not found.")
        if decision == "approved" and record.status != "pending":
            raise InvalidStateError(f"Cannot approve proposal in status '{record.status}'.")
        if decision == "rejected" and record.status != "pending":
            raise InvalidStateError(f"Cannot reject proposal in status '{record.status}'.")
        if decision == "rolled_back" and record.status != "approved":
            raise InvalidStateError(f"Cannot roll back proposal in status '{record.status}'.")

        updated = self._repo.set_proposal_status(record, status=decision)
        self._projects.create_activity(
            workspace_id=workspace_id,
            project_id=project_id,
            project_name=project.name,
            kind="architecture",
            message=f"Design proposal ({record.source_ref}) marked {decision}.",
        )
        self._session.commit()
        return updated
