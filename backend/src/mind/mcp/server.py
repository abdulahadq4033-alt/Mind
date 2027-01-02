"""Mind stdio MCP server exposing the 5 tools from MCP_TOOL_SPECIFICATIONS.md."""

from __future__ import annotations

import json
import logging
import os
import sys
import uuid
from typing import Any, Literal

from mcp.server.fastmcp import FastMCP
from mcp.types import CallToolResult, TextContent
from pydantic import BaseModel, ConfigDict, Field, ValidationError
from sqlalchemy.orm import Session, sessionmaker

from mind.config import get_settings
from mind.domain.errors import (
    ConflictError,
    ForbiddenError,
    InvalidStateError,
    MindError,
    NotFoundError,
    StaleRevisionError,
    ValidationFailedError,
)
from mind.domain.graph import EdgeType, NodeType, Provenance
from mind.domain.proposals import (
    ActorType,
    CreateEdgeOp,
    CreateNodeOp,
    DeleteEdgeOp,
    ProposalOperation,
    RetireNodeOp,
    UpdateNodeOp,
)
from mind.repositories.db import create_db_engine, create_session_factory
from mind.repositories.models import AuditEvent
from mind.repositories.nodes import NodeRepository
from mind.repositories.projects import ProjectRepository
from mind.services.actions import ActionService
from mind.services.context_registry import ContextRegistryService
from mind.services.graph import GraphReadService
from mind.services.infrastructure import InfrastructureService
from mind.intelligence.architecture_analysis import CodeArchitectureAnalyzer
from mind.intelligence.datasets import DatasetRegistryService
from mind.intelligence.indexing import RepositoryIndexer
from mind.intelligence.model_registry import ModelRegistryService
from mind.intelligence.predictive_ml import PredictiveMLService
from mind.intelligence.retrieval import SemanticRetrievalService
from mind.services.proposals import ProposalService
from mind.services.reports import ReportService

logging.basicConfig(stream=sys.stderr, level=logging.INFO)
logger = logging.getLogger("mind.mcp")


class _StrictModel(BaseModel):
    model_config = ConfigDict(extra="forbid")


class McpOperationInput(_StrictModel):
    """MCP Operation schema matching MCP_TOOL_SPECIFICATIONS.md."""

    op: Literal["add_node", "update_node", "retire_node", "add_edge", "remove_edge"]
    target_id: uuid.UUID | None = None
    payload: dict[str, Any] | None = None


class GetProjectContextInput(_StrictModel):
    project_id: uuid.UUID
    node_ids: list[uuid.UUID] | None = Field(default=None, max_length=20)
    depth: int = Field(default=1, ge=0, le=3)
    max_nodes: int = Field(default=50, ge=1, le=200)


class GetImplementationTaskInput(_StrictModel):
    project_id: uuid.UUID
    task_id: uuid.UUID | None = None


class ProposeArchitectureChangeInput(_StrictModel):
    project_id: uuid.UUID
    base_revision: int = Field(ge=0)
    rationale: str = Field(min_length=1, max_length=2000)
    operations: list[McpOperationInput] = Field(min_length=1, max_length=50)
    idempotency_key: str = Field(min_length=1, max_length=200)


class CheckArchitectureImpactInput(_StrictModel):
    project_id: uuid.UUID
    base_revision: int = Field(ge=0)
    node_ids: list[uuid.UUID] | None = None
    operations: list[McpOperationInput] | None = None


class ReportTestItemInput(_StrictModel):
    command: str = Field(min_length=1)
    result: Literal["passed", "failed", "not_run"]
    summary: str | None = None


class ReportImplementationResultInput(_StrictModel):
    project_id: uuid.UUID
    task_id: uuid.UUID
    idempotency_key: str = Field(min_length=1, max_length=200)
    outcome: Literal["completed", "partial", "blocked"]
    commit_sha: str | None = None
    files_changed: list[str] = Field(default_factory=list)
    tests: list[ReportTestItemInput] = Field(default_factory=list)
    deviations: str | None = None
    notes: str | None = None


class GetNodeContextInput(_StrictModel):
    project_id: uuid.UUID
    node_id: uuid.UUID


class SearchProjectContextInput(_StrictModel):
    project_id: uuid.UUID
    query: str = Field(min_length=1, max_length=500)
    node_id: uuid.UUID | None = None
    attachment_types: list[str] | None = Field(default=None, max_length=16)


class GetContextAttachmentInput(_StrictModel):
    project_id: uuid.UUID
    attachment_id: uuid.UUID


class ListNodeToolsInput(_StrictModel):
    project_id: uuid.UUID
    node_id: uuid.UUID


class CheckToolRequirementsInput(_StrictModel):
    project_id: uuid.UUID
    tool_id: str = Field(min_length=1, max_length=200)


class RequestContextUpdateInput(_StrictModel):
    project_id: uuid.UUID
    node_id: uuid.UUID
    title: str = Field(min_length=1, max_length=300)
    attachment_type: str = Field(min_length=1, max_length=64)
    proposed_content: str = Field(min_length=1, max_length=8000)
    reason: str = Field(min_length=1, max_length=2000)
    idempotency_key: str = Field(min_length=1, max_length=200)


def _ok(data: dict[str, Any], revision: int) -> CallToolResult:
    body = {"ok": True, "data": data, "revision": revision}
    return CallToolResult(
        content=[TextContent(type="text", text=json.dumps(body))],
        isError=False,
    )


def _err(code: str, message: str, details: dict[str, Any] | None = None) -> CallToolResult:
    body = {"ok": False, "error": {"code": code, "message": message, "details": details or {}}}
    return CallToolResult(
        content=[TextContent(type="text", text=json.dumps(body))],
        isError=True,
    )


def _map_mind_error(exc: MindError) -> CallToolResult:
    if isinstance(exc, ForbiddenError):
        return _err("FORBIDDEN_PROJECT", exc.message, exc.details)
    if isinstance(exc, NotFoundError):
        return _err("NOT_FOUND", exc.message, exc.details)
    if isinstance(exc, StaleRevisionError):
        return _err("STALE_REVISION", exc.message, exc.details)
    if isinstance(exc, ConflictError):
        code = "IDEMPOTENCY_CONFLICT" if "idempotency_key" in exc.details else "INVALID_OPERATION"
        return _err(code, exc.message, exc.details)
    if isinstance(exc, InvalidStateError):
        code = "TASK_BLOCKED" if exc.code == "TASK_BLOCKED" else "INVALID_STATE"
        return _err(code, exc.message, exc.details)
    if isinstance(exc, ValidationFailedError):
        code = "INVALID_OPERATION" if exc.code == "INVALID_OPERATION" else "VALIDATION_ERROR"
        return _err(code, exc.message, exc.details)
    return _err("INTERNAL_ERROR", exc.message, exc.details)


def _audit_mcp_call(
    session: Session,
    *,
    project_id: uuid.UUID,
    tool_name: str,
    details: dict[str, Any] | None = None,
) -> None:
    """Record an immutable audit event for MCP tool invocations."""
    try:
        session.add(
            AuditEvent(
                project_id=project_id,
                actor_id=None,
                action=f"mcp.{tool_name}",
                details=details or {},
            )
        )
        session.commit()
    except Exception:
        session.rollback()


def _resolve_allowed_project(
    session: Session,
    *,
    project_id: uuid.UUID,
    allowed_project_ids: set[str],
) -> uuid.UUID:
    if allowed_project_ids and str(project_id) not in allowed_project_ids:
        raise ForbiddenError(
            "Project is not in MCP server allow-list.",
            details={"project_id": str(project_id)},
        )
    project = ProjectRepository(session).get_by_id_unscoped(project_id)
    if project is None:
        raise NotFoundError("Project not found.", details={"project_id": str(project_id)})
    return project.workspace_id


def _translate_mcp_operations(
    session: Session,
    *,
    project_id: uuid.UUID,
    ops: list[McpOperationInput],
) -> list[ProposalOperation]:
    node_repo = NodeRepository(session)
    all_nodes = node_repo.list_all(project_id=project_id)
    key_by_id = {n.id: n.key for n in all_nodes}

    def require_key(nid: uuid.UUID | None) -> str:
        if nid is None:
            raise ValidationFailedError("target_id is required.", code="INVALID_OPERATION")
        key = key_by_id.get(nid)
        if key is None:
            raise ValidationFailedError(
                "Target node not found in project.",
                code="INVALID_OPERATION",
                details={"target_id": str(nid)},
            )
        return key

    translated: list[ProposalOperation] = []
    for item in ops:
        payload = item.payload or {}
        if item.op == "add_node":
            if item.payload is None:
                raise ValidationFailedError("add_node requires payload.", code="INVALID_OPERATION")
            try:
                translated.append(
                    CreateNodeOp(
                        op="create_node",
                        key=str(payload["key"]),
                        type=NodeType(payload["type"]),
                        title=str(payload["title"]),
                        data=dict(payload.get("data", {})),
                        status=payload.get("status"),
                        provenance=Provenance(payload.get("provenance", "human")),
                    )
                )
            except (KeyError, ValueError, TypeError) as exc:
                raise ValidationFailedError(
                    f"Invalid add_node payload: {exc}", code="INVALID_OPERATION"
                ) from exc
        elif item.op == "update_node":
            if item.payload is None:
                raise ValidationFailedError(
                    "update_node requires payload.", code="INVALID_OPERATION"
                )
            key = require_key(item.target_id)
            translated.append(
                UpdateNodeOp(
                    op="update_node",
                    key=key,
                    title=payload.get("title"),
                    data=payload.get("data"),
                    status=payload.get("status"),
                    provenance=(
                        Provenance(payload["provenance"])
                        if payload.get("provenance") is not None
                        else None
                    ),
                )
            )
        elif item.op == "retire_node":
            key = require_key(item.target_id)
            translated.append(RetireNodeOp(op="retire_node", key=key))
        elif item.op == "add_edge":
            if item.payload is None:
                raise ValidationFailedError("add_edge requires payload.", code="INVALID_OPERATION")
            try:
                src_key = payload.get("source_key") or require_key(
                    uuid.UUID(str(payload["source_id"]))
                )
                tgt_key = payload.get("target_key") or require_key(
                    uuid.UUID(str(payload["target_id"]))
                )
                translated.append(
                    CreateEdgeOp(
                        op="create_edge",
                        source_key=str(src_key),
                        target_key=str(tgt_key),
                        type=EdgeType(payload["type"]),
                        provenance=Provenance(payload.get("provenance", "human")),
                    )
                )
            except (KeyError, ValueError, TypeError) as exc:
                raise ValidationFailedError(
                    f"Invalid add_edge payload: {exc}", code="INVALID_OPERATION"
                ) from exc
        elif item.op == "remove_edge":
            if item.payload is None:
                raise ValidationFailedError(
                    "remove_edge requires payload.", code="INVALID_OPERATION"
                )
            try:
                src_key = payload.get("source_key") or require_key(
                    uuid.UUID(str(payload["source_id"]))
                )
                tgt_key = payload.get("target_key") or require_key(
                    uuid.UUID(str(payload["target_id"]))
                )
                translated.append(
                    DeleteEdgeOp(
                        op="delete_edge",
                        source_key=str(src_key),
                        target_key=str(tgt_key),
                        type=EdgeType(payload["type"]),
                    )
                )
            except (KeyError, ValueError, TypeError) as exc:
                raise ValidationFailedError(
                    f"Invalid remove_edge payload: {exc}", code="INVALID_OPERATION"
                ) from exc
    return translated


def create_mcp_server(
    *,
    session_factory: sessionmaker[Session] | None = None,
    allowed_project_ids: set[str] | None = None,
) -> FastMCP:
    """Create and configure Mind's stdio FastMCP server."""
    settings = get_settings()
    factory = session_factory or create_session_factory(create_db_engine(settings.database_url))
    allow_list = (
        allowed_project_ids
        if allowed_project_ids is not None
        else settings.allowed_project_id_set()
    )

    mcp = FastMCP("mind")

    @mcp.tool()
    def get_project_context(
        project_id: str,
        node_ids: list[str] | None = None,
        depth: int = 1,
        max_nodes: int = 50,
    ) -> CallToolResult:
        """Get bounded approved project context (never pending proposals)."""
        try:
            req = GetProjectContextInput.model_validate(
                {
                    "project_id": project_id,
                    "node_ids": node_ids,
                    "depth": depth,
                    "max_nodes": max_nodes,
                }
            )
            with factory() as session:
                ws_id = _resolve_allowed_project(
                    session, project_id=req.project_id, allowed_project_ids=allow_list
                )
                data = GraphReadService(session).get_project_context(
                    workspace_id=ws_id,
                    project_id=req.project_id,
                    node_ids=req.node_ids,
                    depth=req.depth,
                    max_nodes=req.max_nodes,
                )
                from mind.services.documentation import DocumentIngestionService

                docs, props = DocumentIngestionService(session).list_documents_and_proposals(
                    project_id=req.project_id
                )
                approved_doc_ids = {
                    p.document_id for p in props if p.status in {"approved", "partially_approved"}
                }
                data["approved_documents"] = [
                    {
                        "id": str(d.id),
                        "filename": d.filename,
                        "version": d.version,
                        "last_processed_at": d.last_processed_at.isoformat()
                        if d.last_processed_at
                        else None,
                    }
                    for d in docs
                    if d.id in approved_doc_ids and d.ingestion_status == "processed"
                ]
                rev = int(data.pop("revision"))
                return _ok(data, rev)
        except ValidationError as exc:
            return _err("VALIDATION_ERROR", "Invalid input.", {"errors": exc.errors()})
        except MindError as exc:
            return _map_mind_error(exc)

    @mcp.tool()
    def get_implementation_task(
        project_id: str,
        task_id: str | None = None,
    ) -> CallToolResult:
        """Get one approved task with dependencies and acceptance criteria."""
        try:
            req = GetImplementationTaskInput.model_validate(
                {"project_id": project_id, "task_id": task_id}
            )
            with factory() as session:
                ws_id = _resolve_allowed_project(
                    session, project_id=req.project_id, allowed_project_ids=allow_list
                )
                data = GraphReadService(session).get_implementation_task(
                    workspace_id=ws_id,
                    project_id=req.project_id,
                    task_id=req.task_id,
                )
                rev = int(data.pop("revision"))
                return _ok(data, rev)
        except ValidationError as exc:
            return _err("VALIDATION_ERROR", "Invalid input.", {"errors": exc.errors()})
        except MindError as exc:
            return _map_mind_error(exc)

    @mcp.tool()
    def propose_architecture_change(
        project_id: str,
        base_revision: int,
        rationale: str,
        operations: list[dict[str, Any]],
        idempotency_key: str,
    ) -> CallToolResult:
        """Submit a graph change proposal for human approval (never approves)."""
        try:
            req = ProposeArchitectureChangeInput.model_validate(
                {
                    "project_id": project_id,
                    "base_revision": base_revision,
                    "rationale": rationale,
                    "operations": operations,
                    "idempotency_key": idempotency_key,
                }
            )
            with factory() as session:
                ws_id = _resolve_allowed_project(
                    session, project_id=req.project_id, allowed_project_ids=allow_list
                )
                domain_ops = _translate_mcp_operations(
                    session, project_id=req.project_id, ops=req.operations
                )
                svc = ProposalService(session)
                impact, _, id_by_key = svc.check_architecture_impact(
                    workspace_id=ws_id,
                    project_id=req.project_id,
                    base_revision=req.base_revision,
                    operations=domain_ops,
                )
                proposal, _created = svc.create_proposal(
                    workspace_id=ws_id,
                    project_id=req.project_id,
                    base_revision=req.base_revision,
                    operations=domain_ops,
                    rationale=req.rationale,
                    actor=ActorType.AGENT,
                    idempotency_key=req.idempotency_key,
                )
                return _ok(
                    {
                        "proposal_id": str(proposal.id),
                        "status": proposal.status,
                        "impact": [
                            {
                                "node_id": str(id_by_key[item.node_key]),
                                "node_key": item.node_key,
                                "distance": item.distance,
                                "path": item.path,
                            }
                            for item in impact.items
                            if item.node_key in id_by_key
                        ],
                    },
                    req.base_revision,
                )
        except ValidationError as exc:
            return _err("VALIDATION_ERROR", "Invalid input.", {"errors": exc.errors()})
        except MindError as exc:
            return _map_mind_error(exc)

    @mcp.tool()
    def check_architecture_impact(
        project_id: str,
        base_revision: int,
        node_ids: list[str] | None = None,
        operations: list[dict[str, Any]] | None = None,
    ) -> CallToolResult:
        """Preview what nodes a change affects (read-only)."""
        try:
            req = CheckArchitectureImpactInput.model_validate(
                {
                    "project_id": project_id,
                    "base_revision": base_revision,
                    "node_ids": node_ids,
                    "operations": operations,
                }
            )
            with factory() as session:
                ws_id = _resolve_allowed_project(
                    session, project_id=req.project_id, allowed_project_ids=allow_list
                )
                domain_ops = (
                    _translate_mcp_operations(
                        session, project_id=req.project_id, ops=req.operations
                    )
                    if req.operations is not None
                    else None
                )
                impact, rev, id_by_key = ProposalService(session).check_architecture_impact(
                    workspace_id=ws_id,
                    project_id=req.project_id,
                    base_revision=req.base_revision,
                    node_ids=req.node_ids,
                    operations=domain_ops,
                )
                return _ok(
                    {
                        "affected": [
                            {
                                "node_id": str(id_by_key[item.node_key]),
                                "node_key": item.node_key,
                                "distance": item.distance,
                                "path": item.path,
                            }
                            for item in impact.items
                            if item.node_key in id_by_key
                        ],
                        "truncated": impact.truncated,
                    },
                    rev,
                )
        except ValidationError as exc:
            return _err("VALIDATION_ERROR", "Invalid input.", {"errors": exc.errors()})
        except MindError as exc:
            return _map_mind_error(exc)

    @mcp.tool()
    def report_implementation_result(
        project_id: str,
        task_id: str,
        idempotency_key: str,
        outcome: Literal["completed", "partial", "blocked"],
        commit_sha: str | None = None,
        files_changed: list[str] | None = None,
        tests: list[dict[str, Any]] | None = None,
        deviations: str | None = None,
        notes: str | None = None,
    ) -> CallToolResult:
        """Record an agent implementation report (moves task to review/blocked, never done)."""
        try:
            req = ReportImplementationResultInput.model_validate(
                {
                    "project_id": project_id,
                    "task_id": task_id,
                    "idempotency_key": idempotency_key,
                    "outcome": outcome,
                    "commit_sha": commit_sha,
                    "files_changed": files_changed or [],
                    "tests": tests or [],
                    "deviations": deviations,
                    "notes": notes,
                }
            )
            with factory() as session:
                ws_id = _resolve_allowed_project(
                    session, project_id=req.project_id, allowed_project_ids=allow_list
                )
                project = ProjectRepository(session).get_by_id_unscoped(req.project_id)
                assert project is not None
                report, task_status, _created = ReportService(session).submit_report(
                    workspace_id=ws_id,
                    project_id=req.project_id,
                    task_id=req.task_id,
                    idempotency_key=req.idempotency_key,
                    outcome=req.outcome,
                    commit_sha=req.commit_sha,
                    files_changed=req.files_changed,
                    tests=[t.model_dump() for t in req.tests],
                    deviations=req.deviations,
                    notes=req.notes,
                )
                return _ok(
                    {"report_id": str(report.id), "task_status": task_status},
                    project.current_revision,
                )
        except ValidationError as exc:
            return _err("VALIDATION_ERROR", "Invalid input.", {"errors": exc.errors()})
        except MindError as exc:
            return _map_mind_error(exc)

    @mcp.tool()
    def propose_workspace_action(
        project_id: str,
        operation: str,
        target_id: str,
        target_name: str,
        target_kind: str,
        summary: str,
        patch: dict[str, Any],
    ) -> CallToolResult:
        """Propose a validated workspace modification (never self-approved)."""
        try:
            pid = uuid.UUID(project_id)
            with factory() as session:
                ws_id = _resolve_allowed_project(
                    session, project_id=pid, allowed_project_ids=allow_list
                )
                project = ProjectRepository(session).get_by_id_unscoped(pid)
                assert project is not None
                created = ActionService(session).create_action_proposal(
                    workspace_id=ws_id,
                    project_id=project.id,
                    actor_id=None,
                    proposal_data={
                        "operation": operation,
                        "target_id": target_id,
                        "target_name": target_name,
                        "target_kind": target_kind,
                        "summary": summary,
                        "patch": patch,
                    },
                )
                return _ok(created, project.current_revision)
        except ValueError:
            return _err("VALIDATION_ERROR", "Invalid project_id UUID.")
        except MindError as exc:
            return _map_mind_error(exc)

    @mcp.tool()
    def get_node_context(project_id: str, node_id: str) -> CallToolResult:
        """Retrieve lazy node-scoped context, dependencies, attachment refs, tasks, and tools."""
        try:
            req = GetNodeContextInput.model_validate({"project_id": project_id, "node_id": node_id})
            with factory() as session:
                ws_id = _resolve_allowed_project(
                    session, project_id=req.project_id, allowed_project_ids=allow_list
                )
                data = ContextRegistryService(session).get_node_context(
                    workspace_id=ws_id,
                    project_id=req.project_id,
                    node_id=req.node_id,
                    for_agent=True,
                )
                rev = int(data.pop("revision"))
                _audit_mcp_call(
                    session,
                    project_id=req.project_id,
                    tool_name="get_node_context",
                    details={"node_id": str(req.node_id)},
                )
                return _ok(data, rev)
        except ValidationError as exc:
            return _err("VALIDATION_ERROR", "Invalid input.", {"errors": exc.errors()})
        except MindError as exc:
            return _map_mind_error(exc)

    @mcp.tool()
    def search_project_context(
        project_id: str,
        query: str,
        node_id: str | None = None,
        attachment_types: list[str] | None = None,
    ) -> CallToolResult:
        """Search authorized project context attachments by keyword and type."""
        try:
            req = SearchProjectContextInput.model_validate(
                {
                    "project_id": project_id,
                    "query": query,
                    "node_id": node_id,
                    "attachment_types": attachment_types,
                }
            )
            with factory() as session:
                ws_id = _resolve_allowed_project(
                    session, project_id=req.project_id, allowed_project_ids=allow_list
                )
                data = ContextRegistryService(session).search_project_context(
                    workspace_id=ws_id,
                    project_id=req.project_id,
                    query=req.query,
                    node_id=req.node_id,
                    attachment_types=req.attachment_types,
                    for_agent=True,
                )
                code_hits = SemanticRetrievalService(session).search(
                    workspace_id=ws_id,
                    project_id=req.project_id,
                    query=req.query,
                    top_k=5,
                    use_reranker=False,
                )
                data["code_results"] = code_hits.get("results", [])
                rev = int(data.pop("revision"))
                return _ok(data, rev)
        except ValidationError as exc:
            return _err("VALIDATION_ERROR", "Invalid input.", {"errors": exc.errors()})
        except MindError as exc:
            return _map_mind_error(exc)

    @mcp.tool()
    def get_context_attachment(project_id: str, attachment_id: str) -> CallToolResult:
        """Retrieve authorized attachment content, provenance, and version info."""
        try:
            req = GetContextAttachmentInput.model_validate(
                {"project_id": project_id, "attachment_id": attachment_id}
            )
            with factory() as session:
                ws_id = _resolve_allowed_project(
                    session, project_id=req.project_id, allowed_project_ids=allow_list
                )
                project = ProjectRepository(session).get_by_id_unscoped(req.project_id)
                assert project is not None
                data = ContextRegistryService(session).get_context_attachment(
                    workspace_id=ws_id,
                    project_id=req.project_id,
                    attachment_id=req.attachment_id,
                    for_agent=True,
                )
                return _ok({"attachment": data}, project.current_revision)
        except ValidationError as exc:
            return _err("VALIDATION_ERROR", "Invalid input.", {"errors": exc.errors()})
        except MindError as exc:
            return _map_mind_error(exc)

    @mcp.tool()
    def list_node_tools(project_id: str, node_id: str) -> CallToolResult:
        """List MCP tools associated with a node along with schemas and permissions."""
        try:
            req = ListNodeToolsInput.model_validate({"project_id": project_id, "node_id": node_id})
            with factory() as session:
                ws_id = _resolve_allowed_project(
                    session, project_id=req.project_id, allowed_project_ids=allow_list
                )
                data = ContextRegistryService(session).list_node_tools(
                    workspace_id=ws_id,
                    project_id=req.project_id,
                    node_id=req.node_id,
                )
                rev = int(data.pop("revision"))
                return _ok(data, rev)
        except ValidationError as exc:
            return _err("VALIDATION_ERROR", "Invalid input.", {"errors": exc.errors()})
        except MindError as exc:
            return _map_mind_error(exc)

    @mcp.tool()
    def check_tool_requirements(project_id: str, tool_id: str) -> CallToolResult:
        """Check availability, required permissions, and prerequisites for an MCP tool."""
        try:
            req = CheckToolRequirementsInput.model_validate(
                {"project_id": project_id, "tool_id": tool_id}
            )
            with factory() as session:
                ws_id = _resolve_allowed_project(
                    session, project_id=req.project_id, allowed_project_ids=allow_list
                )
                data = ContextRegistryService(session).check_tool_requirements(
                    workspace_id=ws_id,
                    project_id=req.project_id,
                    tool_id=req.tool_id,
                )
                rev = int(data.pop("revision"))
                return _ok(data, rev)
        except ValidationError as exc:
            return _err("VALIDATION_ERROR", "Invalid input.", {"errors": exc.errors()})
        except MindError as exc:
            return _map_mind_error(exc)

    @mcp.tool()
    def request_context_update(
        project_id: str,
        node_id: str,
        title: str,
        attachment_type: str,
        proposed_content: str,
        reason: str,
        idempotency_key: str,
    ) -> CallToolResult:
        """Request new or updated context on a node (creates a pending proposal, never auto-approves)."""
        try:
            req = RequestContextUpdateInput.model_validate(
                {
                    "project_id": project_id,
                    "node_id": node_id,
                    "title": title,
                    "attachment_type": attachment_type,
                    "proposed_content": proposed_content,
                    "reason": reason,
                    "idempotency_key": idempotency_key,
                }
            )
            with factory() as session:
                ws_id = _resolve_allowed_project(
                    session, project_id=req.project_id, allowed_project_ids=allow_list
                )
                data = ContextRegistryService(session).request_context_update(
                    workspace_id=ws_id,
                    project_id=req.project_id,
                    node_id=req.node_id,
                    title=req.title,
                    attachment_type=req.attachment_type,
                    proposed_content=req.proposed_content,
                    reason=req.reason,
                    idempotency_key=req.idempotency_key,
                )
                rev = int(data.pop("revision"))
                return _ok(data, rev)
        except ValidationError as exc:
            return _err("VALIDATION_ERROR", "Invalid input.", {"errors": exc.errors()})
        except MindError as exc:
            return _map_mind_error(exc)

    @mcp.tool()
    def get_intelligence_summary(project_id: str) -> CallToolResult:
        """Retrieve Project Intelligence Engine status, architecture findings, and ML availability."""
        try:
            pid = uuid.UUID(project_id)
            with factory() as session:
                ws_id = _resolve_allowed_project(
                    session, project_id=pid, allowed_project_ids=allow_list
                )
                project = ProjectRepository(session).get_by_id_unscoped(pid)
                assert project is not None
                idx = RepositoryIndexer(session).get_status(workspace_id=ws_id, project_id=pid)
                arch = CodeArchitectureAnalyzer(session).analyze(workspace_id=ws_id, project_id=pid)
                risk = PredictiveMLService(session).get_risk_assessment(
                    workspace_id=ws_id, project_id=pid
                )
                datasets = DatasetRegistryService(session).ensure_catalog_seeded()
                models = ModelRegistryService(session).list_models()
                return _ok(
                    {
                        "indexing": idx,
                        "architecture_findings": arch["findings"],
                        "cycles": arch["cycles"],
                        "risk_prediction": {
                            "available": risk["available"],
                            "status": risk["status"],
                        },
                        "registered_datasets_count": len(datasets),
                        "registered_models": [
                            {"name": m.name, "version": m.version, "metrics": m.metrics}
                            for m in models[:5]
                        ],
                    },
                    project.current_revision,
                )
        except ValueError:
            return _err("VALIDATION_ERROR", "Invalid project_id UUID.")
        except MindError as exc:
            return _map_mind_error(exc)

    @mcp.tool()
    def get_infrastructure_blueprint(project_id: str) -> CallToolResult:
        """Retrieve the project's persisted infrastructure blueprint and topology analysis."""
        try:
            pid = uuid.UUID(project_id)
            with factory() as session:
                ws_id = _resolve_allowed_project(
                    session, project_id=pid, allowed_project_ids=allow_list
                )
                project = ProjectRepository(session).get_by_id_unscoped(pid)
                assert project is not None
                bp = InfrastructureService(session).get_blueprint(
                    workspace_id=ws_id, project_id=pid
                )
                return _ok(bp, project.current_revision)
        except ValueError:
            return _err("VALIDATION_ERROR", "Invalid project_id UUID.")
        except MindError as exc:
            return _map_mind_error(exc)

    @mcp.tool()
    def list_infrastructure_components(project_id: str) -> CallToolResult:
        """List infrastructure components for a project."""
        try:
            pid = uuid.UUID(project_id)
            with factory() as session:
                ws_id = _resolve_allowed_project(
                    session, project_id=pid, allowed_project_ids=allow_list
                )
                project = ProjectRepository(session).get_by_id_unscoped(pid)
                assert project is not None
                bp = InfrastructureService(session).get_blueprint(
                    workspace_id=ws_id, project_id=pid
                )
                return _ok({"components": bp["resources"]}, project.current_revision)
        except ValueError:
            return _err("VALIDATION_ERROR", "Invalid project_id UUID.")
        except MindError as exc:
            return _map_mind_error(exc)

    @mcp.tool()
    def get_infrastructure_dependencies(
        project_id: str, component_id: str | None = None
    ) -> CallToolResult:
        """Retrieve infrastructure connections and single-point-of-failure analysis."""
        try:
            pid = uuid.UUID(project_id)
            with factory() as session:
                ws_id = _resolve_allowed_project(
                    session, project_id=pid, allowed_project_ids=allow_list
                )
                project = ProjectRepository(session).get_by_id_unscoped(pid)
                assert project is not None
                bp = InfrastructureService(session).get_blueprint(
                    workspace_id=ws_id, project_id=pid
                )
                conns = bp["connections"]
                if component_id:
                    conns = [
                        c
                        for c in conns
                        if c.get("source") == component_id or c.get("target") == component_id
                    ]
                return _ok(
                    {"connections": conns, "analysis": bp["analysis"]},
                    project.current_revision,
                )
        except ValueError:
            return _err("VALIDATION_ERROR", "Invalid project_id UUID.")
        except MindError as exc:
            return _map_mind_error(exc)

    @mcp.tool()
    def generate_infrastructure_config(
        project_id: str, target: str = "docker-compose"
    ) -> CallToolResult:
        """Generate validated IaC configuration (docker-compose, nginx, env) with secret placeholders."""
        try:
            pid = uuid.UUID(project_id)
            with factory() as session:
                ws_id = _resolve_allowed_project(
                    session, project_id=pid, allowed_project_ids=allow_list
                )
                project = ProjectRepository(session).get_by_id_unscoped(pid)
                assert project is not None
                iac = InfrastructureService(session).generate_iac(
                    workspace_id=ws_id, project_id=pid, target=target
                )
                return _ok(iac, project.current_revision)
        except ValueError:
            return _err("VALIDATION_ERROR", "Invalid project_id UUID.")
        except MindError as exc:
            return _map_mind_error(exc)

    @mcp.resource("mind://projects/{project_id}/overview")
    def resource_project_overview(project_id: str) -> str:
        """Read-only project overview resource."""
        pid = uuid.UUID(project_id)
        with factory() as session:
            _resolve_allowed_project(session, project_id=pid, allowed_project_ids=allow_list)
            project = ProjectRepository(session).get_by_id_unscoped(pid)
            assert project is not None
            return json.dumps(
                {
                    "id": str(project.id),
                    "name": project.name,
                    "description": project.description,
                    "category": project.category,
                    "status": project.status,
                    "current_revision": project.current_revision,
                }
            )

    @mcp.resource("mind://projects/{project_id}/architecture")
    def resource_project_architecture(project_id: str) -> str:
        """Read-only approved project architecture graph resource."""
        pid = uuid.UUID(project_id)
        with factory() as session:
            ws_id = _resolve_allowed_project(
                session, project_id=pid, allowed_project_ids=allow_list
            )
            data = GraphReadService(session).get_project_context(
                workspace_id=ws_id, project_id=pid, depth=1, max_nodes=100
            )
            return json.dumps(data)

    @mcp.resource("mind://projects/{project_id}/nodes/{node_id}")
    def resource_node(project_id: str, node_id: str) -> str:
        """Read-only node context resource."""
        pid = uuid.UUID(project_id)
        nid = uuid.UUID(node_id)
        with factory() as session:
            ws_id = _resolve_allowed_project(
                session, project_id=pid, allowed_project_ids=allow_list
            )
            data = ContextRegistryService(session).get_node_context(
                workspace_id=ws_id, project_id=pid, node_id=nid, for_agent=True
            )
            return json.dumps(data)

    @mcp.resource("mind://projects/{project_id}/tasks/{task_id}")
    def resource_task(project_id: str, task_id: str) -> str:
        """Read-only implementation task resource."""
        pid = uuid.UUID(project_id)
        tid = uuid.UUID(task_id)
        with factory() as session:
            ws_id = _resolve_allowed_project(
                session, project_id=pid, allowed_project_ids=allow_list
            )
            data = GraphReadService(session).get_implementation_task(
                workspace_id=ws_id, project_id=pid, task_id=tid
            )
            return json.dumps(data)

    @mcp.resource("mind://projects/{project_id}/decisions")
    def resource_decisions(project_id: str) -> str:
        """Read-only approved architectural decisions for a project."""
        pid = uuid.UUID(project_id)
        with factory() as session:
            ws_id = _resolve_allowed_project(
                session, project_id=pid, allowed_project_ids=allow_list
            )
            nodes, _ = GraphReadService(session).list_nodes(
                workspace_id=ws_id, project_id=pid, node_type="decision", limit=100
            )
            return json.dumps(
                [{"id": str(n.id), "key": n.key, "title": n.title, "data": n.data} for n in nodes]
            )

    @mcp.resource("mind://projects/{project_id}/conventions")
    def resource_conventions(project_id: str) -> str:
        """Read-only project conventions and planning metadata."""
        pid = uuid.UUID(project_id)
        with factory() as session:
            _resolve_allowed_project(session, project_id=pid, allowed_project_ids=allow_list)
            project = ProjectRepository(session).get_by_id_unscoped(pid)
            assert project is not None
            state = dict(project.workspace_state or {})
            return json.dumps(
                {
                    "project_id": str(project.id),
                    "planning": state.get("planning", {}),
                    "conventions": state.get("conventions", []),
                }
            )

    @mcp.prompt()
    def implement_next_task(project_id: str) -> str:
        """Prompt workflow to retrieve and implement the next task from Mind."""
        return (
            f"1. Call get_project_context(project_id='{project_id}') for overview.\n"
            f"2. Call get_implementation_task(project_id='{project_id}') to pick the next task.\n"
            "3. For each related node, call get_node_context and list_node_tools.\n"
            "4. Fetch only required attachments via get_context_attachment.\n"
            "5. Implement, run tests, and call report_implementation_result."
        )

    @mcp.prompt()
    def inspect_node_before_implementation(project_id: str, node_id: str) -> str:
        """Prompt workflow to inspect a node's specs, dependencies, and tools before coding."""
        return (
            f"Call get_node_context(project_id='{project_id}', node_id='{node_id}') and "
            f"list_node_tools(project_id='{project_id}', node_id='{node_id}'). "
            "Retrieve relevant attachments with get_context_attachment before writing code."
        )

    @mcp.prompt()
    def review_architecture_change(project_id: str) -> str:
        """Prompt workflow to analyze impact before proposing an architecture change."""
        return (
            f"Run check_architecture_impact(project_id='{project_id}', ...) first, then "
            "submit a proposal with propose_architecture_change. Never assume auto-approval."
        )

    @mcp.prompt()
    def validate_implementation(project_id: str, task_id: str) -> str:
        """Prompt workflow to validate an implementation against task acceptance criteria."""
        return (
            f"Fetch task via get_implementation_task(project_id='{project_id}', task_id='{task_id}'). "
            "Verify all acceptance criteria and validation_criteria attachments pass."
        )

    @mcp.prompt()
    def report_implementation_results_prompt(project_id: str, task_id: str) -> str:
        """Prompt workflow to report implementation results and test evidence to Mind."""
        return (
            f"Call report_implementation_result(project_id='{project_id}', task_id='{task_id}', ...) "
            "with exact modified files and executed test commands/results."
        )

    return mcp


def main() -> None:
    """Run Mind MCP server over stdio (default) or streamable-http."""
    transport: Literal["stdio", "streamable-http"] = "stdio"
    if "--transport" in sys.argv:
        idx = sys.argv.index("--transport")
        if idx + 1 < len(sys.argv) and sys.argv[idx + 1] == "streamable-http":
            transport = "streamable-http"
    elif os.environ.get("MIND_MCP_TRANSPORT", "").strip().lower() == "streamable-http":
        transport = "streamable-http"

    logger.info("Starting Mind MCP server (%s)", transport)
    server = create_mcp_server()
    server.run(transport=transport)


if __name__ == "__main__":
    main()
