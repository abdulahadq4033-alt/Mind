"""Open Source Explorer REST endpoints."""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Any

from fastapi import APIRouter, Depends, Query, Request, status
from pydantic import BaseModel, ConfigDict, Field

from mind.api.deps import DbSession, require_owned_workspace
from mind.config import get_settings
from mind.inference.routing import StaticRouter
from mind.services.opensource import OpenSourceService

router = APIRouter(
    prefix="/api/v1/workspaces/{workspace_id}/projects/{project_id}/opensource",
    tags=["opensource"],
    dependencies=[Depends(require_owned_workspace)],
)


class RepoImportCreate(BaseModel):
    """Persist an analyzed repository import pinned to a commit SHA."""

    owner: str = Field(min_length=1, max_length=120)
    repo: str = Field(min_length=1, max_length=200)
    commit_sha: str = Field(min_length=4, max_length=64)
    license_spdx: str | None = Field(default=None, max_length=120)
    analysis_payload: dict[str, Any] = Field(default_factory=dict)


class RepoImportResponse(BaseModel):
    """Serialized persisted repository import."""

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    project_id: uuid.UUID
    owner: str
    repo: str
    commit_sha: str
    license_spdx: str | None = None
    analysis_payload: dict[str, Any]
    created_at: datetime


class IntegrationProposalCreate(BaseModel):
    """Persist an open-source integration proposal."""

    source_ref: str = Field(min_length=1, max_length=200)
    proposal_payload: dict[str, Any] = Field(default_factory=dict)


class IntegrationProposalResponse(BaseModel):
    """Serialized integration proposal."""

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    project_id: uuid.UUID
    kind: str
    source_ref: str
    status: str
    proposal_payload: dict[str, Any]
    created_at: datetime
    decided_at: datetime | None = None


@router.get("/search")
def search_repositories(
    session: DbSession,
    q: str = Query(min_length=1, max_length=200),
    language: str | None = Query(default=None, max_length=64),
    sort: str | None = Query(default=None, max_length=32),
    page: int = Query(default=1, ge=1, le=50),
) -> dict[str, Any]:
    """Search public GitHub repositories via the FastAPI backend."""
    token = get_settings().github_token
    return OpenSourceService(session, github_token=token).search_repositories(
        query=q,
        language=language,
        sort=sort,
        page=page,
    )


@router.post("/imports", response_model=RepoImportResponse, status_code=status.HTTP_201_CREATED)
def save_repository_import(
    workspace_id: uuid.UUID,
    project_id: uuid.UUID,
    payload: RepoImportCreate,
    session: DbSession,
) -> RepoImportResponse:
    """Persist a pinned-commit repository analysis."""
    record = OpenSourceService(session).save_repository_import(
        workspace_id=workspace_id,
        project_id=project_id,
        owner=payload.owner,
        repo=payload.repo,
        commit_sha=payload.commit_sha,
        license_spdx=payload.license_spdx,
        analysis_payload=payload.analysis_payload,
    )
    return RepoImportResponse.model_validate(record)


@router.get("/imports", response_model=list[RepoImportResponse])
def list_repository_imports(
    workspace_id: uuid.UUID,
    project_id: uuid.UUID,
    session: DbSession,
) -> list[RepoImportResponse]:
    """List persisted repository imports for the project."""
    records = OpenSourceService(session).list_repository_imports(
        workspace_id=workspace_id,
        project_id=project_id,
    )
    return [RepoImportResponse.model_validate(item) for item in records]


@router.post(
    "/proposals",
    response_model=IntegrationProposalResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_opensource_proposal(
    workspace_id: uuid.UUID,
    project_id: uuid.UUID,
    payload: IntegrationProposalCreate,
    session: DbSession,
) -> IntegrationProposalResponse:
    """Persist a pending open-source integration proposal."""
    record = OpenSourceService(session).create_proposal(
        workspace_id=workspace_id,
        project_id=project_id,
        source_ref=payload.source_ref,
        proposal_payload=payload.proposal_payload,
    )
    return IntegrationProposalResponse.model_validate(record)


@router.get("/proposals", response_model=list[IntegrationProposalResponse])
def list_opensource_proposals(
    workspace_id: uuid.UUID,
    project_id: uuid.UUID,
    session: DbSession,
) -> list[IntegrationProposalResponse]:
    """List persisted open-source integration proposals."""
    records = OpenSourceService(session).list_proposals(
        workspace_id=workspace_id,
        project_id=project_id,
    )
    return [IntegrationProposalResponse.model_validate(item) for item in records]


@router.post("/proposals/{proposal_id}/approve", response_model=IntegrationProposalResponse)
def approve_opensource_proposal(
    workspace_id: uuid.UUID,
    project_id: uuid.UUID,
    proposal_id: uuid.UUID,
    session: DbSession,
) -> IntegrationProposalResponse:
    """Approve an open-source integration proposal."""
    record = OpenSourceService(session).decide_proposal(
        workspace_id=workspace_id,
        project_id=project_id,
        proposal_id=proposal_id,
        decision="approved",
    )
    return IntegrationProposalResponse.model_validate(record)


@router.post("/proposals/{proposal_id}/reject", response_model=IntegrationProposalResponse)
def reject_opensource_proposal(
    workspace_id: uuid.UUID,
    project_id: uuid.UUID,
    proposal_id: uuid.UUID,
    session: DbSession,
) -> IntegrationProposalResponse:
    """Reject an open-source integration proposal."""
    record = OpenSourceService(session).decide_proposal(
        workspace_id=workspace_id,
        project_id=project_id,
        proposal_id=proposal_id,
        decision="rejected",
    )
    return IntegrationProposalResponse.model_validate(record)


class RepoAskRequest(BaseModel):
    """Natural-language question against a pinned repository snapshot."""

    owner: str = Field(min_length=1, max_length=120)
    repo: str = Field(min_length=1, max_length=200)
    commit_sha: str = Field(min_length=4, max_length=64)
    question: str = Field(min_length=2, max_length=2000)
    history: list[dict[str, str]] = Field(default_factory=list, max_length=20)
    selected_node_id: str | None = Field(default=None, max_length=220)
    analysis: dict[str, Any] | None = None
    retrieved_files: list[dict[str, str]] = Field(default_factory=list, max_length=20)
    project_profile: dict[str, Any] | None = None


@router.post("/ask")
def ask_repository_assistant(
    workspace_id: uuid.UUID,
    project_id: uuid.UUID,
    payload: RepoAskRequest,
    request: Request,
    session: DbSession,
) -> dict[str, Any]:
    """Answer a repository question using intelligent retrieval + configured Groq provider."""
    token = get_settings().github_token
    inference_router: StaticRouter | None = getattr(request.app.state, "inference_router", None)
    return OpenSourceService(session, github_token=token).ask_repository(
        workspace_id=workspace_id,
        project_id=project_id,
        owner=payload.owner,
        repo=payload.repo,
        commit_sha=payload.commit_sha,
        question=payload.question,
        history=payload.history,
        selected_node_id=payload.selected_node_id,
        analysis=payload.analysis,
        retrieved_files=payload.retrieved_files,
        project_profile=payload.project_profile,
        inference_router=inference_router,
    )


@router.post("/proposals/{proposal_id}/rollback", response_model=IntegrationProposalResponse)
def rollback_opensource_proposal(
    workspace_id: uuid.UUID,
    project_id: uuid.UUID,
    proposal_id: uuid.UUID,
    session: DbSession,
) -> IntegrationProposalResponse:
    """Roll back an approved open-source integration proposal."""
    record = OpenSourceService(session).decide_proposal(
        workspace_id=workspace_id,
        project_id=project_id,
        proposal_id=proposal_id,
        decision="rolled_back",
    )
    return IntegrationProposalResponse.model_validate(record)
