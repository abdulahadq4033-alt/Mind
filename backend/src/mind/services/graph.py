"""Graph read service (workspace- and project-isolated)."""

from __future__ import annotations

import uuid

from sqlalchemy.orm import Session

from mind.domain.errors import NotFoundError, ValidationFailedError
from mind.repositories.edges import EdgeRepository
from mind.repositories.models import Edge, Node
from mind.repositories.nodes import NodeRepository
from mind.repositories.projects import ProjectRepository


class GraphReadService:
    """Read-only queries for nodes and edges within a workspace-scoped project."""

    def __init__(self, session: Session) -> None:
        self._projects = ProjectRepository(session)
        self._nodes = NodeRepository(session)
        self._edges = EdgeRepository(session)

    def _require_project(self, *, workspace_id: uuid.UUID, project_id: uuid.UUID) -> None:
        if self._projects.get_by_id(workspace_id=workspace_id, project_id=project_id) is None:
            raise NotFoundError(
                "Project not found.",
                details={"workspace_id": str(workspace_id), "project_id": str(project_id)},
            )

    def get_node(
        self,
        *,
        workspace_id: uuid.UUID,
        project_id: uuid.UUID,
        node_id: uuid.UUID,
    ) -> Node:
        """Fetch a single node scoped to workspace_id and project_id."""
        self._require_project(workspace_id=workspace_id, project_id=project_id)
        node = self._nodes.get_by_id(project_id=project_id, node_id=node_id)
        if node is None:
            raise NotFoundError(
                "Node not found.",
                details={"project_id": str(project_id), "node_id": str(node_id)},
            )
        return node

    def list_nodes(
        self,
        *,
        workspace_id: uuid.UUID,
        project_id: uuid.UUID,
        limit: int = 50,
        cursor: uuid.UUID | None = None,
        node_type: str | None = None,
        status: str | None = None,
    ) -> tuple[list[Node], uuid.UUID | None]:
        """List nodes in a project with optional type/status filters."""
        self._require_project(workspace_id=workspace_id, project_id=project_id)
        if limit < 1 or limit > 100:
            raise ValidationFailedError("limit must be between 1 and 100.")
        return self._nodes.list_page(
            project_id=project_id,
            limit=limit,
            cursor=cursor,
            node_type=node_type,
            status=status,
        )

    def list_edges(
        self,
        *,
        workspace_id: uuid.UUID,
        project_id: uuid.UUID,
        limit: int = 50,
        cursor: uuid.UUID | None = None,
        edge_type: str | None = None,
    ) -> tuple[list[Edge], uuid.UUID | None]:
        """List edges in a project with optional type filter."""
        self._require_project(workspace_id=workspace_id, project_id=project_id)
        if limit < 1 or limit > 100:
            raise ValidationFailedError("limit must be between 1 and 100.")
        return self._edges.list_page(
            project_id=project_id,
            limit=limit,
            cursor=cursor,
            edge_type=edge_type,
        )
