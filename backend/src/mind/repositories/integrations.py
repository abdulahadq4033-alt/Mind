"""Repositories for Open Source Explorer, Design Importer, and UI/UX Flow Graphs."""

from __future__ import annotations

import uuid
from datetime import UTC, datetime
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from mind.repositories.models import (
    DesignRecordModel,
    IntegrationProposalRecord,
    RepositoryImport,
    UiFlowGraphModel,
)


class IntegrationRepository:
    """Persistence helpers for repository imports, proposals, designs, and flow graphs."""

    def __init__(self, session: Session) -> None:
        self._session = session

    # --- Repository Imports ---

    def create_repo_import(
        self,
        *,
        project_id: uuid.UUID,
        owner: str,
        repo: str,
        commit_sha: str,
        license_spdx: str | None,
        analysis_payload: dict[str, Any],
    ) -> RepositoryImport:
        record = RepositoryImport(
            project_id=project_id,
            owner=owner,
            repo=repo,
            commit_sha=commit_sha,
            license_spdx=license_spdx,
            analysis_payload=analysis_payload,
        )
        self._session.add(record)
        self._session.flush()
        self._session.refresh(record)
        return record

    def list_repo_imports(self, *, project_id: uuid.UUID) -> list[RepositoryImport]:
        stmt = (
            select(RepositoryImport)
            .where(RepositoryImport.project_id == project_id)
            .order_by(RepositoryImport.created_at.desc())
        )
        return list(self._session.scalars(stmt))

    # --- Integration Proposals ---

    def create_integration_proposal(
        self,
        *,
        project_id: uuid.UUID,
        kind: str,
        source_ref: str,
        proposal_payload: dict[str, Any],
    ) -> IntegrationProposalRecord:
        record = IntegrationProposalRecord(
            project_id=project_id,
            kind=kind,
            source_ref=source_ref,
            status="pending",
            proposal_payload=proposal_payload,
        )
        self._session.add(record)
        self._session.flush()
        self._session.refresh(record)
        return record

    def get_integration_proposal(
        self, *, project_id: uuid.UUID, proposal_id: uuid.UUID
    ) -> IntegrationProposalRecord | None:
        stmt = select(IntegrationProposalRecord).where(
            IntegrationProposalRecord.id == proposal_id,
            IntegrationProposalRecord.project_id == project_id,
        )
        return self._session.scalar(stmt)

    def list_integration_proposals(
        self, *, project_id: uuid.UUID, kind: str | None = None
    ) -> list[IntegrationProposalRecord]:
        stmt = (
            select(IntegrationProposalRecord)
            .where(IntegrationProposalRecord.project_id == project_id)
            .order_by(IntegrationProposalRecord.created_at.desc())
        )
        if kind is not None:
            stmt = stmt.where(IntegrationProposalRecord.kind == kind)
        return list(self._session.scalars(stmt))

    def set_proposal_status(
        self, record: IntegrationProposalRecord, *, status: str
    ) -> IntegrationProposalRecord:
        record.status = status
        record.decided_at = datetime.now(UTC)
        self._session.flush()
        self._session.refresh(record)
        return record

    # --- Design Records ---

    def create_design(
        self,
        *,
        project_id: uuid.UUID,
        owner_id: uuid.UUID,
        name: str,
        kind: str,
        spec_payload: dict[str, Any],
    ) -> DesignRecordModel:
        record = DesignRecordModel(
            project_id=project_id,
            owner_id=owner_id,
            name=name,
            kind=kind,
            archived=False,
            spec_payload=spec_payload,
        )
        self._session.add(record)
        self._session.flush()
        self._session.refresh(record)
        return record

    def get_design(
        self, *, project_id: uuid.UUID, owner_id: uuid.UUID, design_id: uuid.UUID
    ) -> DesignRecordModel | None:
        stmt = select(DesignRecordModel).where(
            DesignRecordModel.id == design_id,
            DesignRecordModel.project_id == project_id,
            DesignRecordModel.owner_id == owner_id,
        )
        return self._session.scalar(stmt)

    def list_designs(
        self, *, project_id: uuid.UUID, owner_id: uuid.UUID
    ) -> list[DesignRecordModel]:
        stmt = (
            select(DesignRecordModel)
            .where(
                DesignRecordModel.project_id == project_id,
                DesignRecordModel.owner_id == owner_id,
            )
            .order_by(DesignRecordModel.updated_at.desc())
        )
        return list(self._session.scalars(stmt))

    def list_designs_for_project(self, *, project_id: uuid.UUID) -> list[DesignRecordModel]:
        """List all non-archived design records for a project."""
        stmt = (
            select(DesignRecordModel)
            .where(
                DesignRecordModel.project_id == project_id,
                DesignRecordModel.archived.is_(False),
            )
            .order_by(DesignRecordModel.updated_at.desc())
        )
        return list(self._session.scalars(stmt))

    def update_design(
        self,
        record: DesignRecordModel,
        *,
        name: str | None = None,
        archived: bool | None = None,
        spec_payload: dict[str, Any] | None = None,
    ) -> DesignRecordModel:
        if name is not None:
            record.name = name
        if archived is not None:
            record.archived = archived
        if spec_payload is not None:
            record.spec_payload = spec_payload
        record.updated_at = datetime.now(UTC)
        self._session.flush()
        self._session.refresh(record)
        return record

    def delete_design(self, record: DesignRecordModel) -> None:
        self._session.delete(record)
        self._session.flush()

    # --- UI/UX Flow Graphs ---

    def create_flow_graph(
        self,
        *,
        project_id: uuid.UUID,
        name: str,
        graph_payload: dict[str, Any],
    ) -> UiFlowGraphModel:
        record = UiFlowGraphModel(
            project_id=project_id,
            name=name,
            graph_payload=graph_payload,
        )
        self._session.add(record)
        self._session.flush()
        self._session.refresh(record)
        return record

    def get_flow_graph(
        self, *, project_id: uuid.UUID, flow_id: uuid.UUID
    ) -> UiFlowGraphModel | None:
        stmt = select(UiFlowGraphModel).where(
            UiFlowGraphModel.id == flow_id,
            UiFlowGraphModel.project_id == project_id,
        )
        return self._session.scalar(stmt)

    def list_flow_graphs(self, *, project_id: uuid.UUID) -> list[UiFlowGraphModel]:
        stmt = (
            select(UiFlowGraphModel)
            .where(UiFlowGraphModel.project_id == project_id)
            .order_by(UiFlowGraphModel.updated_at.desc())
        )
        return list(self._session.scalars(stmt))

    def update_flow_graph(
        self,
        record: UiFlowGraphModel,
        *,
        name: str | None = None,
        graph_payload: dict[str, Any] | None = None,
    ) -> UiFlowGraphModel:
        if name is not None:
            record.name = name
        if graph_payload is not None:
            record.graph_payload = graph_payload
        record.updated_at = datetime.now(UTC)
        self._session.flush()
        self._session.refresh(record)
        return record

    def delete_flow_graph(self, record: UiFlowGraphModel) -> None:
        self._session.delete(record)
        self._session.flush()
