"""UI/UX User Flow & Interaction directed multigraph service."""

from __future__ import annotations

import uuid
from typing import Any

import networkx as nx
from sqlalchemy.orm import Session

from mind.domain.errors import NotFoundError, ValidationFailedError
from mind.repositories.integrations import IntegrationRepository
from mind.repositories.models import UiFlowGraphModel
from mind.repositories.projects import ProjectRepository

_INTENTIONAL_CYCLE_TRANSITIONS = frozenset(
    {"auth", "retry", "back", "modal_open", "modal_close", "timed"}
)


class FlowGraphService:
    """Backend service for persistent UI/UX directed multigraphs and NetworkX flow analysis."""

    def __init__(self, session: Session) -> None:
        self._session = session
        self._repo = IntegrationRepository(session)
        self._projects = ProjectRepository(session)

    def create_flow(
        self,
        *,
        workspace_id: uuid.UUID,
        project_id: uuid.UUID,
        name: str,
        graph_payload: dict[str, Any],
    ) -> UiFlowGraphModel:
        """Persist a new UI/UX flow graph."""
        project = self._projects.get_by_id(workspace_id=workspace_id, project_id=project_id)
        if project is None:
            raise NotFoundError("Project not found.", details={"project_id": str(project_id)})
        cleaned = name.strip()
        if not cleaned:
            raise ValidationFailedError("Flow graph name must not be blank.")
        record = self._repo.create_flow_graph(
            project_id=project_id,
            name=cleaned,
            graph_payload=graph_payload,
        )
        self._projects.create_activity(
            workspace_id=workspace_id,
            project_id=project_id,
            project_name=project.name,
            kind="architecture",
            message=f'Saved UI/UX flow "{cleaned}".',
        )
        self._session.commit()
        return record

    def list_flows(
        self, *, workspace_id: uuid.UUID, project_id: uuid.UUID
    ) -> list[UiFlowGraphModel]:
        """List UI/UX flow graphs for a project."""
        if self._projects.get_by_id(workspace_id=workspace_id, project_id=project_id) is None:
            raise NotFoundError("Project not found.", details={"project_id": str(project_id)})
        return self._repo.list_flow_graphs(project_id=project_id)

    def get_flow(
        self, *, workspace_id: uuid.UUID, project_id: uuid.UUID, flow_id: uuid.UUID
    ) -> UiFlowGraphModel:
        """Fetch a single UI/UX flow graph."""
        if self._projects.get_by_id(workspace_id=workspace_id, project_id=project_id) is None:
            raise NotFoundError("Project not found.", details={"project_id": str(project_id)})
        record = self._repo.get_flow_graph(project_id=project_id, flow_id=flow_id)
        if record is None:
            raise NotFoundError("Flow graph not found.", details={"flow_id": str(flow_id)})
        return record

    def update_flow(
        self,
        *,
        workspace_id: uuid.UUID,
        project_id: uuid.UUID,
        flow_id: uuid.UUID,
        name: str | None = None,
        graph_payload: dict[str, Any] | None = None,
    ) -> UiFlowGraphModel:
        """Update a UI/UX flow graph."""
        record = self.get_flow(
            workspace_id=workspace_id, project_id=project_id, flow_id=flow_id
        )
        cleaned: str | None = None
        if name is not None:
            cleaned = name.strip()
            if not cleaned:
                raise ValidationFailedError("Flow graph name must not be blank.")
        updated = self._repo.update_flow_graph(
            record, name=cleaned, graph_payload=graph_payload
        )
        self._session.commit()
        return updated

    def delete_flow(
        self, *, workspace_id: uuid.UUID, project_id: uuid.UUID, flow_id: uuid.UUID
    ) -> None:
        """Delete a UI/UX flow graph."""
        record = self.get_flow(
            workspace_id=workspace_id, project_id=project_id, flow_id=flow_id
        )
        self._repo.delete_flow_graph(record)
        self._session.commit()

    def analyze_flow(
        self, *, workspace_id: uuid.UUID, project_id: uuid.UUID, flow_id: uuid.UUID
    ) -> dict[str, Any]:
        """Run directed-multigraph structural analysis (dead ends, unreachable pages, cycles)."""
        record = self.get_flow(
            workspace_id=workspace_id, project_id=project_id, flow_id=flow_id
        )
        payload = record.graph_payload if isinstance(record.graph_payload, dict) else {}
        nodes = payload.get("nodes", []) if isinstance(payload.get("nodes"), list) else []
        edges = payload.get("edges", []) if isinstance(payload.get("edges"), list) else []

        graph: nx.MultiDiGraph[str] = nx.MultiDiGraph()
        node_map: dict[str, dict[str, Any]] = {}
        for node in nodes:
            if isinstance(node, dict) and node.get("id"):
                nid = str(node["id"])
                node_map[nid] = node
                graph.add_node(nid)

        for edge in edges:
            if isinstance(edge, dict):
                src = str(edge.get("sourceId", edge.get("source", "")))
                dst = str(edge.get("targetId", edge.get("target", "")))
                if src in node_map and dst in node_map:
                    graph.add_edge(
                        src,
                        dst,
                        transition=str(edge.get("transitionType", edge.get("type", ""))),
                    )

        dead_ends = [
            nid
            for nid in graph.nodes
            if graph.out_degree(nid) == 0
            and str(node_map[nid].get("category", "")) not in {"success", "error"}
        ]
        entry_nodes = [
            nid
            for nid in graph.nodes
            if graph.in_degree(nid) == 0 or str(node_map[nid].get("category", "")) == "page"
        ]
        reachable: set[str] = set()
        if entry_nodes:
            root = entry_nodes[0]
            reachable = set(nx.descendants(graph, root)) | {root}
        unreachable = [
            nid
            for nid in graph.nodes
            if nid not in reachable and str(node_map[nid].get("category", "")) == "page"
        ]

        simple_di = nx.DiGraph(graph)
        all_cycles = list(nx.simple_cycles(simple_di))
        non_intentional_cycles: list[list[str]] = []
        for cycle in all_cycles:
            cycle_transitions: set[str] = set()
            for idx, src in enumerate(cycle):
                dst = cycle[(idx + 1) % len(cycle)]
                edge_data = graph.get_edge_data(src, dst) or {}
                for attrs in edge_data.values():
                    cycle_transitions.add(str(attrs.get("transition", "")))
            if not cycle_transitions.issubset(_INTENTIONAL_CYCLE_TRANSITIONS):
                non_intentional_cycles.append(cycle)

        return {
            "node_count": graph.number_of_nodes(),
            "edge_count": graph.number_of_edges(),
            "is_cyclic": len(all_cycles) > 0,
            "dead_end_node_ids": dead_ends,
            "unreachable_page_ids": unreachable,
            "cycle_count": len(all_cycles),
            "non_intentional_cycles": non_intentional_cycles,
        }
