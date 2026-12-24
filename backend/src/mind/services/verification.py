"""Verification and context packaging service (workspace- and project-isolated)."""

from __future__ import annotations

import uuid
from typing import Any

from sqlalchemy import inspect
from sqlalchemy.orm import Session

from mind.codebase.python_analyzer import (
    analyze_python_package,
    detect_codebase_drift,
)
from mind.domain.errors import NotFoundError
from mind.domain.graph import NodeType
from mind.domain.proposals import NodeState
from mind.domain.verification import (
    ContextPack,
    DriftItem,
    TraceabilityItem,
    build_context_pack,
    detect_openapi_drift,
    detect_schema_drift,
    trace_requirement_to_tasks,
)
from mind.repositories.edges import EdgeRepository
from mind.repositories.nodes import NodeRepository
from mind.repositories.projects import ProjectRepository


class VerificationService:
    """Use cases for traceability, OpenAPI/DB drift detection, and context packs."""

    def __init__(self, session: Session) -> None:
        self._session = session
        self._projects = ProjectRepository(session)
        self._nodes = NodeRepository(session)
        self._edges = EdgeRepository(session)

    def _require_project(self, *, workspace_id: uuid.UUID, project_id: uuid.UUID) -> None:
        if self._projects.get_by_id(workspace_id=workspace_id, project_id=project_id) is None:
            raise NotFoundError(
                "Project not found.",
                details={"workspace_id": str(workspace_id), "project_id": str(project_id)},
            )

    def _load_graph(
        self, project_id: uuid.UUID
    ) -> tuple[dict[str, NodeState], set[tuple[str, str, str]], dict[uuid.UUID, str]]:
        nodes_list = self._nodes.list_all(project_id=project_id)
        key_by_id = {n.id: n.key for n in nodes_list}
        nodes_by_key = {
            n.key: NodeState(
                key=n.key,
                type=NodeType(n.type),
                title=n.title,
                data=dict(n.data),
                status=n.status,
                provenance=n.provenance,
            )
            for n in nodes_list
        }
        edges_list = self._edges.list_all(project_id=project_id)
        edges = {(key_by_id[e.source_id], key_by_id[e.target_id], e.type) for e in edges_list}
        return nodes_by_key, edges, key_by_id

    def trace_requirement(
        self,
        *,
        workspace_id: uuid.UUID,
        project_id: uuid.UUID,
        requirement_id: uuid.UUID,
    ) -> tuple[str, list[TraceabilityItem]]:
        """Trace a requirement node to linked task nodes."""
        self._require_project(workspace_id=workspace_id, project_id=project_id)
        nodes_by_key, edges, key_by_id = self._load_graph(project_id)
        req_key = key_by_id.get(requirement_id)
        if req_key is None:
            raise NotFoundError(
                "Requirement node not found.",
                details={"project_id": str(project_id), "requirement_id": str(requirement_id)},
            )
        items = trace_requirement_to_tasks(
            requirement_key=req_key,
            nodes_by_key=nodes_by_key,
            edges=edges,
        )
        return req_key, items

    def check_drift(
        self,
        *,
        workspace_id: uuid.UUID,
        project_id: uuid.UUID,
        openapi_paths: dict[str, dict[str, Any]] | None = None,
        check_db_schema: bool = True,
    ) -> list[DriftItem]:
        """Detect OpenAPI and/or PostgreSQL schema drift against approved graph nodes."""
        self._require_project(workspace_id=workspace_id, project_id=project_id)
        nodes_by_key, _, _ = self._load_graph(project_id)
        drift: list[DriftItem] = []

        if openapi_paths is not None:
            drift.extend(
                detect_openapi_drift(nodes_by_key=nodes_by_key, openapi_paths=openapi_paths)
            )

        if check_db_schema:
            inspector = inspect(self._session.get_bind())
            db_tables: dict[str, set[str]] = {}
            for table_name in inspector.get_table_names():
                cols = {col["name"].lower() for col in inspector.get_columns(table_name)}
                db_tables[table_name.lower()] = cols
            drift.extend(detect_schema_drift(nodes_by_key=nodes_by_key, db_tables=db_tables))

        return drift

    def package_context(
        self,
        *,
        workspace_id: uuid.UUID,
        project_id: uuid.UUID,
        seed_keys: list[str],
        max_nodes: int = 20,
        max_chars: int = 4000,
    ) -> ContextPack:
        """Build a budgeted context pack around seed_keys."""
        self._require_project(workspace_id=workspace_id, project_id=project_id)
        nodes_by_key, edges, _ = self._load_graph(project_id)
        return build_context_pack(
            seed_keys=seed_keys,
            nodes_by_key=nodes_by_key,
            edges=edges,
            max_nodes=max_nodes,
            max_chars=max_chars,
        )

    def check_codebase_drift(
        self,
        *,
        workspace_id: uuid.UUID,
        project_id: uuid.UUID,
        package_name: str,
    ) -> list[DriftItem]:
        """Compare approved component nodes/edges against live Python imports via Grimp."""
        self._require_project(workspace_id=workspace_id, project_id=project_id)
        nodes_by_key, edges, _ = self._load_graph(project_id)
        codebase = analyze_python_package(package_name)
        return detect_codebase_drift(
            nodes_by_key=nodes_by_key,
            edges=edges,
            codebase=codebase,
        )
