"""REST endpoints for project Documentation ingestion and central context proposals."""

from __future__ import annotations

import uuid
from typing import Annotated, Any

from fastapi import APIRouter, Depends, File, Request, Response, UploadFile, status
from pydantic import BaseModel, Field

from mind.api.deps import CurrentUser, DbSession, require_owned_workspace
from mind.repositories.models import DocumentContextProposal, ProjectDocument
from mind.services.documentation import DocumentIngestionService

router = APIRouter(
    prefix="/api/v1/workspaces/{workspace_id}/projects/{project_id}/documents",
    tags=["documentation"],
    dependencies=[Depends(require_owned_workspace)],
)


class ApproveProposalRequest(BaseModel):
    """Payload to approve all or selected categories of a document context proposal."""

    selected_categories: list[str] | None = Field(default=None)


def _serialize_doc(doc: ProjectDocument) -> dict[str, Any]:
    return {
        "id": str(doc.id),
        "project_id": str(doc.project_id),
        "filename": doc.filename,
        "file_ext": doc.file_ext,
        "file_size_bytes": doc.file_size_bytes,
        "ingestion_status": doc.ingestion_status,
        "error_message": doc.error_message,
        "version": doc.version,
        "last_processed_at": doc.last_processed_at.isoformat() if doc.last_processed_at else None,
        "created_at": doc.created_at.isoformat(),
        "extracted_preview": (doc.extracted_markdown or "")[:800],
    }


def _serialize_proposal(prop: DocumentContextProposal) -> dict[str, Any]:
    extracted = prop.extracted_data if isinstance(prop.extracted_data, dict) else {}
    return {
        "id": str(prop.id),
        "project_id": str(prop.project_id),
        "document_id": str(prop.document_id),
        "status": prop.status,
        "summary": prop.summary,
        "extracted_data": prop.extracted_data,
        "impact_analysis": prop.impact_analysis,
        "applied_items": prop.applied_items,
        "content_origin": extracted.get("content_origin"),
        "extraction_method": extracted.get("extraction_method"),
        "reviewed_at": prop.reviewed_at.isoformat() if prop.reviewed_at else None,
        "created_at": prop.created_at.isoformat(),
    }


@router.get("")
def list_documents(
    workspace_id: uuid.UUID,
    project_id: uuid.UUID,
    session: DbSession,
) -> dict[str, Any]:
    """List ingested documents and context proposals for a project."""
    docs, proposals = DocumentIngestionService(session).list_documents_and_proposals(
        project_id=project_id
    )
    return {
        "documents": [_serialize_doc(d) for d in docs],
        "proposals": [_serialize_proposal(p) for p in proposals],
    }


@router.post("/upload", status_code=status.HTTP_201_CREATED)
async def upload_document(
    request: Request,
    workspace_id: uuid.UUID,
    project_id: uuid.UUID,
    session: DbSession,
    file: Annotated[UploadFile, File()],
) -> dict[str, Any]:
    """Upload, validate, extract, and analyze a project document."""
    content_bytes = await file.read()
    router_instance = getattr(request.app.state, "inference_router", None)
    doc, proposal = DocumentIngestionService(session, router=router_instance).ingest_upload(
        project_id=project_id,
        filename=file.filename or "document.txt",
        content_bytes=content_bytes,
    )
    return {
        "document": _serialize_doc(doc),
        "proposal": _serialize_proposal(proposal) if proposal else None,
    }


@router.post("/{document_id}/reprocess")
def reprocess_document(
    request: Request,
    workspace_id: uuid.UUID,
    project_id: uuid.UUID,
    document_id: uuid.UUID,
    session: DbSession,
) -> dict[str, Any]:
    """Reprocess an existing document and generate an updated context proposal."""
    router_instance = getattr(request.app.state, "inference_router", None)
    doc, proposal = DocumentIngestionService(session, router=router_instance).reprocess_document(
        project_id=project_id,
        document_id=document_id,
    )
    return {
        "document": _serialize_doc(doc),
        "proposal": _serialize_proposal(proposal) if proposal else None,
    }


@router.delete("/{document_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_document(
    workspace_id: uuid.UUID,
    project_id: uuid.UUID,
    document_id: uuid.UUID,
    session: DbSession,
) -> Response:
    """Remove an ingested document and its associated proposals."""
    DocumentIngestionService(session).delete_document(
        project_id=project_id,
        document_id=document_id,
    )
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/proposals/{proposal_id}/approve")
def approve_proposal(
    workspace_id: uuid.UUID,
    project_id: uuid.UUID,
    proposal_id: uuid.UUID,
    user: CurrentUser,
    session: DbSession,
    payload: ApproveProposalRequest | None = None,
) -> dict[str, Any]:
    """Approve a document context proposal and apply changes to the central project context."""
    prop = DocumentIngestionService(session).approve_proposal(
        project_id=project_id,
        proposal_id=proposal_id,
        actor_id=user.id,
        selected_categories=payload.selected_categories if payload else None,
    )
    return {"proposal": _serialize_proposal(prop)}


@router.post("/proposals/{proposal_id}/reject")
def reject_proposal(
    workspace_id: uuid.UUID,
    project_id: uuid.UUID,
    proposal_id: uuid.UUID,
    user: CurrentUser,
    session: DbSession,
) -> dict[str, Any]:
    """Reject a document context proposal without modifying project context."""
    prop = DocumentIngestionService(session).reject_proposal(
        project_id=project_id,
        proposal_id=proposal_id,
        actor_id=user.id,
    )
    return {"proposal": _serialize_proposal(prop)}
