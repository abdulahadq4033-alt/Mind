"""AI Engineering Harness REST endpoints."""

from __future__ import annotations

import uuid
from typing import Any

from fastapi import APIRouter, Depends, Query, status
from pydantic import BaseModel, Field

from mind.api.deps import CurrentUser, DbSession, require_owned_workspace
from mind.harness.orchestrator import EngineeringHarnessService
from mind.harness.tool_registry import EngineeringToolRegistry

router = APIRouter(
    prefix="/api/v1/workspaces/{workspace_id}/projects/{project_id}/harness",
    tags=["engineering-harness"],
    dependencies=[Depends(require_owned_workspace)],
)


class StartHarnessRunRequest(BaseModel):
    """Payload to start an Engineering Harness run."""

    objective: str = Field(min_length=2, max_length=4000)
    workspace_section: str = Field(default="architecture", max_length=64)


def _serialize_run(run: Any) -> dict[str, Any]:
    return {
        "id": str(run.id),
        "project_id": str(run.project_id),
        "objective": run.objective,
        "workspace_section": run.workspace_section,
        "status": run.status,
        "context_refs": run.context_refs,
        "task_plan": run.task_plan,
        "tool_calls": run.tool_calls,
        "pending_approval": run.pending_approval,
        "files_changed": run.files_changed,
        "verification_results": run.verification_results,
        "summary": run.summary,
        "error_message": run.error_message,
        "created_at": run.created_at.isoformat() if run.created_at else None,
        "updated_at": run.updated_at.isoformat() if run.updated_at else None,
    }


@router.get("/tools")
def list_harness_tools(domain: str | None = Query(default=None)) -> dict[str, Any]:
    """List registered engineering tools and their permission tiers."""
    return {"items": EngineeringToolRegistry().list_tools(domain=domain)}


@router.post("/runs", status_code=status.HTTP_201_CREATED)
def start_harness_run(
    workspace_id: uuid.UUID,
    project_id: uuid.UUID,
    payload: StartHarnessRunRequest,
    session: DbSession,
) -> dict[str, Any]:
    """Start an Engineering Harness run for the active project and workspace section."""
    run = EngineeringHarnessService(session).start_run(
        workspace_id=workspace_id,
        project_id=project_id,
        objective=payload.objective,
        workspace_section=payload.workspace_section,
    )
    return _serialize_run(run)


@router.get("/runs")
def list_harness_runs(
    workspace_id: uuid.UUID,
    project_id: uuid.UUID,
    session: DbSession,
) -> dict[str, Any]:
    """List persisted Engineering Harness runs for a project."""
    runs = EngineeringHarnessService(session).list_runs(
        workspace_id=workspace_id, project_id=project_id
    )
    return {"items": [_serialize_run(r) for r in runs]}


@router.post("/runs/{run_id}/approve")
def approve_harness_run(
    workspace_id: uuid.UUID,
    project_id: uuid.UUID,
    run_id: uuid.UUID,
    current_user: CurrentUser,
    session: DbSession,
) -> dict[str, Any]:
    """Approve and execute a pending sensitive operation on a HarnessRun."""
    run = EngineeringHarnessService(session).approve_run(
        workspace_id=workspace_id,
        project_id=project_id,
        run_id=run_id,
        actor_id=current_user.id,
    )
    return _serialize_run(run)


@router.post("/runs/{run_id}/cancel")
def cancel_harness_run(
    workspace_id: uuid.UUID,
    project_id: uuid.UUID,
    run_id: uuid.UUID,
    session: DbSession,
) -> dict[str, Any]:
    """Cancel an active or waiting HarnessRun."""
    run = EngineeringHarnessService(session).cancel_run(
        workspace_id=workspace_id, project_id=project_id, run_id=run_id
    )
    return _serialize_run(run)
