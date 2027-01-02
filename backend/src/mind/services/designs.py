"""Design Importer persistence, revisioning, asset storage, and proposal service."""

from __future__ import annotations

import os
import re
import uuid
from pathlib import Path
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from mind.design.spec import normalize_design_spec
from mind.domain.errors import InvalidStateError, NotFoundError, ValidationFailedError
from mind.repositories.integrations import IntegrationRepository
from mind.repositories.models import (
    DesignAsset,
    DesignRecordModel,
    DesignRevisionModel,
    IntegrationProposalRecord,
)
from mind.repositories.projects import ProjectRepository


def _design_asset_root() -> Path:
    base = os.environ.get("MIND_DOCUMENT_STORAGE_DIR", "").strip() or "data/documents"
    return Path(base) / "designs"


def _safe_filename(name: str) -> str:
    cleaned = re.sub(r"[^a-zA-Z0-9._-]+", "_", name.strip()).strip("._")
    return (cleaned or "asset.bin")[:120]


class DesignService:
    """Backend domain service for Design Importer records, revisions, assets, and proposals."""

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
        auto_approve: bool = False,
    ) -> DesignRecordModel:
        """Persist an imported design record and versioned DesignSpecV2 in PostgreSQL."""
        project = self._projects.get_by_id(workspace_id=workspace_id, project_id=project_id)
        if project is None:
            raise NotFoundError("Project not found.", details={"project_id": str(project_id)})
        cleaned_name = name.strip()
        if not cleaned_name:
            raise ValidationFailedError("Design name must not be blank.")

        normalized = normalize_design_spec(spec_payload, name=cleaned_name, kind=kind).model_dump(
            mode="json"
        )
        record = self._repo.create_design(
            project_id=project_id,
            owner_id=owner_id,
            name=cleaned_name,
            kind=kind.strip() or "idea",
            spec_payload=normalized,
        )
        record.current_revision = 1
        record.approved_revision = 1 if auto_approve else None
        rev = DesignRevisionModel(
            design_id=record.id,
            project_id=project_id,
            revision=1,
            is_approved=auto_approve,
            change_summary="Initial design import",
            spec_payload=normalized,
        )
        self._session.add(rev)
        self._projects.create_activity(
            workspace_id=workspace_id,
            project_id=project_id,
            project_name=project.name,
            kind="architecture",
            message=f'Imported design "{cleaned_name}" ({record.kind}) rev 1.',
        )
        self._session.commit()
        self._session.refresh(record)
        return record

    def list_designs(
        self, *, workspace_id: uuid.UUID, project_id: uuid.UUID, owner_id: uuid.UUID
    ) -> list[DesignRecordModel]:
        """List design records scoped to project and owner."""
        if self._projects.get_by_id(workspace_id=workspace_id, project_id=project_id) is None:
            raise NotFoundError("Project not found.", details={"project_id": str(project_id)})
        return self._repo.list_designs(project_id=project_id, owner_id=owner_id)

    def list_designs_for_project(
        self, *, workspace_id: uuid.UUID, project_id: uuid.UUID
    ) -> list[DesignRecordModel]:
        """List all non-archived design records in a project (used by MCP/chatbot)."""
        if self._projects.get_by_id(workspace_id=workspace_id, project_id=project_id) is None:
            raise NotFoundError("Project not found.", details={"project_id": str(project_id)})
        return self._repo.list_designs_for_project(project_id=project_id)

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

    def get_design_in_project(
        self, *, workspace_id: uuid.UUID, project_id: uuid.UUID, design_id: uuid.UUID
    ) -> DesignRecordModel:
        """Fetch a design record scoped to project (for MCP/internal services)."""
        if self._projects.get_by_id(workspace_id=workspace_id, project_id=project_id) is None:
            raise NotFoundError("Project not found.", details={"project_id": str(project_id)})
        stmt = select(DesignRecordModel).where(
            DesignRecordModel.id == design_id,
            DesignRecordModel.project_id == project_id,
        )
        record = self._session.scalar(stmt)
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
        change_summary: str = "Updated DesignSpec",
    ) -> DesignRecordModel:
        """Rename, archive/restore, or create a new immutable DesignSpec revision."""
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

        normalized_spec: dict[str, Any] | None = None
        if spec_payload is not None:
            normalized_spec = normalize_design_spec(
                spec_payload, name=cleaned_name or record.name, kind=record.kind
            ).model_dump(mode="json")
            next_rev = int(record.current_revision or 1) + 1
            record.current_revision = next_rev
            self._session.add(
                DesignRevisionModel(
                    design_id=record.id,
                    project_id=project_id,
                    revision=next_rev,
                    is_approved=False,
                    change_summary=change_summary,
                    spec_payload=normalized_spec,
                )
            )

        updated = self._repo.update_design(
            record,
            name=cleaned_name,
            archived=archived,
            spec_payload=normalized_spec,
        )
        self._session.commit()
        self._session.refresh(updated)
        return updated

    def approve_design(
        self,
        *,
        workspace_id: uuid.UUID,
        project_id: uuid.UUID,
        owner_id: uuid.UUID,
        design_id: uuid.UUID,
        revision: int | None = None,
    ) -> DesignRecordModel:
        """Approve the current (or specified) DesignSpec revision as authoritative."""
        project = self._projects.get_by_id(workspace_id=workspace_id, project_id=project_id)
        if project is None:
            raise NotFoundError("Project not found.", details={"project_id": str(project_id)})
        record = self.get_design(
            workspace_id=workspace_id,
            project_id=project_id,
            owner_id=owner_id,
            design_id=design_id,
        )
        target_rev = revision or int(record.current_revision or 1)
        rev_row = self._session.scalar(
            select(DesignRevisionModel).where(
                DesignRevisionModel.design_id == record.id,
                DesignRevisionModel.revision == target_rev,
            )
        )
        if rev_row is None:
            rev_row = DesignRevisionModel(
                design_id=record.id,
                project_id=project_id,
                revision=target_rev,
                is_approved=True,
                change_summary="Approved design revision",
                spec_payload=record.spec_payload,
            )
            self._session.add(rev_row)
        else:
            rev_row.is_approved = True

        record.approved_revision = target_rev
        self._projects.create_activity(
            workspace_id=workspace_id,
            project_id=project_id,
            project_name=project.name,
            kind="architecture",
            message=f'Approved design "{record.name}" revision {target_rev}.',
        )
        self._session.commit()
        self._session.refresh(record)
        return record

    def list_revisions(
        self, *, workspace_id: uuid.UUID, project_id: uuid.UUID, design_id: uuid.UUID
    ) -> list[DesignRevisionModel]:
        """List immutable revisions for a design."""
        self.get_design_in_project(
            workspace_id=workspace_id, project_id=project_id, design_id=design_id
        )
        stmt = (
            select(DesignRevisionModel)
            .where(DesignRevisionModel.design_id == design_id)
            .order_by(DesignRevisionModel.revision.desc())
        )
        return list(self._session.scalars(stmt))

    def save_asset(
        self,
        *,
        workspace_id: uuid.UUID,
        project_id: uuid.UUID,
        design_id: uuid.UUID,
        name: str,
        mime_type: str,
        content: bytes,
    ) -> DesignAsset:
        """Persist a design asset durably on disk and record metadata in PostgreSQL."""
        self.get_design_in_project(
            workspace_id=workspace_id, project_id=project_id, design_id=design_id
        )
        safe_name = _safe_filename(name)
        dest_dir = _design_asset_root() / str(project_id) / str(design_id)
        dest_dir.mkdir(parents=True, exist_ok=True)
        dest_path = dest_dir / safe_name
        dest_path.write_bytes(content)

        asset = DesignAsset(
            design_id=design_id,
            project_id=project_id,
            name=safe_name,
            mime_type=mime_type[:120] or "application/octet-stream",
            storage_path=str(dest_path),
            size_bytes=len(content),
        )
        self._session.add(asset)
        self._session.commit()
        self._session.refresh(asset)
        return asset

    def list_assets(
        self, *, workspace_id: uuid.UUID, project_id: uuid.UUID, design_id: uuid.UUID | None = None
    ) -> list[DesignAsset]:
        """List durable DesignAsset rows for a project or specific design."""
        if self._projects.get_by_id(workspace_id=workspace_id, project_id=project_id) is None:
            raise NotFoundError("Project not found.", details={"project_id": str(project_id)})
        stmt = select(DesignAsset).where(DesignAsset.project_id == project_id)
        if design_id is not None:
            stmt = stmt.where(DesignAsset.design_id == design_id)
        return list(self._session.scalars(stmt.order_by(DesignAsset.created_at.desc())))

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

    def get_project_design_context(
        self, *, workspace_id: uuid.UUID, project_id: uuid.UUID
    ) -> dict[str, Any]:
        """Return persisted design specs (normalized to DesignSpecV2) and approved proposals."""
        project = self._projects.get_by_id(workspace_id=workspace_id, project_id=project_id)
        if project is None:
            raise NotFoundError("Project not found.", details={"project_id": str(project_id)})

        records = self._repo.list_designs_for_project(project_id=project_id)
        proposals = [
            p
            for p in self._repo.list_integration_proposals(project_id=project_id, kind="design")
            if p.status == "approved"
        ]
        state = dict(project.workspace_state or {})
        ws_designs = (
            state.get("designImports") if isinstance(state.get("designImports"), list) else []
        )

        designs = [
            {
                "id": str(r.id),
                "name": r.name,
                "kind": r.kind,
                "current_revision": int(getattr(r, "current_revision", 1) or 1),
                "approved_revision": getattr(r, "approved_revision", None),
                "spec": normalize_design_spec(r.spec_payload, name=r.name, kind=r.kind).model_dump(
                    mode="json"
                ),
                "updated_at": r.updated_at.isoformat() if r.updated_at else None,
            }
            for r in records
        ]
        approved_proposals = [
            {
                "id": str(p.id),
                "source_ref": p.source_ref,
                "proposal": p.proposal_payload,
                "decided_at": p.decided_at.isoformat() if p.decided_at else None,
            }
            for p in proposals
        ]
        has_design = bool(designs or approved_proposals or ws_designs)
        return {
            "project_id": str(project_id),
            "has_design_context": has_design,
            "designs": designs,
            "approved_design_proposals": approved_proposals,
            "workspace_design_imports": ws_designs,
            "missing_information": (
                []
                if has_design
                else ["No persisted design specification found for this project."]
            ),
        }
