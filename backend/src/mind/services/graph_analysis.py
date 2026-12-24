"""Workspace-scoped NetworkX graph analysis service."""

from __future__ import annotations

import uuid

from sqlalchemy.orm import Session

from mind.domain.errors import NotFoundError
from mind.domain.graph import NodeType
from mind.domain.graph_analysis import (
    GraphSummary,
    NodeImpactAnalysis,
    analyze_graph_summary,
    analyze_node_impact,
)
from mind.domain.proposals import NodeState
from mind.repositories.edges import EdgeRepository
from mind.repositories.nodes import NodeRepository
from mind.repositories.projects import ProjectRepository


class GraphAnalysisService:
    """Runs NetworkX structural and impact analyses over a workspace-scoped project."""

    def __init__(self, session: Session) -> None:
        self._projects = ProjectRepository(session)
        self._nodes = NodeRepository(session)
        self._edges = EdgeRepository(session)

    def _load(
        self, *, workspace_id: uuid.UUID, project_id: uuid.UUID
    ) -> tuple[dict[str, NodeState], set[tuple[str, str, str]], dict[uuid.UUID, str]]:
        if self._projects.get_by_id(workspace_id=workspace_id, project_id=project_id) is None:
            raise NotFoundError(
                "Project not found.",
                details={"workspace_id": str(workspace_id), "project_id": str(project_id)},
            )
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
        edges = {
            (key_by_id[e.source_id], key_by_id[e.target_id], e.type)
            for e in self._edges.list_all(project_id=project_id)
        }
        return nodes_by_key, edges, key_by_id

    def get_summary(self, *, workspace_id: uuid.UUID, project_id: uuid.UUID) -> GraphSummary:
        """Compute structural graph summary for a project."""
        nodes_by_key, edges, _ = self._load(workspace_id=workspace_id, project_id=project_id)
        return analyze_graph_summary(nodes_by_key=nodes_by_key, edges=edges)

    def get_node_impact(
        self,
        *,
        workspace_id: uuid.UUID,
        project_id: uuid.UUID,
        node_id: uuid.UUID,
        max_depth: int = 5,
    ) -> NodeImpactAnalysis:
        """Compute direct vs. transitive impact and paths for a node."""
        nodes_by_key, edges, key_by_id = self._load(
            workspace_id=workspace_id, project_id=project_id
        )
        seed_key = key_by_id.get(node_id)
        if seed_key is None:
            raise NotFoundError(
                "Node not found.",
                details={"project_id": str(project_id), "node_id": str(node_id)},
            )
        return analyze_node_impact(
            seed_key=seed_key,
            nodes_by_key=nodes_by_key,
            edges=edges,
            max_depth=max_depth,
        )
