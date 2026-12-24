"""Graph read service (workspace- and project-isolated)."""

from __future__ import annotations

import uuid
from collections import deque
from typing import Any

from sqlalchemy.orm import Session

from mind.domain.errors import InvalidStateError, NotFoundError, ValidationFailedError
from mind.domain.graph import EdgeType, NodeType, TaskStatus
from mind.repositories.edges import EdgeRepository
from mind.repositories.models import Edge, Node, Project
from mind.repositories.nodes import NodeRepository
from mind.repositories.projects import ProjectRepository


class GraphReadService:
    """Read-only queries for nodes and edges within a workspace-scoped project."""

    def __init__(self, session: Session) -> None:
        self._projects = ProjectRepository(session)
        self._nodes = NodeRepository(session)
        self._edges = EdgeRepository(session)

    def _require_project(self, *, workspace_id: uuid.UUID, project_id: uuid.UUID) -> Project:
        project = self._projects.get_by_id(workspace_id=workspace_id, project_id=project_id)
        if project is None:
            raise NotFoundError(
                "Project not found.",
                details={"workspace_id": str(workspace_id), "project_id": str(project_id)},
            )
        return project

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

    def get_project_context(
        self,
        *,
        workspace_id: uuid.UUID,
        project_id: uuid.UUID,
        node_ids: list[uuid.UUID] | None = None,
        depth: int = 1,
        max_nodes: int = 50,
    ) -> dict[str, Any]:
        """Return bounded approved project context (never pending proposals)."""
        project = self._require_project(workspace_id=workspace_id, project_id=project_id)
        if depth < 0 or depth > 3:
            raise ValidationFailedError("depth must be between 0 and 3.")
        if max_nodes < 1 or max_nodes > 200:
            raise ValidationFailedError("max_nodes must be between 1 and 200.")
        if node_ids is not None and len(node_ids) > 20:
            raise ValidationFailedError("node_ids may contain at most 20 items.")

        all_nodes = self._nodes.list_all(project_id=project_id)
        all_edges = self._edges.list_all(project_id=project_id)
        by_id = {n.id: n for n in all_nodes}

        if node_ids is None:
            selected = all_nodes[:max_nodes]
            truncated = len(all_nodes) > max_nodes
        else:
            for nid in node_ids:
                if nid not in by_id:
                    raise NotFoundError(
                        "Requested node not found in project.",
                        details={"node_id": str(nid), "project_id": str(project_id)},
                    )
            adj: dict[uuid.UUID, list[uuid.UUID]] = {}
            for edge in all_edges:
                adj.setdefault(edge.source_id, []).append(edge.target_id)
                adj.setdefault(edge.target_id, []).append(edge.source_id)

            visited: set[uuid.UUID] = set()
            ordered_ids: list[uuid.UUID] = []
            queue: deque[tuple[uuid.UUID, int]] = deque()
            for nid in node_ids:
                if nid not in visited:
                    visited.add(nid)
                    queue.append((nid, 0))

            truncated = False
            while queue:
                curr, dist = queue.popleft()
                if len(ordered_ids) >= max_nodes:
                    truncated = True
                    break
                ordered_ids.append(curr)
                if dist >= depth:
                    continue
                for nb in sorted(adj.get(curr, []), key=lambda x: by_id[x].key):
                    if nb not in visited:
                        visited.add(nb)
                        queue.append((nb, dist + 1))
            selected = [by_id[nid] for nid in ordered_ids]

        selected_ids = {n.id for n in selected}
        visible_edges = [
            e for e in all_edges if e.source_id in selected_ids and e.target_id in selected_ids
        ]
        return {
            "project": {
                "id": str(project.id),
                "workspace_id": str(project.workspace_id),
                "name": project.name,
                "current_revision": project.current_revision,
            },
            "nodes": [
                {
                    "id": str(n.id),
                    "key": n.key,
                    "type": n.type,
                    "title": n.title,
                    "data": n.data,
                    "status": n.status,
                    "provenance": n.provenance,
                }
                for n in selected
            ],
            "edges": [
                {
                    "id": str(e.id),
                    "source_id": str(e.source_id),
                    "target_id": str(e.target_id),
                    "type": e.type,
                    "provenance": e.provenance,
                }
                for e in visible_edges
            ],
            "truncated": truncated,
            "revision": project.current_revision,
        }

    def get_implementation_task(
        self,
        *,
        workspace_id: uuid.UUID,
        project_id: uuid.UUID,
        task_id: uuid.UUID | None = None,
    ) -> dict[str, Any]:
        """Return an approved task with dependencies and acceptance criteria (read-only)."""
        project = self._require_project(workspace_id=workspace_id, project_id=project_id)
        all_nodes = self._nodes.list_all(project_id=project_id)
        all_edges = self._edges.list_all(project_id=project_id)
        by_id = {n.id: n for n in all_nodes}

        def task_dependencies(tid: uuid.UUID) -> list[Node]:
            deps: list[Node] = []
            for e in all_edges:
                if e.source_id == tid and e.type == EdgeType.DEPENDS_ON.value:
                    target = by_id.get(e.target_id)
                    if target is not None and target.type == NodeType.TASK.value:
                        deps.append(target)
            return deps

        chosen: Node | None = None
        if task_id is not None:
            node = by_id.get(task_id)
            if node is None:
                raise NotFoundError(
                    "Task not found.",
                    details={"task_id": str(task_id), "project_id": str(project_id)},
                )
            if node.type != NodeType.TASK.value:
                raise ValidationFailedError(
                    "Target node is not a task.",
                    details={"node_id": str(task_id), "type": node.type},
                )
            deps = task_dependencies(node.id)
            if node.status == TaskStatus.BLOCKED.value or any(
                d.status != TaskStatus.DONE.value for d in deps
            ):
                raise InvalidStateError(
                    "Task is blocked by status or incomplete dependencies.",
                    code="TASK_BLOCKED",
                    details={"task_id": str(node.id)},
                )
            chosen = node
        else:
            for n in all_nodes:
                if n.type == NodeType.TASK.value and n.status == TaskStatus.TODO.value:
                    deps = task_dependencies(n.id)
                    if all(d.status == TaskStatus.DONE.value for d in deps):
                        chosen = n
                        break

        if chosen is None:
            return {
                "task": None,
                "dependencies": [],
                "context_node_ids": [],
                "acceptance_criteria": [],
                "allowed_paths": [],
                "revision": project.current_revision,
            }

        deps = task_dependencies(chosen.id)
        context_ids = sorted(
            {
                str(e.target_id if e.source_id == chosen.id else e.source_id)
                for e in all_edges
                if e.source_id == chosen.id or e.target_id == chosen.id
            }
        )
        return {
            "task": {
                "id": str(chosen.id),
                "key": chosen.key,
                "title": chosen.title,
                "status": chosen.status,
                "data": chosen.data,
            },
            "dependencies": [
                {"id": str(d.id), "key": d.key, "title": d.title, "status": d.status} for d in deps
            ],
            "context_node_ids": context_ids,
            "acceptance_criteria": list(chosen.data.get("acceptance_criteria", [])),
            "allowed_paths": list(chosen.data.get("allowed_paths", [])),
            "revision": project.current_revision,
        }
