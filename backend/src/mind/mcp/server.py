"""Mind stdio MCP server exposing the 5 tools from MCP_TOOL_SPECIFICATIONS.md."""

from __future__ import annotations

import hmac
import json
import logging
import os
import sys
import uuid
from typing import Any, Literal

from mcp.server.auth.provider import AccessToken, TokenVerifier
from mcp.server.auth.settings import AuthSettings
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
from mind.intelligence.architecture_analysis import CodeArchitectureAnalyzer
from mind.intelligence.datasets import DatasetRegistryService
from mind.intelligence.indexing import RepositoryIndexer
from mind.intelligence.model_registry import ModelRegistryService
from mind.intelligence.predictive_ml import PredictiveMLService
from mind.repositories.db import create_db_engine, create_session_factory
from mind.repositories.models import AuditEvent
from mind.repositories.nodes import NodeRepository
from mind.repositories.projects import ProjectRepository
from mind.services.actions import ActionService
from mind.services.context_registry import ContextRegistryService
from mind.services.context_retrieval import ContextRetrievalService
from mind.services.design_proposals import DesignProposalService
from mind.services.designs import DesignService
from mind.services.graph import GraphReadService
from mind.services.infrastructure import InfrastructureService
from mind.services.opensource import OpenSourceService
from mind.services.project_plan_service import ProjectPlanService
from mind.services.proposals import ProposalService
from mind.services.reports import ReportService
from mind.services.visual_validation import VisualValidationService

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


class GetProjectPlanInput(_StrictModel):
    project_id: uuid.UUID


class GetNodeContextInput(_StrictModel):
    project_id: uuid.UUID
    node_id: uuid.UUID


class SearchProjectContextInput(_StrictModel):
    project_id: uuid.UUID
    query: str = Field(min_length=1, max_length=500)
    node_id: uuid.UUID | None = None
    attachment_types: list[str] | None = Field(default=None, max_length=16)


class RetrieveProjectContextInput(_StrictModel):
    project_id: uuid.UUID
    query: str = Field(min_length=1, max_length=500)
    node_types: list[str] | None = Field(default=None, max_length=12)
    top_k: int = Field(default=8, ge=1, le=20)
    max_nodes: int = Field(default=20, ge=1, le=50)
    max_edges: int = Field(default=40, ge=0, le=100)
    expand_depth: int = Field(default=1, ge=0, le=2)
    include_code: bool = True
    include_attachments: bool = True
    expected_revision: int | None = Field(default=None, ge=0)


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


class ListGithubIntegrationsInput(_StrictModel):
    project_id: uuid.UUID


class GetGithubIntegrationInput(_StrictModel):
    project_id: uuid.UUID
    integration_id: str | None = Field(default=None, max_length=200)
    source_ref: str | None = Field(default=None, max_length=200)


class GetDesignContextInput(_StrictModel):
    project_id: uuid.UUID


class ListDesignsInput(_StrictModel):
    project_id: uuid.UUID


class GetPageSpecInput(_StrictModel):
    project_id: uuid.UUID
    design_id: uuid.UUID | None = None
    page_id: str | None = Field(default=None, max_length=120)


class GetComponentSpecInput(_StrictModel):
    project_id: uuid.UUID
    design_id: uuid.UUID | None = None
    component_id: str | None = Field(default=None, max_length=120)


class GetDesignTokensInput(_StrictModel):
    project_id: uuid.UUID
    design_id: uuid.UUID | None = None


class ListDesignAssetsInput(_StrictModel):
    project_id: uuid.UUID
    design_id: uuid.UUID | None = None


class GetDesignIntegrationInput(_StrictModel):
    project_id: uuid.UUID
    design_id: uuid.UUID | None = None


class ReportDesignImplementationInput(_StrictModel):
    project_id: uuid.UUID
    design_id: uuid.UUID
    outcome: Literal["completed", "partial", "blocked"] = "completed"
    files_changed: list[str] = Field(default_factory=list, max_length=100)
    pages_implemented: list[str] = Field(default_factory=list, max_length=50)
    components_implemented: list[str] = Field(default_factory=list, max_length=100)
    observed_tokens: dict[str, str] = Field(default_factory=dict)
    deviations: list[str] = Field(default_factory=list, max_length=50)
    tests: list[ReportTestItemInput] = Field(default_factory=list, max_length=30)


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


def _apply_retrieval_contract(data: dict[str, Any], retrieval: dict[str, Any]) -> None:
    """Add the shared provenance/relevance/uncertainty contract to a context payload."""
    data.setdefault("project_id", retrieval["project_id"])
    data.setdefault("graph_revision", retrieval["graph_revision"])
    data.setdefault("node_ids", retrieval["node_ids"])
    data.setdefault("edge_ids", retrieval["edge_ids"])
    data.setdefault("citations", retrieval["citations"])
    data.setdefault("uncertainty", retrieval["uncertainty"])
    data.setdefault(
        "relevance",
        {
            "nodes": [{"id": n["id"], **n["relevance"]} for n in retrieval["nodes"]],
            "edges": [{"id": e["id"], **e["relevance"]} for e in retrieval["edges"]],
            "attachments": [
                {"id": a["id"], **a["relevance"]} for a in retrieval["attachments"]
            ],
            "code_chunks": [
                {"id": c["chunk_id"], **c["relevance"]} for c in retrieval["code_chunks"]
            ],
        },
    )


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


class _BearerTokenVerifier(TokenVerifier):
    """Constant-time static bearer token verifier for remote streamable-http MCP."""

    def __init__(self, expected_token: str) -> None:
        self._expected_token = expected_token

    async def verify_token(self, token: str) -> AccessToken | None:
        if hmac.compare_digest(token.strip(), self._expected_token):
            return AccessToken(
                token=token,
                client_id="mind-remote-mcp-client",
                scopes=["mcp"],
            )
        return None


def _mcp_network_config() -> tuple[str, int, str | None]:
    host = os.environ.get("MIND_MCP_HOST", "127.0.0.1").strip() or "127.0.0.1"
    raw_port = os.environ.get("MIND_MCP_PORT", "8001").strip() or "8001"
    try:
        port = int(raw_port)
    except ValueError as exc:
        raise ValueError(f"Invalid MIND_MCP_PORT '{raw_port}': must be an integer.") from exc
    token = os.environ.get("MIND_MCP_AUTH_TOKEN", "").strip() or None
    return host, port, token


def create_mcp_server(
    *,
    session_factory: sessionmaker[Session] | None = None,
    allowed_project_ids: set[str] | None = None,
    host: str | None = None,
    port: int | None = None,
    auth_token: str | None = None,
) -> FastMCP:
    """Create and configure Mind's FastMCP server (stdio or streamable-http)."""
    settings = get_settings()
    factory = session_factory or create_session_factory(create_db_engine(settings.database_url))
    allow_list = (
        allowed_project_ids
        if allowed_project_ids is not None
        else settings.allowed_project_id_set()
    )

    cfg_host, cfg_port, cfg_token = _mcp_network_config()
    bind_host = host or cfg_host
    bind_port = port or cfg_port
    bearer_token = auth_token if auth_token is not None else cfg_token

    mcp_kwargs: dict[str, Any] = {"host": bind_host, "port": bind_port}
    if bearer_token is not None:
        resource_url = f"http://{bind_host}:{bind_port}"
        mcp_kwargs["token_verifier"] = _BearerTokenVerifier(bearer_token)
        mcp_kwargs["auth"] = AuthSettings(
            issuer_url=resource_url,  # type: ignore[arg-type]
            resource_server_url=resource_url,  # type: ignore[arg-type]
            validate_token_resource=False,
        )

    mcp = FastMCP("mind", **mcp_kwargs)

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
                plan_ctx = ProjectPlanService(session).get_agent_plan_context(
                    workspace_id=ws_id, project_id=req.project_id
                )
                if plan_ctx is not None:
                    data["project_plan"] = plan_ctx
                github_integrations = OpenSourceService(
                    session, github_token=settings.github_token
                ).list_approved_integrations(workspace_id=ws_id, project_id=req.project_id)
                data["github_integrations"] = github_integrations
                design_ctx = DesignService(session).get_project_design_context(
                    workspace_id=ws_id, project_id=req.project_id
                )
                data["design_context"] = design_ctx
                idx_status = RepositoryIndexer(session).get_status(
                    workspace_id=ws_id, project_id=req.project_id
                )
                data["indexing_status"] = {
                    "indexed": int(idx_status.get("indexed_file_count", 0)) > 0,
                    "indexed_file_count": int(idx_status.get("indexed_file_count", 0)),
                    "chunk_count": int(idx_status.get("chunk_count", 0)),
                    "languages": idx_status.get("languages", []),
                }
                rev = int(data.pop("revision"))
                node_ids = [n["id"] for n in data["nodes"]]
                edge_ids = [e["id"] for e in data["edges"]]
                data.setdefault("project_id", data["project"]["id"])
                data.setdefault("graph_revision", rev)
                data.setdefault("node_ids", node_ids)
                data.setdefault("edge_ids", edge_ids)
                data["relevance"] = {
                    "method": "approved_graph_expansion",
                    "nodes": [
                        {"id": n["id"], "score": 1.0, "method": "approved_graph"}
                        for n in data["nodes"]
                    ],
                    "edges": [
                        {"id": e["id"], "score": 1.0, "method": "approved_graph"}
                        for e in data["edges"]
                    ],
                }
                data["citations"] = [
                    {
                        "kind": "node",
                        "id": n["id"],
                        "provenance": n["provenance"],
                        "source": f"graph:{n['key']}",
                    }
                    for n in data["nodes"]
                ] + [
                    {
                        "kind": "edge",
                        "id": e["id"],
                        "provenance": e["provenance"],
                        "source": f"graph_edge:{e['type']}",
                    }
                    for e in data["edges"]
                ]
                missing_info: list[str] = []
                if not data["nodes"]:
                    missing_info.append("Project graph has no approved nodes yet.")
                if plan_ctx is None:
                    missing_info.append("No saved project plan exists yet.")
                if not data["indexing_status"]["indexed"]:
                    missing_info.append("Local repository files have not been indexed yet (indexed_file_count=0).")
                if not design_ctx.get("has_design_context"):
                    missing_info.append("No design specification has been saved for this project yet.")
                data["uncertainty"] = {
                    "sources_unavailable": [],
                    "missing_information": missing_info,
                    "notes": ["Bounded approved graph context; pending proposals are excluded."],
                }
                return _ok(data, rev)
        except ValidationError as exc:
            return _err("VALIDATION_ERROR", "Invalid input.", {"errors": exc.errors()})
        except MindError as exc:
            return _map_mind_error(exc)

    @mcp.tool()
    def retrieve_project_context(
        project_id: str,
        query: str,
        node_types: list[str] | None = None,
        top_k: int = 8,
        max_nodes: int = 20,
        max_edges: int = 40,
        expand_depth: int = 1,
        include_code: bool = True,
        include_attachments: bool = True,
        expected_revision: int | None = None,
    ) -> CallToolResult:
        """Retrieve shared hybrid semantic, keyword, and graph context with provenance."""
        try:
            req = RetrieveProjectContextInput.model_validate(
                {
                    "project_id": project_id,
                    "query": query,
                    "node_types": node_types,
                    "top_k": top_k,
                    "max_nodes": max_nodes,
                    "max_edges": max_edges,
                    "expand_depth": expand_depth,
                    "include_code": include_code,
                    "include_attachments": include_attachments,
                    "expected_revision": expected_revision,
                }
            )
            with factory() as session:
                ws_id = _resolve_allowed_project(
                    session, project_id=req.project_id, allowed_project_ids=allow_list
                )
                result = ContextRetrievalService(session).retrieve(
                    workspace_id=ws_id,
                    project_id=req.project_id,
                    query=req.query,
                    top_k=req.top_k,
                    max_nodes=req.max_nodes,
                    max_edges=req.max_edges,
                    expand_depth=req.expand_depth,
                    node_types=req.node_types,
                    include_code=req.include_code,
                    include_attachments=req.include_attachments,
                    for_agent=True,
                    expected_revision=req.expected_revision,
                )
                rev = int(result["graph_revision"])
                return _ok(result, rev)
        except ValidationError as exc:
            return _err("VALIDATION_ERROR", "Invalid input.", {"errors": exc.errors()})
        except MindError as exc:
            return _map_mind_error(exc)

    @mcp.tool()
    def get_project_plan(project_id: str) -> CallToolResult:
        """Retrieve the latest approved plan, technology stack, requirements, and tasks."""
        try:
            req = GetProjectPlanInput.model_validate({"project_id": project_id})
            with factory() as session:
                ws_id = _resolve_allowed_project(
                    session, project_id=req.project_id, allowed_project_ids=allow_list
                )
                project = ProjectRepository(session).get_by_id_unscoped(req.project_id)
                assert project is not None
                ctx = ProjectPlanService(session).get_agent_plan_context(
                    workspace_id=ws_id, project_id=req.project_id
                )
                if ctx is None:
                    raise NotFoundError(
                        "No saved project plan exists for this project.",
                        details={"project_id": str(req.project_id)},
                    )
                return _ok(ctx, project.current_revision)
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
                task = data.get("task")
                if task:
                    retrieval = ContextRetrievalService(session).retrieve(
                        workspace_id=ws_id,
                        project_id=req.project_id,
                        query=f"{task.get('title', '')} {json.dumps(task.get('data', {}))}"[:500],
                        top_k=5,
                        max_nodes=15,
                        expand_depth=1,
                        expected_revision=rev,
                    )
                    data["retrieval"] = retrieval
                    _apply_retrieval_contract(data, retrieval)
                else:
                    data.setdefault("project_id", str(req.project_id))
                    data.setdefault("graph_revision", rev)
                    data.setdefault("node_ids", [])
                    data.setdefault("edge_ids", [])
                    data.setdefault(
                        "relevance",
                        {"method": "task_lookup", "nodes": [], "edges": []},
                    )
                    data.setdefault("citations", [])
                    data.setdefault(
                        "uncertainty",
                        {
                            "sources_unavailable": [],
                            "missing_information": ["No ready implementation task found."],
                            "notes": [],
                        },
                    )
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
                affected_items = [
                    {
                        "node_id": str(id_by_key[item.node_key]),
                        "node_key": item.node_key,
                        "distance": item.distance,
                        "path": item.path,
                    }
                    for item in impact.items
                    if item.node_key in id_by_key
                ]
                return _ok(
                    {
                        "project_id": str(req.project_id),
                        "graph_revision": rev,
                        "affected": affected_items,
                        "truncated": impact.truncated,
                        "node_ids": [item["node_id"] for item in affected_items],
                        "edge_ids": [],
                        "relevance": {
                            "method": "deterministic_impact",
                            "nodes": [
                                {
                                    "id": item["node_id"],
                                    "score": round(1 / (1 + float(str(item["distance"]))), 4),
                                    "distance": item["distance"],
                                    "method": "deterministic_impact",
                                }
                                for item in affected_items
                            ],
                            "edges": [],
                        },
                        "citations": [
                            {
                                "kind": "node",
                                "id": item["node_id"],
                                "provenance": "graph",
                                "source": f"graph:{item['node_key']}",
                            }
                            for item in affected_items
                        ],
                        "uncertainty": {
                            "sources_unavailable": [],
                            "missing_information": [] if affected_items else ["No affected nodes found."],
                            "notes": ["Deterministic impact over the approved project graph."],
                        },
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
                node_block = data["node"]
                related_ids = [
                    d["node_id"] for d in data["dependencies"]
                ] + [t["id"] for t in data["implementation_tasks"]]
                node_ids = list(dict.fromkeys([node_block["id"], *related_ids]))
                edge_ids = list(
                    dict.fromkeys(
                        d["edge_id"] for d in data["dependencies"] if d.get("edge_id")
                    )
                )
                data.setdefault("project_id", str(req.project_id))
                data.setdefault("graph_revision", rev)
                data.setdefault("node_ids", node_ids)
                data.setdefault("edge_ids", edge_ids)
                data.setdefault(
                    "relevance",
                    {
                        "method": "node_scoped_graph",
                        "nodes": [
                            {
                                "id": node_block["id"],
                                "score": 1.0,
                                "method": "node_scoped_graph",
                            }
                        ]
                        + [
                            {
                                "id": item_id,
                                "score": 0.5,
                                "method": "node_scoped_graph_neighbor",
                            }
                            for item_id in node_ids
                            if item_id != node_block["id"]
                        ],
                        "edges": [
                            {
                                "id": edge_id,
                                "score": 0.5,
                                "method": "node_scoped_graph_neighbor",
                            }
                            for edge_id in edge_ids
                        ],
                    },
                )
                data.setdefault(
                    "citations",
                    [
                        {
                            "kind": "node",
                            "id": node_block["id"],
                            "provenance": node_block["provenance"],
                            "source": f"graph:{node_block['key']}",
                        }
                    ]
                    + [
                        {
                            "kind": "attachment",
                            "id": att["id"],
                            "provenance": att.get("provenance", ""),
                            "source": att.get("external_ref") or f"attachment:{att.get('attachment_type', '')}",
                        }
                        for att in data["attachment_references"]
                    ],
                )
                data.setdefault(
                    "uncertainty",
                    {
                        "sources_unavailable": [],
                        "missing_information": (
                            []
                            if data["attachment_references"] or data["dependencies"]
                            else ["No attachments or related nodes found for this node."]
                        ),
                        "notes": ["Node-scoped graph context."],
                    },
                )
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
                rev = int(data.pop("revision"))
                retrieval = ContextRetrievalService(session).retrieve(
                    workspace_id=ws_id,
                    project_id=req.project_id,
                    query=req.query,
                    top_k=5,
                    max_nodes=15,
                    expand_depth=1,
                    for_agent=True,
                    expected_revision=rev,
                )
                data["retrieval"] = retrieval
                data["code_results"] = retrieval["code_chunks"]
                _apply_retrieval_contract(data, retrieval)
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
                payload = {
                    "attachment": data,
                    "project_id": str(req.project_id),
                    "graph_revision": project.current_revision,
                    "node_ids": [data["node_id"]] if data.get("node_id") else [],
                    "edge_ids": [],
                    "relevance": {
                        "attachments": [
                            {
                                "id": data["id"],
                                "score": 1.0,
                                "method": "direct_attachment_read",
                            }
                        ]
                    },
                    "citations": [
                        {
                            "kind": "attachment",
                            "id": data["id"],
                            "provenance": data.get("provenance", ""),
                            "source": data.get("external_ref") or f"attachment:{data.get('attachment_type', '')}",
                        }
                    ],
                    "uncertainty": {
                        "sources_unavailable": [],
                        "missing_information": [],
                        "notes": ["Direct attachment read."],
                    },
                }
                return _ok(payload, project.current_revision)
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

    @mcp.tool()
    def list_github_integrations(project_id: str) -> CallToolResult:
        """List approved GitHub repository integrations, selected components, and commit provenance."""
        try:
            req = ListGithubIntegrationsInput.model_validate({"project_id": project_id})
            with factory() as session:
                ws_id = _resolve_allowed_project(
                    session, project_id=req.project_id, allowed_project_ids=allow_list
                )
                project = ProjectRepository(session).get_by_id_unscoped(req.project_id)
                assert project is not None
                data = OpenSourceService(
                    session, github_token=settings.github_token
                ).list_approved_integrations(workspace_id=ws_id, project_id=req.project_id)
                _audit_mcp_call(
                    session,
                    project_id=req.project_id,
                    tool_name="list_github_integrations",
                    details={"count": data["count"]},
                )
                return _ok(data, project.current_revision)
        except ValidationError as exc:
            return _err("VALIDATION_ERROR", "Invalid input.", {"errors": exc.errors()})
        except MindError as exc:
            return _map_mind_error(exc)

    @mcp.tool()
    def get_github_integration(
        project_id: str,
        integration_id: str | None = None,
        source_ref: str | None = None,
    ) -> CallToolResult:
        """Retrieve an approved GitHub integration's actual source code, dependencies, and license."""
        try:
            req = GetGithubIntegrationInput.model_validate(
                {
                    "project_id": project_id,
                    "integration_id": integration_id,
                    "source_ref": source_ref,
                }
            )
            with factory() as session:
                ws_id = _resolve_allowed_project(
                    session, project_id=req.project_id, allowed_project_ids=allow_list
                )
                project = ProjectRepository(session).get_by_id_unscoped(req.project_id)
                assert project is not None
                data = OpenSourceService(
                    session, github_token=settings.github_token
                ).get_approved_integration(
                    workspace_id=ws_id,
                    project_id=req.project_id,
                    integration_id=req.integration_id,
                    source_ref=req.source_ref,
                )
                _audit_mcp_call(
                    session,
                    project_id=req.project_id,
                    tool_name="get_github_integration",
                    details={"source_ref": data["source_ref"], "files": len(data["files"])},
                )
                return _ok(data, project.current_revision)
        except ValidationError as exc:
            return _err("VALIDATION_ERROR", "Invalid input.", {"errors": exc.errors()})
        except MindError as exc:
            return _map_mind_error(exc)

    @mcp.tool()
    def get_design_context(project_id: str) -> CallToolResult:
        """Retrieve persisted UI/UX design specifications, tokens, and approved design proposals."""
        try:
            req = GetDesignContextInput.model_validate({"project_id": project_id})
            with factory() as session:
                ws_id = _resolve_allowed_project(
                    session, project_id=req.project_id, allowed_project_ids=allow_list
                )
                project = ProjectRepository(session).get_by_id_unscoped(req.project_id)
                assert project is not None
                data = DesignService(session).get_project_design_context(
                    workspace_id=ws_id, project_id=req.project_id
                )
                _audit_mcp_call(
                    session,
                    project_id=req.project_id,
                    tool_name="get_design_context",
                    details={"has_design_context": data["has_design_context"]},
                )
                return _ok(data, project.current_revision)
        except ValidationError as exc:
            return _err("VALIDATION_ERROR", "Invalid input.", {"errors": exc.errors()})
        except MindError as exc:
            return _map_mind_error(exc)

    def _resolve_target_design(
        session: Session, ws_id: uuid.UUID, project_id: uuid.UUID, design_id: uuid.UUID | None
    ) -> tuple[dict[str, Any], int]:
        ctx = DesignService(session).get_project_design_context(
            workspace_id=ws_id, project_id=project_id
        )
        designs = ctx.get("designs") or []
        if not designs:
            raise NotFoundError(
                "No persisted design records found for this project.",
                details={"project_id": str(project_id)},
            )
        target = designs[0]
        if design_id is not None:
            match = next((d for d in designs if d["id"] == str(design_id)), None)
            if match is None:
                raise NotFoundError(
                    "Design record not found in project.",
                    details={"design_id": str(design_id)},
                )
            target = match
        return target, int(target.get("approved_revision") or target.get("current_revision") or 1)

    @mcp.tool()
    def list_designs(project_id: str) -> CallToolResult:
        """List design specifications associated with a project."""
        try:
            req = ListDesignsInput.model_validate({"project_id": project_id})
            with factory() as session:
                ws_id = _resolve_allowed_project(
                    session, project_id=req.project_id, allowed_project_ids=allow_list
                )
                project = ProjectRepository(session).get_by_id_unscoped(req.project_id)
                assert project is not None
                rows = DesignService(session).list_designs_for_project(
                    workspace_id=ws_id, project_id=req.project_id
                )
                items = [
                    {
                        "id": str(r.id),
                        "name": r.name,
                        "kind": r.kind,
                        "current_revision": int(getattr(r, "current_revision", 1) or 1),
                        "approved_revision": getattr(r, "approved_revision", None),
                        "updated_at": r.updated_at.isoformat() if r.updated_at else None,
                    }
                    for r in rows[:50]
                ]
                _audit_mcp_call(session, project_id=req.project_id, tool_name="list_designs")
                return _ok({"designs": items, "count": len(items)}, project.current_revision)
        except ValidationError as exc:
            return _err("VALIDATION_ERROR", "Invalid input.", {"errors": exc.errors()})
        except MindError as exc:
            return _map_mind_error(exc)

    @mcp.tool()
    def get_page_specification(
        project_id: str, design_id: str | None = None, page_id: str | None = None
    ) -> CallToolResult:
        """Retrieve bounded page specifications and responsive rules for a design."""
        try:
            req = GetPageSpecInput.model_validate(
                {"project_id": project_id, "design_id": design_id, "page_id": page_id}
            )
            with factory() as session:
                ws_id = _resolve_allowed_project(
                    session, project_id=req.project_id, allowed_project_ids=allow_list
                )
                target, drev = _resolve_target_design(session, ws_id, req.project_id, req.design_id)
                spec = target["spec"]
                pages = spec.get("pages") or []
                if req.page_id:
                    pages = [
                        p
                        for p in pages
                        if p.get("id") == req.page_id or p.get("name") == req.page_id
                    ]
                _audit_mcp_call(
                    session, project_id=req.project_id, tool_name="get_page_specification"
                )
                return _ok(
                    {
                        "design_id": target["id"],
                        "design_revision": drev,
                        "pages": pages[:20],
                        "breakpoints": (spec.get("breakpoints") or [])[:10],
                        "source": spec.get("source"),
                    },
                    drev,
                )
        except ValidationError as exc:
            return _err("VALIDATION_ERROR", "Invalid input.", {"errors": exc.errors()})
        except MindError as exc:
            return _map_mind_error(exc)

    @mcp.tool()
    def get_component_specification(
        project_id: str, design_id: str | None = None, component_id: str | None = None
    ) -> CallToolResult:
        """Retrieve component specifications, dependencies, and interactions for a design."""
        try:
            req = GetComponentSpecInput.model_validate(
                {
                    "project_id": project_id,
                    "design_id": design_id,
                    "component_id": component_id,
                }
            )
            with factory() as session:
                ws_id = _resolve_allowed_project(
                    session, project_id=req.project_id, allowed_project_ids=allow_list
                )
                target, drev = _resolve_target_design(session, ws_id, req.project_id, req.design_id)
                spec = target["spec"]
                comps = spec.get("components") or []
                if req.component_id:
                    comps = [
                        c
                        for c in comps
                        if c.get("id") == req.component_id or c.get("name") == req.component_id
                    ]
                _audit_mcp_call(
                    session, project_id=req.project_id, tool_name="get_component_specification"
                )
                return _ok(
                    {
                        "design_id": target["id"],
                        "design_revision": drev,
                        "components": comps[:40],
                        "interactions": (spec.get("interactions") or [])[:20],
                        "source": spec.get("source"),
                    },
                    drev,
                )
        except ValidationError as exc:
            return _err("VALIDATION_ERROR", "Invalid input.", {"errors": exc.errors()})
        except MindError as exc:
            return _map_mind_error(exc)

    @mcp.tool()
    def get_design_tokens(project_id: str, design_id: str | None = None) -> CallToolResult:
        """Retrieve approved or normalized design tokens for a project design."""
        try:
            req = GetDesignTokensInput.model_validate(
                {"project_id": project_id, "design_id": design_id}
            )
            with factory() as session:
                ws_id = _resolve_allowed_project(
                    session, project_id=req.project_id, allowed_project_ids=allow_list
                )
                target, drev = _resolve_target_design(session, ws_id, req.project_id, req.design_id)
                spec = target["spec"]
                _audit_mcp_call(session, project_id=req.project_id, tool_name="get_design_tokens")
                return _ok(
                    {
                        "design_id": target["id"],
                        "design_revision": drev,
                        "tokens": (spec.get("tokens") or [])[:80],
                        "requirements": spec.get("requirements") or {},
                        "source": spec.get("source"),
                    },
                    drev,
                )
        except ValidationError as exc:
            return _err("VALIDATION_ERROR", "Invalid input.", {"errors": exc.errors()})
        except MindError as exc:
            return _map_mind_error(exc)

    @mcp.tool()
    def list_design_assets(project_id: str, design_id: str | None = None) -> CallToolResult:
        """List persisted design assets and retrievable references."""
        try:
            req = ListDesignAssetsInput.model_validate(
                {"project_id": project_id, "design_id": design_id}
            )
            with factory() as session:
                ws_id = _resolve_allowed_project(
                    session, project_id=req.project_id, allowed_project_ids=allow_list
                )
                project = ProjectRepository(session).get_by_id_unscoped(req.project_id)
                assert project is not None
                assets = DesignService(session).list_assets(
                    workspace_id=ws_id, project_id=req.project_id, design_id=req.design_id
                )
                _audit_mcp_call(session, project_id=req.project_id, tool_name="list_design_assets")
                return _ok(
                    {
                        "assets": [
                            {
                                "id": str(a.id),
                                "design_id": str(a.design_id),
                                "name": a.name,
                                "mime_type": a.mime_type,
                                "size_bytes": a.size_bytes,
                                "storage_path": a.storage_path,
                            }
                            for a in assets[:50]
                        ],
                        "count": len(assets),
                    },
                    project.current_revision,
                )
        except ValidationError as exc:
            return _err("VALIDATION_ERROR", "Invalid input.", {"errors": exc.errors()})
        except MindError as exc:
            return _map_mind_error(exc)

    @mcp.tool()
    def get_design_integration(project_id: str, design_id: str | None = None) -> CallToolResult:
        """Generate or retrieve selective Design-to-Code integration proposal and provenance."""
        try:
            req = GetDesignIntegrationInput.model_validate(
                {"project_id": project_id, "design_id": design_id}
            )
            with factory() as session:
                ws_id = _resolve_allowed_project(
                    session, project_id=req.project_id, allowed_project_ids=allow_list
                )
                target, drev = _resolve_target_design(session, ws_id, req.project_id, req.design_id)
                proposal = DesignProposalService(session).generate_proposal(
                    workspace_id=ws_id,
                    project_id=req.project_id,
                    design_id=uuid.UUID(target["id"]),
                )
                _audit_mcp_call(
                    session, project_id=req.project_id, tool_name="get_design_integration"
                )
                return _ok(proposal, drev)
        except ValidationError as exc:
            return _err("VALIDATION_ERROR", "Invalid input.", {"errors": exc.errors()})
        except MindError as exc:
            return _map_mind_error(exc)

    @mcp.tool()
    def report_design_implementation(
        project_id: str,
        design_id: str,
        outcome: Literal["completed", "partial", "blocked"] = "completed",
        files_changed: list[str] | None = None,
        pages_implemented: list[str] | None = None,
        components_implemented: list[str] | None = None,
        observed_tokens: dict[str, str] | None = None,
        deviations: list[str] | None = None,
        tests: list[dict[str, Any]] | None = None,
    ) -> CallToolResult:
        """Record coding-agent design implementation and run visual/token validation."""
        try:
            req = ReportDesignImplementationInput.model_validate(
                {
                    "project_id": project_id,
                    "design_id": design_id,
                    "outcome": outcome,
                    "files_changed": files_changed or [],
                    "pages_implemented": pages_implemented or [],
                    "components_implemented": components_implemented or [],
                    "observed_tokens": observed_tokens or {},
                    "deviations": deviations or [],
                    "tests": tests or [],
                }
            )
            with factory() as session:
                ws_id = _resolve_allowed_project(
                    session, project_id=req.project_id, allowed_project_ids=allow_list
                )
                val = VisualValidationService(session).validate_implementation(
                    workspace_id=ws_id,
                    project_id=req.project_id,
                    design_id=req.design_id,
                    observed_tokens=req.observed_tokens,
                    observed_components=req.components_implemented,
                )
                _audit_mcp_call(
                    session,
                    project_id=req.project_id,
                    tool_name="report_design_implementation",
                    details={
                        "design_id": str(req.design_id),
                        "outcome": req.outcome,
                        "files_changed": req.files_changed[:20],
                        "validation_status": val.status,
                    },
                )
                return _ok(
                    {
                        "validation_id": str(val.id),
                        "design_revision": val.design_revision,
                        "validation_status": val.status,
                        "deviations": val.deviations,
                        "correction_instructions": val.correction_instructions,
                    },
                    val.design_revision,
                )
        except ValidationError as exc:
            return _err("VALIDATION_ERROR", "Invalid input.", {"errors": exc.errors()})
        except MindError as exc:
            return _map_mind_error(exc)

    @mcp.resource("mind://projects/{project_id}/design-contract")
    def resource_design_contract(project_id: str) -> str:
        """Reusable coding-agent implementation contract for imported designs."""
        pid = uuid.UUID(project_id)
        with factory() as session:
            _resolve_allowed_project(session, project_id=pid, allowed_project_ids=allow_list)
        return json.dumps(
            {
                "project_id": project_id,
                "steps": [
                    "1. Call get_project_context(project_id) and get_design_context(project_id).",
                    "2. Retrieve tokens (get_design_tokens), pages (get_page_specification), components (get_component_specification), and assets (list_design_assets).",
                    "3. Retrieve selective integration plan via get_design_integration(project_id) and GitHub code via get_github_integration(project_id).",
                    "4. Preserve existing backend logic, API contracts, and business functionality.",
                    "5. Implement responsive layouts and interaction states faithfully.",
                    "6. Run tests/builds and report via report_design_implementation(project_id, design_id, ...).",
                ],
                "prohibitions": [
                    "Do not replace the requested design with a generic dashboard.",
                    "Do not ignore supplied typography, spacing, or border tokens.",
                    "Do not remove existing application functionality.",
                ],
            }
        )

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

    @mcp.resource("mind://projects/{project_id}/plan")
    def resource_project_plan(project_id: str) -> str:
        """Read-only project plan, approved stack, and generated workspace definition resource."""
        pid = uuid.UUID(project_id)
        with factory() as session:
            ws_id = _resolve_allowed_project(
                session, project_id=pid, allowed_project_ids=allow_list
            )
            ctx = ProjectPlanService(session).get_agent_plan_context(
                workspace_id=ws_id, project_id=pid
            )
            return json.dumps(ctx or {})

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
            f"2. Call retrieve_project_context(project_id='{project_id}', query=...) for hybrid context.\n"
            f"3. Call get_implementation_task(project_id='{project_id}') to pick the next task.\n"
            "4. For each related node, call get_node_context and list_node_tools.\n"
            "5. Fetch only required attachments via get_context_attachment.\n"
            "6. Implement, run tests, and call report_implementation_result."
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

    host, port, token = _mcp_network_config()
    if transport == "streamable-http" and host not in {"127.0.0.1", "localhost", "::1"} and not token:
        raise RuntimeError(
            "Refusing to bind streamable-http MCP to a non-loopback host without "
            "MIND_MCP_AUTH_TOKEN set."
        )

    logger.info("Starting Mind MCP server (%s on %s:%s)", transport, host, port)
    server = create_mcp_server(host=host, port=port, auth_token=token)
    server.run(transport=transport)


if __name__ == "__main__":
    main()
